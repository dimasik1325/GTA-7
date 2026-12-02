"""Black-box regression tests of the ACTUAL Windows EXE (not a Python server).

Run on Windows: python tests/launcher_windows.py path/to/GTA7-SunsetCounty.exe
--no-browser suppresses ShellExecute only; sockets, mutex, IPC, HTTP, config,
threading and shutdown use the same code as a normal double-click launch.
No existing application is killed; only this test's child processes are stopped.
"""
import configparser
import gzip
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

EXE = Path(sys.argv.pop(1)).resolve() if len(sys.argv) > 1 else Path('build/GTA7-SunsetCounty.exe').resolve()


@unittest.skipUnless(sys.platform == 'win32', 'Requires real Windows / Win32 networking')
class LauncherTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='sunset-port-test-')
        self.appdata = Path(self.temp.name) / 'проверка'
        self.appdata.mkdir()
        self.env = dict(os.environ, LOCALAPPDATA=str(self.appdata))
        self.processes = []
        self.sockets = []
        # Do not allow an environment HTTP proxy to intercept loopback tests.
        self.http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        self.assertTrue(EXE.is_file(), str(EXE))

    def tearDown(self):
        for process in self.processes:
            if process.poll() is None:
                process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
        for sock in self.sockets:
            sock.close()
        self.temp.cleanup()

    def occupy(self, port):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            sock.bind(('127.0.0.1', port))
            sock.listen(1)
        except OSError:
            sock.close()
            raise
        self.sockets.append(sock)
        return sock

    def start(self, executable=EXE):
        p = subprocess.Popen([str(executable), '--no-browser'], env=self.env,
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL)
        self.processes.append(p)
        return p

    def saved_port(self):
        config = configparser.ConfigParser()
        config.read(self.appdata / 'SunsetCounty' / 'launcher.ini', encoding='utf-8-sig')
        return config.getint('Launcher', 'Port')

    def health(self, port):
        with self.http.open(f'http://127.0.0.1:{port}/__sunset/health', timeout=1) as response:
            return json.load(response)

    def ready(self, process, timeout=15):
        end = time.monotonic() + timeout
        last_error = None
        while time.monotonic() < end:
            self.assertIsNone(process.poll(), 'Launcher exited before serving the game')
            try:
                port = self.saved_port()
                health = self.health(port)
                if (health['app'] == 'SunsetCounty' and health['version'] == '0.2.1'
                        and health['opens'] >= 1):
                    self.assertEqual(health['port'], port)
                    return port, health
            except (OSError, ValueError, KeyError, configparser.Error) as error:
                last_error = error
            time.sleep(.05)
        self.fail(f'Launcher did not start: {last_error}')

    def stop(self, process):
        result = subprocess.run([str(EXE), '--stop'], env=self.env, timeout=10)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(process.wait(timeout=10), 0)

    def test_occupied_default_port_repeat_launch_and_remembered_origin(self):
        """The exact user-reported failure, including retry after an upgrade."""
        unrelated = self.occupy(17707)
        first = self.start()
        port, before = self.ready(first)
        self.assertNotEqual(port, 17707)
        self.assertEqual(len(before['build']), 24)
        # Assert native HTTP serves the embedded game, not a stale web page.
        with self.http.open(f'http://127.0.0.1:{port}/', timeout=5) as response:
            data = response.read()
            if response.headers.get('Content-Encoding') == 'gzip':
                data = gzip.decompress(data)
            self.assertIn(b'__SUNSET_DESKTOP__', data)
            self.assertIn('v0.2.1', data.decode('utf-8'))
            self.assertIn("connect-src 'self' blob: data:", response.headers['Content-Security-Policy'])
        # Renaming/copying the same binary must still find the running build.
        renamed = Path(self.temp.name) / 'Renamed Sunset County.exe'
        shutil.copyfile(EXE, renamed)
        duplicate = self.start(renamed)
        self.assertEqual(duplicate.wait(timeout=10), 0)
        end = time.monotonic() + 5
        while time.monotonic() < end and self.health(port)['opens'] <= before['opens']:
            time.sleep(.05)
        after = self.health(port)
        self.assertGreater(after['opens'], before['opens'], 'Duplicate must send OPEN_GAME IPC to the owner')
        self.assertEqual(after['build'], before['build'])
        self.assertEqual(self.saved_port(), port)
        self.assertIsNone(first.poll())
        # The launcher must never terminate/steal the unrelated service.
        self.assertEqual(unrelated.getsockname()[1], 17707)
        self.stop(first)
        unrelated.close()
        # Even though 17707 is now free, keep the previous origin/save storage.
        restarted = self.start()
        resumed_port, _ = self.ready(restarted)
        self.assertEqual(resumed_port, port)
        self.stop(restarted)

    def test_windows_assigned_port_when_entire_preferred_range_is_busy(self):
        for port in range(17707, 17739):
            try:
                self.occupy(port)
            except OSError as error:
                if error.winerror not in (10048, 10013):
                    raise
                # A pre-existing listener or Windows exclusion also makes it busy.
        process = self.start()
        port, _ = self.ready(process)
        self.assertFalse(17707 <= port <= 17738)
        self.assertGreater(port, 0)
        self.stop(process)

    def test_corrupted_port_preference_does_not_break_startup(self):
        folder = self.appdata / 'SunsetCounty'
        folder.mkdir()
        (folder / 'launcher.ini').write_text('[Launcher]\nPort=999999\n', encoding='ascii')
        process = self.start()
        port, _ = self.ready(process)
        self.assertTrue(1024 <= port <= 65535)
        self.stop(process)


if __name__ == '__main__':
    unittest.main(verbosity=2)
