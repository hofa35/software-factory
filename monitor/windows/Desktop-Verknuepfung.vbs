' Legt eine Verknüpfung "Server-Monitor" auf den Desktop.
Option Explicit
Dim sh, fso, ordner, lnk
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
ordner = fso.GetParentFolderName(WScript.ScriptFullName)
Set lnk = sh.CreateShortcut(sh.SpecialFolders("Desktop") & "\Server-Monitor.lnk")
lnk.TargetPath = "wscript.exe"
lnk.Arguments = """" & ordner & "\Starten.vbs"""
lnk.WorkingDirectory = ordner
lnk.IconLocation = "%SystemRoot%\System32\imageres.dll,143"
lnk.Description = "Server-Monitor"
lnk.Save
MsgBox "Erledigt. Auf dem Desktop liegt jetzt die Verknüpfung ""Server-Monitor"".", 64, "Server-Monitor"
