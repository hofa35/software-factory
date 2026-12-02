' Entfernt den Server-Monitor wieder aus dem Autostart.
Option Explicit
Dim sh, fso, pfad
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
pfad = sh.SpecialFolders("Startup") & "\Server-Monitor.lnk"
If fso.FileExists(pfad) Then fso.DeleteFile pfad
MsgBox "Erledigt. Der Server-Monitor startet nicht mehr automatisch.", 64, "Server-Monitor"
