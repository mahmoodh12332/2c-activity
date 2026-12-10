; Extra steps for the electron-builder NSIS installer (npm run dist).
; The hand-written installer/installer.nsi does the same things.

; Before closing a running copy, leave a marker so the app does not report the
; install/update/uninstall as "closed unexpectedly" (app_killed) on its next start.
!macro customCheckAppRunning
  CreateDirectory "$APPDATA\${PRODUCT_NAME}"
  FileOpen $0 "$APPDATA\${PRODUCT_NAME}\closed-by-installer" w
  FileClose $0
  nsExec::Exec 'taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"'
  Pop $0
  Sleep 800
!macroend

; Real uninstall (not the silent uninstall of the old version during an update):
; remove the per-user watchdog Scheduled Task. The app creates it after consent.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ReadEnvStr $1 USERNAME
    nsExec::Exec 'schtasks /Delete /TN "${PRODUCT_NAME} Watchdog ($1)" /F'
    Pop $0
  ${endIf}
!macroend
