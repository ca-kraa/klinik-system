; Default to preserving local clinic data on uninstall.
!macro NSIS_HOOK_PREUNINSTALL
  MessageBox MB_ICONINFORMATION|MB_OK "DERMA VE will be removed. Local clinic data (database and media) is kept in AppData\Roaming\DermaVe\data unless you choose to delete it."
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "Do you want to delete local clinic data (database and media) in AppData\Roaming\DermaVe\data?"
  Pop $R0
  StrCmp $R0 IDYES 0 +2
  RMDir /r "$APPDATA\DermaVe\data"
!macroend
