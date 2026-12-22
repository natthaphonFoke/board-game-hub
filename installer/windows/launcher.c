#define UNICODE
#define _UNICODE
#define WIN32_LEAN_AND_MEAN

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shellapi.h>
#include <wchar.h>
#include <stdio.h>
#include <stdlib.h>

static int is_port_open(unsigned short port) {
  SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
  if (s == INVALID_SOCKET) return 0;

  struct sockaddr_in addr;
  ZeroMemory(&addr, sizeof(addr));
  addr.sin_family = AF_INET;
  addr.sin_port = htons(port);
  addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);

  int ok = (connect(s, (struct sockaddr *)&addr, sizeof(addr)) == 0);
  closesocket(s);
  return ok;
}

static unsigned short read_port_from_env(const wchar_t *env_path, unsigned short fallback) {
  FILE *fp = _wfopen(env_path, L"rb");
  if (!fp) return fallback;
  char line[512];
  unsigned short result = fallback;
  while (fgets(line, sizeof(line), fp)) {
    char *p = line;
    while (*p == ' ' || *p == '\t') p++;
    if (_strnicmp(p, "PORT=", 5) == 0) {
      int v = atoi(p + 5);
      if (v > 0 && v <= 65535) result = (unsigned short)v;
    }
  }
  fclose(fp);
  return result;
}

static void open_browser_url(unsigned short port) {
  wchar_t url[128];
  swprintf(url, 128, L"http://localhost:%u/host", (unsigned int)port);
  ShellExecuteW(NULL, L"open", url, NULL, NULL, SW_SHOWNORMAL);
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE hPrev, LPWSTR lpCmdLine, int nCmdShow) {
  (void)hInst; (void)hPrev; (void)lpCmdLine; (void)nCmdShow;

  WSADATA wsa;
  WSAStartup(MAKEWORD(2, 2), &wsa);

  // Locate directory containing BoardGameHub.exe
  wchar_t exePath[MAX_PATH * 2];
  DWORD len = GetModuleFileNameW(NULL, exePath, MAX_PATH * 2);
  if (len == 0) {
    MessageBoxW(NULL, L"Could not determine Board Game Hub installation path.", L"Board Game Hub", MB_ICONERROR);
    WSACleanup();
    return 1;
  }

  wchar_t installDir[MAX_PATH * 2];
  wcscpy(installDir, exePath);
  wchar_t *lastSlash = wcsrchr(installDir, L'\\');
  if (lastSlash) *lastSlash = L'\0';

  // Prepare per-user data directory in %LOCALAPPDATA%\BoardGameHub\data
  wchar_t localAppData[MAX_PATH * 2];
  if (GetEnvironmentVariableW(L"LOCALAPPDATA", localAppData, MAX_PATH * 2) == 0) {
    wcscpy(localAppData, installDir);
  }
  wchar_t appDataDir[MAX_PATH * 2];
  wchar_t dataDir[MAX_PATH * 2];
  wchar_t logPath[MAX_PATH * 2];
  swprintf(appDataDir, MAX_PATH * 2, L"%ls\\BoardGameHub", localAppData);
  swprintf(dataDir, MAX_PATH * 2, L"%ls\\data", appDataDir);
  swprintf(logPath, MAX_PATH * 2, L"%ls\\server.log", appDataDir);

  CreateDirectoryW(appDataDir, NULL);
  CreateDirectoryW(dataDir, NULL);

  // Resolve configured PORT (.env in installDir or user dir)
  wchar_t envPath[MAX_PATH * 2];
  swprintf(envPath, MAX_PATH * 2, L"%ls\\.env", installDir);
  unsigned short port = read_port_from_env(envPath, 3000);
  swprintf(envPath, MAX_PATH * 2, L"%ls\\.env", appDataDir);
  port = read_port_from_env(envPath, port);

  // If server is already running, simply open the Host Control Panel in browser
  if (is_port_open(port)) {
    open_browser_url(port);
    WSACleanup();
    return 0;
  }

  // Configure environment for bundled runtime
  wchar_t portStr[16];
  swprintf(portStr, 16, L"%u", (unsigned int)port);
  SetEnvironmentVariableW(L"PORT", portStr);
  SetEnvironmentVariableW(L"HOST", L"0.0.0.0");
  SetEnvironmentVariableW(L"DATA_DIR", dataDir);

  wchar_t cloudflaredPath[MAX_PATH * 2];
  swprintf(cloudflaredPath, MAX_PATH * 2, L"%ls\\runtime\\cloudflared.exe", installDir);
  SetEnvironmentVariableW(L"CLOUDFLARED_PATH", cloudflaredPath);

  wchar_t nodeExe[MAX_PATH * 2];
  wchar_t serverJs[MAX_PATH * 2];
  swprintf(nodeExe, MAX_PATH * 2, L"%ls\\runtime\\node.exe", installDir);
  swprintf(serverJs, MAX_PATH * 2, L"%ls\\server.js", installDir);

  if (GetFileAttributesW(nodeExe) == INVALID_FILE_ATTRIBUTES) {
    MessageBoxW(NULL, L"Bundled runtime\\node.exe was not found. Please reinstall Board Game Hub.", L"Board Game Hub", MB_ICONERROR);
    WSACleanup();
    return 1;
  }

  // Redirect server output to %LOCALAPPDATA%\BoardGameHub\server.log
  SECURITY_ATTRIBUTES sa;
  ZeroMemory(&sa, sizeof(sa));
  sa.nLength = sizeof(sa);
  sa.bInheritHandle = TRUE;

  HANDLE hLog = CreateFileW(
    logPath,
    GENERIC_WRITE,
    FILE_SHARE_READ | FILE_SHARE_WRITE,
    &sa,
    CREATE_ALWAYS,
    FILE_ATTRIBUTE_NORMAL,
    NULL
  );

  STARTUPINFOW si;
  PROCESS_INFORMATION pi;
  ZeroMemory(&si, sizeof(si));
  ZeroMemory(&pi, sizeof(pi));
  si.cb = sizeof(si);
  if (hLog != INVALID_HANDLE_VALUE) {
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdOutput = hLog;
    si.hStdError = hLog;
    si.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
  }

  wchar_t cmdLine[MAX_PATH * 5];
  swprintf(cmdLine, MAX_PATH * 5, L"\"%ls\" \"%ls\"", nodeExe, serverJs);

  BOOL started = CreateProcessW(
    nodeExe,
    cmdLine,
    NULL,
    NULL,
    TRUE,
    CREATE_NO_WINDOW,
    NULL,
    installDir,
    &si,
    &pi
  );

  if (hLog != INVALID_HANDLE_VALUE) {
    CloseHandle(hLog);
  }

  if (!started) {
    MessageBoxW(NULL, L"Failed to start Board Game Hub server process.", L"Board Game Hub", MB_ICONERROR);
    WSACleanup();
    return 1;
  }

  // Wait up to 15 seconds for server to listen
  int ready = 0;
  for (int i = 0; i < 60; i++) {
    if (is_port_open(port)) {
      ready = 1;
      break;
    }
    if (WaitForSingleObject(pi.hProcess, 0) == WAIT_OBJECT_0) {
      break;
    }
    Sleep(250);
  }

  CloseHandle(pi.hThread);
  CloseHandle(pi.hProcess);

  if (ready) {
    open_browser_url(port);
  } else {
    wchar_t errMsg[MAX_PATH * 3];
    swprintf(
      errMsg,
      MAX_PATH * 3,
      L"Board Game Hub server could not start on port %u.\nPlease check the log file:\n%ls",
      (unsigned int)port,
      logPath
    );
    MessageBoxW(NULL, errMsg, L"Board Game Hub", MB_ICONERROR);
  }

  WSACleanup();
  return ready ? 0 : 1;
}
