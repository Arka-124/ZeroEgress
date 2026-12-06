; Installer hooks (bundle.windows.nsis.installerHooks in tauri.conf.json).
;
; Adds a "ZeroEgress" submenu to Explorer's right-click menu for every file. Each action
; starts ZeroEgress with --ze-action; if the app is already open, the file goes to that
; window (src-tauri/src/launch_files.rs). On Windows 11 the entry is under
; "Show more options". SHCTX is the current user's registry for a per-user install.

!define ZE_MENU_KEY "Software\Classes\*\shell\ZeroEgress"

!macro ZE_MENU_VERB KEY LABEL ACTION
  WriteRegStr SHCTX "${ZE_MENU_KEY}\shell\${KEY}" "MUIVerb" "${LABEL}"
  WriteRegStr SHCTX "${ZE_MENU_KEY}\shell\${KEY}\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" --ze-action ${ACTION} "%1"'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  DeleteRegKey SHCTX "${ZE_MENU_KEY}"
  WriteRegStr SHCTX "${ZE_MENU_KEY}" "MUIVerb" "ZeroEgress"
  WriteRegStr SHCTX "${ZE_MENU_KEY}" "Icon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr SHCTX "${ZE_MENU_KEY}" "SubCommands" ""
  !insertmacro ZE_MENU_VERB "1open" "Open in ZeroEgress" "open"
  !insertmacro ZE_MENU_VERB "2convert" "Convert to another format" "convert"
  !insertmacro ZE_MENU_VERB "3compress" "Compress PDF" "compress-pdf"
  WriteRegStr SHCTX "${ZE_MENU_KEY}\shell\3compress" "AppliesTo" "System.FileExtension:=.pdf"
  !insertmacro ZE_MENU_VERB "4clean" "Remove hidden data" "clean"
  ; Tell Explorer the menu changed.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey SHCTX "${ZE_MENU_KEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
