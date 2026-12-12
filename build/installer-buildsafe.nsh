; Build-safe variant of build/installer.nsh.
;
; The original customInit ends every MengBot process before installing. That is
; correct for a real install, but electron-builder also executes the
; intermediate installer during the build to materialise Uninstall.exe. On a
; machine where MengBot is currently running (for example the machine hosting
; the build agent), that pre-build step kills the running app and aborts with
; exit code 2.
;
; BUILD_UNINSTALLER is defined only for that intermediate pass, so guarding on
; it keeps the shipped installer's behaviour unchanged while letting the build
; complete without terminating the running application.
!macro customInit
!ifndef BUILD_UNINSTALLER
  nsExec::Exec 'cmd /c taskkill /F /IM MengBot.exe /T'
  Sleep 800
!endif
!macroend
