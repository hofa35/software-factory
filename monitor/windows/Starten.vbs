' Startet den Server-Monitor: Hintergrundprogramm + schmales Fenster am rechten Bildschirmrand.
Option Explicit
Dim sh, fso, ordner, profil, ergebnis
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
ordner = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = ordner

ergebnis = sh.Run("cmd /c where node >nul 2>nul", 0, True)
If ergebnis <> 0 Then
  MsgBox "Node.js wurde nicht gefunden. Bitte Node.js installieren (nodejs.org) und dann erneut starten.", 48, "Server-Monitor"
  WScript.Quit
End If

' Hintergrundprogramm (unsichtbar). Läuft es schon, beendet sich die zweite Kopie von selbst.
sh.Run "cmd /c node """ & ordner & "\server.mjs""", 0, False
WScript.Sleep 1500

' Eigenes Edge-Fenster ohne Adressleiste, mit eigenem Profil (merkt sich Größe und Lage)
profil = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Server-Monitor-Fenster"
sh.Run "cmd /c start """" msedge --app=http://127.0.0.1:4790 --user-data-dir=""" & profil & """ --window-size=360,900 --no-first-run --no-default-browser-check", 0, False
