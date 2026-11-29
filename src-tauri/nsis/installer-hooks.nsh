!macro NSIS_HOOK_POSTINSTALL
  ; Install playit.gg official signed MSI if not already installed
  IfFileExists "$PROGRAMFILES64\playit_gg\bin\playitd.exe" playit_already_installed 0
  IfFileExists "$PROGRAMFILES32\playit_gg\bin\playitd.exe" playit_already_installed 0
  IfFileExists "$INSTDIR\resources\playit-windows-x86_64-signed.msi" 0 playit_already_installed
    DetailPrint "Instalando playit.gg (tunel remoto oficial)..."
    ExecWait 'msiexec /i "$INSTDIR\resources\playit-windows-x86_64-signed.msi" /passive /norestart' $0
  playit_already_installed:
!macroend
