; Activity Monitor Pro - Windows installer (per-user, no admin rights needed).
; Built by scripts/build-installer.sh from release/win-unpacked.
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user

!define APP_NAME "Activity Monitor Pro"
!define APP_EXE "Activity Monitor Pro.exe"
!define APP_ID "com.activitymonitorpro.desktop"
!ifndef APP_VERSION
  !define APP_VERSION "0.1.0"
!endif
!ifndef SRC_DIR
  !define SRC_DIR "..\release\win-unpacked"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "..\release\ActivityMonitorPro-Setup-${APP_VERSION}.exe"
!endif
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"

Name "${APP_NAME}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
InstallDirRegKey HKCU "Software\${APP_ID}" "InstallDir"
BrandingText "${APP_NAME} ${APP_VERSION}"

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "FileDescription" "${APP_NAME} Setup"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "CompanyName" "${APP_NAME}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026"

!include "MUI2.nsh"
!include "LogicLib.nsh"

!define MUI_ICON "..\build\icon.ico"
!define MUI_UNICON "..\build\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "This will install ${APP_NAME} ${APP_VERSION} on your computer.$\r$\n$\r$\nThe app records work activity (applications, websites and calls) after you sign in and accept the consent notice. You can pause tracking at any time from the tray icon.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Start ${APP_NAME} now"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro CloseRunningApp
  ; Leave a marker first, so the app does not report this as "closed unexpectedly"
  ; (app_killed) the next time it starts.
  CreateDirectory "$APPDATA\${APP_NAME}"
  FileOpen $0 "$APPDATA\${APP_NAME}\closed-by-installer" w
  FileClose $0
  ; Close a running copy so its files can be replaced.
  nsExec::Exec 'taskkill /F /IM "${APP_EXE}"'
  Pop $0
  Sleep 800
!macroend

Section "Install"
  !insertmacro CloseRunningApp
  SetOutPath "$INSTDIR"
  ; Remove files from an older version first.
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  File /r "${SRC_DIR}\*.*"

  WriteUninstaller "$INSTDIR\Uninstall ${APP_NAME}.exe"

  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk" "$INSTDIR\Uninstall ${APP_NAME}.exe"
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0

  WriteRegStr HKCU "Software\${APP_ID}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall ${APP_NAME}.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

; Silent installs come from the auto-updater: reopen the app afterwards so tracking continues.
Function .onInstSuccess
  IfSilent 0 +2
    Exec '"$INSTDIR\${APP_EXE}" --hidden'
FunctionEnd

Section "Uninstall"
  ; Remove the per-user watchdog task first, so it cannot start the app again.
  ReadEnvStr $1 USERNAME
  nsExec::Exec 'schtasks /Delete /TN "${APP_NAME} Watchdog ($1)" /F'
  Pop $0
  !insertmacro CloseRunningApp
  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"
  ; Remove the "start with Windows" entry the app may have created.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_NAME}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\${APP_ID}"
  RMDir /r "$INSTDIR"
  ; Local data (unsynced queue, sign-in session) stays in %APPDATA%\${APP_NAME} on purpose,
  ; so records not yet uploaded are not lost on reinstall.
SectionEnd
