' Legt eine Verknüpfung in den Autostart-Ordner: Der Server-Monitor öffnet sich dann bei jeder Windows-Anmeldung.
Option Explicit
Dim sh, fso, ordner, lnk
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
ordner = fso.GetParentFolderName(WScript.ScriptFullName)
Set lnk = sh.CreateShortcut(sh.SpecialFolders("Startup") & "\Server-Monitor.lnk")
lnk.TargetPath = "wscript.exe"
lnk.Arguments = """" & ordner & "\Starten.vbs"""
lnk.WorkingDirectory = ordner
lnk.Description = "Server-Monitor"
lnk.Save
MsgBox "Erledigt. Der Server-Monitor startet ab jetzt automatisch mit Windows.", 64, "Server-Monitor"
