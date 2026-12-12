; Local build wrapper.
;
; electron-builder pre-builds and signs the uninstaller by executing the
; intermediate installer through its Wine VM path. On this Windows host that
; step hangs (the stub never exits), so the NSIS target fails with
; ERR_ELECTRON_BUILDER_CANNOT_EXECUTE.
;
; Supplying a custom script makes electron-builder skip that step (see
; NsisTarget.computeScriptAndSignUninstaller: "uninstaller is not signed by
; electron-builder"). The uninstaller is still produced by NSIS at install
; time; only the pre-signing is skipped, which this build does not need.
!include "installer.nsi"
