/* Sunset County portable launcher. Assets are compiled in, served only on IPv4
   loopback. No install, unpacking, telemetry, remote content or browser download.
   Build: scripts/build_windows.py (Zig 0.13+ cross compiler). */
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
#include "assets.h"

#define APP_MSG (WM_APP + 7)
#define ID_OPEN 1001
#define ID_QUIT 1002
static SOCKET listener = INVALID_SOCKET;
static HWND window_handle;
static char game_url[128];
static volatile LONG clients = 0;
static NOTIFYICONDATAA tray;

static int send_all(SOCKET s, const unsigned char *data, unsigned int n) {
  unsigned int off=0;
  while(off<n){int out=send(s,(const char*)data+off,(int)(n-off>65536?65536:n-off),0);if(out<=0)return 0;off+=(unsigned int)out;}
  return 1;
}
static DWORD WINAPI serve_client(LPVOID arg) {
  SOCKET s=(SOCKET)(uintptr_t)arg;
  DWORD timeout=4000;setsockopt(s,SOL_SOCKET,SO_RCVTIMEO,(char*)&timeout,sizeof(timeout));setsockopt(s,SOL_SOCKET,SO_SNDTIMEO,(char*)&timeout,sizeof(timeout));
  char req[8192];int used=0;
  while(used<(int)sizeof(req)-1){int n=recv(s,req+used,sizeof(req)-1-used,0);if(n<=0)goto done;used+=n;req[used]=0;if(strstr(req,"\r\n\r\n"))break;}
  char method[12]={0},path[2048]={0};if(sscanf(req,"%11s %2047s",method,path)!=2)goto done;
  int is_head=!strcmp(method,"HEAD");
  if(strcmp(method,"GET")&&!is_head){const char *r="HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";send_all(s,(const unsigned char*)r,strlen(r));goto done;}
  char *q=strchr(path,'?');if(q)*q=0;
  if(!strcmp(path,"/"))strcpy(path,"/index.html");
  const Asset *a=NULL;
  for(unsigned int i=0;i<ASSET_COUNT;i++)if(!strcmp(path,assets[i].path)){a=&assets[i];break;}
  if(!a){const char *r="HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";send_all(s,(const unsigned char*)r,strlen(r));goto done;}
  char header[1024];int len=snprintf(header,sizeof(header),"HTTP/1.1 200 OK\r\nContent-Type: %s\r\nContent-Length: %u\r\n%sCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'self' blob: data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:; object-src 'none'; frame-ancestors 'none'\r\nConnection: close\r\n\r\n",a->mime,a->size,a->gzip?"Content-Encoding: gzip\r\n":"");
  if(send_all(s,(const unsigned char*)header,(unsigned int)len)&&!is_head)send_all(s,a->data,a->size);
done:
  shutdown(s,SD_BOTH);closesocket(s);InterlockedDecrement(&clients);return 0;
}
static DWORD WINAPI server_thread(LPVOID unused) {
  (void)unused;
  while(1){SOCKET s=accept(listener,NULL,NULL);if(s==INVALID_SOCKET)break;if(InterlockedIncrement(&clients)>24){InterlockedDecrement(&clients);closesocket(s);continue;}HANDLE thread=CreateThread(NULL,0,serve_client,(LPVOID)(uintptr_t)s,0,NULL);if(thread)CloseHandle(thread);else{InterlockedDecrement(&clients);closesocket(s);}}
  return 0;
}
static void open_game(void){
  const char *envs[]={"ProgramFiles(x86)","ProgramFiles","LOCALAPPDATA"};
  char root[MAX_PATH],exe[MAX_PATH],args[256];snprintf(args,sizeof(args),"--app=%s --no-first-run",game_url);
  for(unsigned int i=0;i<3;i++){if(GetEnvironmentVariableA(envs[i],root,sizeof(root))){snprintf(exe,sizeof(exe),"%s\\Microsoft\\Edge\\Application\\msedge.exe",root);if(GetFileAttributesA(exe)!=INVALID_FILE_ATTRIBUTES){if((INT_PTR)ShellExecuteA(NULL,"open",exe,args,NULL,SW_SHOWNORMAL)>32)return;}}}
  if((INT_PTR)ShellExecuteA(NULL,"open",game_url,NULL,NULL,SW_SHOWNORMAL)<=32)MessageBoxW(NULL,L"Could not open a browser. Install Microsoft Edge or Chrome with WebGL 2 support, then restart the game.",L"Sunset County",MB_OK|MB_ICONERROR);
}
static LRESULT CALLBACK wnd_proc(HWND h,UINT msg,WPARAM wp,LPARAM lp){
  switch(msg){
    case APP_MSG:
      if(lp==WM_LBUTTONDBLCLK){open_game();return 0;}
      if(lp==WM_RBUTTONUP||lp==WM_CONTEXTMENU){POINT p;GetCursorPos(&p);HMENU m=CreatePopupMenu();AppendMenuW(m,MF_STRING,ID_OPEN,L"Open Sunset County");AppendMenuW(m,MF_SEPARATOR,0,NULL);AppendMenuW(m,MF_STRING,ID_QUIT,L"Exit game server");SetForegroundWindow(h);TrackPopupMenu(m,TPM_RIGHTBUTTON,p.x,p.y,0,h,NULL);DestroyMenu(m);return 0;}break;
    case WM_COMMAND:if(LOWORD(wp)==ID_OPEN)open_game();if(LOWORD(wp)==ID_QUIT)DestroyWindow(h);return 0;
    case WM_DESTROY:Shell_NotifyIconA(NIM_DELETE,&tray);if(listener!=INVALID_SOCKET)closesocket(listener);PostQuitMessage(0);return 0;
  }
  return DefWindowProcA(h,msg,wp,lp);
}
int WINAPI WinMain(HINSTANCE instance,HINSTANCE prev,LPSTR cmd,int show){
  (void)prev;(void)cmd;(void)show;
  HANDLE mutex=CreateMutexW(NULL,FALSE,L"Local\\SunsetCountyPrototype-0.1");
  snprintf(game_url,sizeof(game_url),"http://127.0.0.1:17707/");
  if(GetLastError()==ERROR_ALREADY_EXISTS){open_game();if(mutex)CloseHandle(mutex);return 0;}
  WSADATA w;if(WSAStartup(MAKEWORD(2,2),&w))return 1;
  listener=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);if(listener==INVALID_SOCKET){WSACleanup();return 1;}
  BOOL exclusive=TRUE;setsockopt(listener,SOL_SOCKET,SO_EXCLUSIVEADDRUSE,(char*)&exclusive,sizeof(exclusive));
  struct sockaddr_in addr;memset(&addr,0,sizeof(addr));addr.sin_family=AF_INET;addr.sin_addr.s_addr=htonl(INADDR_LOOPBACK);addr.sin_port=htons(17707);
  if(bind(listener,(struct sockaddr*)&addr,sizeof(addr))==SOCKET_ERROR||listen(listener,24)==SOCKET_ERROR){MessageBoxW(NULL,L"Local port 17707 is already in use. Close the other Sunset County server (tray icon), or the application using that port, and try again.",L"Sunset County",MB_OK|MB_ICONERROR);closesocket(listener);WSACleanup();return 1;}
  WNDCLASSA wc;memset(&wc,0,sizeof(wc));wc.lpfnWndProc=wnd_proc;wc.hInstance=instance;wc.hIcon=LoadIconA(instance,MAKEINTRESOURCEA(1));wc.lpszClassName="SunsetCountyLauncher";RegisterClassA(&wc);
  window_handle=CreateWindowA(wc.lpszClassName,"Sunset County",0,0,0,0,0,NULL,NULL,instance,NULL);
  if(!window_handle){closesocket(listener);WSACleanup();return 1;}
  memset(&tray,0,sizeof(tray));tray.cbSize=sizeof(tray);tray.hWnd=window_handle;tray.uID=1;tray.uFlags=NIF_MESSAGE|NIF_ICON|NIF_TIP;tray.uCallbackMessage=APP_MSG;tray.hIcon=LoadIconA(instance,MAKEINTRESOURCEA(1));strcpy(tray.szTip,"Sunset County - right-click to exit");Shell_NotifyIconA(NIM_ADD,&tray);
  HANDLE thread=CreateThread(NULL,0,server_thread,NULL,0,NULL);if(!thread){DestroyWindow(window_handle);WSACleanup();return 1;}
  open_game();
  MSG msg;while(GetMessageA(&msg,NULL,0,0)>0){TranslateMessage(&msg);DispatchMessageA(&msg);}
  WaitForSingleObject(thread,1000);CloseHandle(thread);WSACleanup();if(mutex)CloseHandle(mutex);return 0;
}
