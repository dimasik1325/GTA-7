/* Portable, loopback-only Windows launcher. See tests/launcher_windows.py.
   No installation, process killing, remote services or browser downloads. */
#define WIN32_LEAN_AND_MEAN
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0603
#endif
#include <winsock2.h>
#include <windows.h>
#include <shellapi.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <wchar.h>
#include "assets.h"
#include "version.h"

#define APP_MSG (WM_APP + 7)
#define OPEN_GAME_MSG (WM_APP + 8)
#define ID_OPEN 1001
#define ID_QUIT 1002
#define FIRST_PORT 17707
#define LAST_PORT 17738

static SOCKET listener = INVALID_SOCKET;
static HWND window_handle;
static char game_url[128];
static unsigned short game_port;
static volatile LONG clients = 0;
static volatile LONG open_requests = 0;
static NOTIFYICONDATAA tray;
static BOOL no_browser = FALSE;
static wchar_t config_path[MAX_PATH];

static void report_error(const wchar_t *operation, int code) {
    wchar_t message[512];
    _snwprintf(message, 511,
        L"%ls\n\nError code: %d.\nNo other application has been stopped or changed.",
        operation, code);
    message[511] = 0;
    MessageBoxW(NULL, message, L"Sunset County", MB_OK | MB_ICONERROR);
}

/* A stable last-used port preserves the browser origin on the next launch,
   even after the old version occupying 17707 has been closed. Failure to write
   this preference is non-fatal. No game data or credentials go in this file. */
static void init_config_path(void) {
    wchar_t directory[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", directory, MAX_PATH);
    if (n == 0 || n > MAX_PATH - 40) {
        n = GetTempPathW(MAX_PATH, directory);
        if (n == 0 || n > MAX_PATH - 40) return;
    }
    size_t length = wcslen(directory);
    if (length && directory[length - 1] != L'\\') wcscat(directory, L"\\");
    wcscat(directory, L"SunsetCounty");
    if (!CreateDirectoryW(directory, NULL) && GetLastError() != ERROR_ALREADY_EXISTS) return;
    wcscpy(config_path, directory);
    wcscat(config_path, L"\\launcher.ini");
}

static unsigned short preferred_port(void) {
    if (!config_path[0]) return FIRST_PORT;
    UINT p = GetPrivateProfileIntW(L"Launcher", L"Port", FIRST_PORT, config_path);
    return p >= 1024 && p <= 65535 ? (unsigned short)p : FIRST_PORT;
}

static void remember_port(void) {
    wchar_t port[16];
    if (!config_path[0]) return;
    _snwprintf(port, 16, L"%u", (unsigned int)game_port);
    WritePrivateProfileStringW(L"Launcher", L"Port", port, config_path);
}

/* Each attempt owns a fresh socket and binds atomically. We never probe a
   free port, close it and then race another program to re-bind it. */
static SOCKET try_listen(unsigned short port, int *error) {
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) { *error = WSAGetLastError(); return INVALID_SOCKET; }
    BOOL exclusive = TRUE;
    if (setsockopt(s, SOL_SOCKET, SO_EXCLUSIVEADDRUSE,
                   (const char *)&exclusive, sizeof(exclusive)) == SOCKET_ERROR) {
        *error = WSAGetLastError(); closesocket(s); return INVALID_SOCKET;
    }
    struct sockaddr_in address;
    memset(&address, 0, sizeof(address));
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    address.sin_port = htons(port); /* zero lets Windows allocate an ephemeral port */
    if (bind(s, (struct sockaddr *)&address, sizeof(address)) == SOCKET_ERROR ||
        listen(s, 24) == SOCKET_ERROR) {
        *error = WSAGetLastError(); closesocket(s); return INVALID_SOCKET;
    }
    int length = sizeof(address);
    if (getsockname(s, (struct sockaddr *)&address, &length) == SOCKET_ERROR) {
        *error = WSAGetLastError(); closesocket(s); return INVALID_SOCKET;
    }
    game_port = ntohs(address.sin_port);
    return s;
}

static SOCKET find_listener(int *error) {
    unsigned short preferred = preferred_port();
    SOCKET s = try_listen(preferred, error);
    if (s != INVALID_SOCKET) return s;
    for (unsigned int port = FIRST_PORT; port <= LAST_PORT; ++port) {
        if (port == preferred) continue;
        s = try_listen((unsigned short)port, error);
        if (s != INVALID_SOCKET) return s;
    }
    return try_listen(0, error);
}

static int send_all(SOCKET s, const unsigned char *data, unsigned int n) {
    unsigned int offset = 0;
    while (offset < n) {
        int sent = send(s, (const char *)data + offset,
                        (int)(n - offset > 65536 ? 65536 : n - offset), 0);
        if (sent <= 0) return 0;
        offset += (unsigned int)sent;
    }
    return 1;
}

static DWORD WINAPI serve_client(LPVOID argument) {
    SOCKET s = (SOCKET)(uintptr_t)argument;
    DWORD timeout = 4000;
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, (const char *)&timeout, sizeof(timeout));
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, (const char *)&timeout, sizeof(timeout));
    char request[8192];
    int used = 0;
    while (used < (int)sizeof(request) - 1) {
        int n = recv(s, request + used, (int)sizeof(request) - 1 - used, 0);
        if (n <= 0) goto done;
        used += n; request[used] = 0;
        if (strstr(request, "\r\n\r\n")) break;
    }
    char method[12] = {0}, path[2048] = {0};
    if (sscanf(request, "%11s %2047s", method, path) != 2) goto done;
    int is_head = !strcmp(method, "HEAD");
    if (strcmp(method, "GET") && !is_head) {
        const char *response = "HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        send_all(s, (const unsigned char *)response, (unsigned int)strlen(response));
        goto done;
    }
    char *query = strchr(path, '?');
    if (query) *query = 0;
    if (!strcmp(path, "/__sunset/health")) {
        char body[256], header[512];
        int size = snprintf(body, sizeof(body),
            "{\"app\":\"SunsetCounty\",\"version\":\"%s\",\"build\":\"%s\",\"port\":%u,\"opens\":%ld}",
            SUNSET_VERSION, SUNSET_BUILD_ID, (unsigned int)game_port, (long)InterlockedCompareExchange(&open_requests, 0, 0));
        int length = snprintf(header, sizeof(header),
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %d\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n", size);
        if (send_all(s, (const unsigned char *)header, (unsigned int)length) && !is_head)
            send_all(s, (const unsigned char *)body, (unsigned int)size);
        goto done;
    }
    if (!strcmp(path, "/")) strcpy(path, "/index.html");
    const Asset *asset = NULL;
    for (unsigned int i = 0; i < ASSET_COUNT; ++i) {
        if (!strcmp(path, assets[i].path)) { asset = &assets[i]; break; }
    }
    if (!asset) {
        const char *response = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        send_all(s, (const unsigned char *)response, (unsigned int)strlen(response));
        goto done;
    }
    char header[1024];
    int length = snprintf(header, sizeof(header),
        "HTTP/1.1 200 OK\r\nContent-Type: %s\r\nContent-Length: %u\r\n%sCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'self' blob: data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:; object-src 'none'; frame-ancestors 'none'\r\nConnection: close\r\n\r\n",
        asset->mime, asset->size, asset->gzip ? "Content-Encoding: gzip\r\n" : "");
    if (send_all(s, (const unsigned char *)header, (unsigned int)length) && !is_head)
        send_all(s, asset->data, asset->size);
done:
    shutdown(s, SD_BOTH); closesocket(s); InterlockedDecrement(&clients);
    return 0;
}

static DWORD WINAPI server_thread(LPVOID argument) {
    SOCKET server = (SOCKET)(uintptr_t)argument;
    for (;;) {
        SOCKET s = accept(server, NULL, NULL);
        if (s == INVALID_SOCKET) break;
        if (InterlockedIncrement(&clients) > 24) {
            InterlockedDecrement(&clients); closesocket(s); continue;
        }
        HANDLE thread = CreateThread(NULL, 0, serve_client, (LPVOID)(uintptr_t)s, 0, NULL);
        if (thread) CloseHandle(thread);
        else { InterlockedDecrement(&clients); closesocket(s); }
    }
    return 0;
}

static void open_game(void) {
    InterlockedIncrement(&open_requests);
    if (no_browser) return; /* Windows integration tests: no browser side effects. */
    const char *environments[] = {"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"};
    char root[MAX_PATH], executable[MAX_PATH], arguments[256];
    snprintf(arguments, sizeof(arguments), "--app=%s --no-first-run", game_url);
    for (unsigned int i = 0; i < 3; ++i) {
        DWORD size = GetEnvironmentVariableA(environments[i], root, sizeof(root));
        if (size && size < MAX_PATH - 50) {
            snprintf(executable, sizeof(executable), "%s\\Microsoft\\Edge\\Application\\msedge.exe", root);
            if (GetFileAttributesA(executable) != INVALID_FILE_ATTRIBUTES &&
                (INT_PTR)ShellExecuteA(NULL, "open", executable, arguments, NULL, SW_SHOWNORMAL) > 32)
                return;
        }
    }
    if ((INT_PTR)ShellExecuteA(NULL, "open", game_url, NULL, NULL, SW_SHOWNORMAL) <= 32)
        MessageBoxW(NULL, L"Could not open a browser. Install Edge or Chrome with WebGL 2 support, then restart the game.", L"Sunset County", MB_OK | MB_ICONERROR);
}

static LRESULT CALLBACK wnd_proc(HWND window, UINT message, WPARAM wp, LPARAM lp) {
    switch (message) {
    case OPEN_GAME_MSG:
        open_game(); return 0;
    case APP_MSG:
        if (lp == WM_LBUTTONDBLCLK) { open_game(); return 0; }
        if (lp == WM_RBUTTONUP || lp == WM_CONTEXTMENU) {
            POINT point; GetCursorPos(&point);
            HMENU menu = CreatePopupMenu();
            AppendMenuW(menu, MF_STRING, ID_OPEN, L"Open Sunset County");
            AppendMenuW(menu, MF_SEPARATOR, 0, NULL);
            AppendMenuW(menu, MF_STRING, ID_QUIT, L"Exit game server");
            SetForegroundWindow(window);
            TrackPopupMenu(menu, TPM_RIGHTBUTTON, point.x, point.y, 0, window, NULL);
            DestroyMenu(menu); return 0;
        }
        break;
    case WM_COMMAND:
        if (LOWORD(wp) == ID_OPEN) open_game();
        if (LOWORD(wp) == ID_QUIT) DestroyWindow(window);
        return 0;
    case WM_DESTROY:
        Shell_NotifyIconA(NIM_DELETE, &tray);
        if (listener != INVALID_SOCKET) { closesocket(listener); listener = INVALID_SOCKET; }
        PostQuitMessage(0); return 0;
    }
    return DefWindowProcA(window, message, wp, lp);
}

int WINAPI WinMain(HINSTANCE instance, HINSTANCE previous, LPSTR command, int show) {
    (void)previous; (void)show;
    no_browser = strstr(command, "--no-browser") != NULL;
    if (strstr(command, "--stop")) {
        HWND running = FindWindowA(SUNSET_INSTANCE_CLASS, NULL);
        return running && !PostMessageA(running, WM_CLOSE, 0, 0) ? 1 : 0;
    }
    /* Build-specific identity: updates never reopen stale assets from an older
       EXE. Repeated launches of THIS build ask the owner to open its real URL,
       rather than guessing that it must still be listening on 17707. */
    HANDLE mutex = CreateMutexA(NULL, TRUE, "Local\\" SUNSET_INSTANCE_CLASS);
    DWORD mutex_error = GetLastError();
    if (!mutex) { report_error(L"Could not create the game instance lock.", (int)mutex_error); return 1; }
    if (mutex_error == ERROR_ALREADY_EXISTS) {
        BOOL acquired = FALSE;
        for (int attempt = 0; attempt < 100; ++attempt) {
            HWND running = FindWindowA(SUNSET_INSTANCE_CLASS, NULL);
            if (running && PostMessageA(running, OPEN_GAME_MSG, 0, 0)) { CloseHandle(mutex); return 0; }
            DWORD result = WaitForSingleObject(mutex, 50);
            if (result == WAIT_OBJECT_0 || result == WAIT_ABANDONED) { acquired = TRUE; break; }
            if (result == WAIT_FAILED) break;
        }
        if (!acquired) {
            report_error(L"Another copy of this build is still starting. Please try again in a moment.", ERROR_BUSY);
            CloseHandle(mutex); return 1;
        }
    }
    WSADATA data;
    int result = WSAStartup(MAKEWORD(2, 2), &data);
    if (result) { report_error(L"Could not initialize Windows networking.", result); ReleaseMutex(mutex); CloseHandle(mutex); return 1; }
    init_config_path();
    int socket_error = 0;
    listener = find_listener(&socket_error);
    if (listener == INVALID_SOCKET) {
        report_error(L"Could not start the local game server, even on a Windows-assigned port.", socket_error);
        WSACleanup(); ReleaseMutex(mutex); CloseHandle(mutex); return 1;
    }
    snprintf(game_url, sizeof(game_url), "http://127.0.0.1:%u/", (unsigned int)game_port);
    WNDCLASSA wc; memset(&wc, 0, sizeof(wc));
    wc.lpfnWndProc = wnd_proc; wc.hInstance = instance;
    wc.hIcon = LoadIconA(instance, MAKEINTRESOURCEA(1)); wc.lpszClassName = SUNSET_INSTANCE_CLASS;
    RegisterClassA(&wc);
    window_handle = CreateWindowA(wc.lpszClassName, "Sunset County", 0, 0, 0, 0, 0, NULL, NULL, instance, NULL);
    if (!window_handle) {
        report_error(L"Could not create the game launcher window.", (int)GetLastError());
        closesocket(listener); WSACleanup(); ReleaseMutex(mutex); CloseHandle(mutex); return 1;
    }
    memset(&tray, 0, sizeof(tray));
    tray.cbSize = sizeof(tray); tray.hWnd = window_handle; tray.uID = 1;
    tray.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP; tray.uCallbackMessage = APP_MSG;
    tray.hIcon = LoadIconA(instance, MAKEINTRESOURCEA(1));
    snprintf(tray.szTip, sizeof(tray.szTip), "Sunset County %s - port %u - right-click to exit", SUNSET_VERSION, (unsigned int)game_port);
    Shell_NotifyIconA(NIM_ADD, &tray);
    HANDLE thread = CreateThread(NULL, 0, server_thread, (LPVOID)(uintptr_t)listener, 0, NULL);
    if (!thread) {
        report_error(L"Could not start the local server thread.", (int)GetLastError());
        DestroyWindow(window_handle); WSACleanup(); ReleaseMutex(mutex); CloseHandle(mutex); return 1;
    }
    remember_port();
    open_game();
    MSG message;
    while (GetMessageA(&message, NULL, 0, 0) > 0) { TranslateMessage(&message); DispatchMessageA(&message); }
    WaitForSingleObject(thread, 1000); CloseHandle(thread);
    WSACleanup(); ReleaseMutex(mutex); CloseHandle(mutex);
    return 0;
}
