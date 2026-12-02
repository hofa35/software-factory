# Server-Monitor

Schmale Leiste am rechten Rand des Windows-Desktops. Zeigt:

- **Server:** Prozessor (mit Verlauf), Arbeitsspeicher, Festplatte
- **Bestellsystem:** n8n und Traefik, ob sie laufen und was sie verbrauchen (nur lesen)
- **Factory:** welcher Agent gerade an welchem Issue arbeitet (Prüfen, Bauen, Abnahme, dazu der Schritt Architektur/Umsetzung/Tests), mit welchem Modell und seit wann
- **Issue-Liste** mit Schalter **Claude / OpenRouter** pro Issue. Der Schalter setzt oder entfernt nur das Etikett `einfach` auf GitHub. Die Abnahme macht immer Claude.

## Aufbau

| Teil | Wo | Was |
|---|---|---|
| `sonde/` | Server | Messfühler als Container `sf-monitor` (node:22-alpine, max. 96 MB, 0,25 Kerne). Liest `/proc`, den Docker-Socket (nur GET) und `status.json` der Factory-Jobs. HTTPS mit eigenem Zertifikat, Port 4011, nur mit Schlüssel. |
| `windows/` | PC | `server.mjs` (Node, nur auf 127.0.0.1:4790) holt alle 5 s die Server-Werte und alle 60 s die Issues von GitHub. `leiste.html` ist die Oberfläche. `Starten.vbs` öffnet sie als Edge-App-Fenster am rechten Rand. |

Das Zertifikat des Messfühlers wird beim ersten Kontakt gemerkt; danach spricht der PC nur noch mit genau diesem Server.
Einstellungen (Adresse, Schlüssel, GitHub-Schlüssel) liegen nur auf dem PC in `windows/einstellungen.json`.

Das Modell eines laufenden Agenten kommt aus dem Docker-Label `sf.model` (gibt es ab „Modell je Rolle“). Ohne dieses Label steht dort „Claude“.

## Server

```bash
cd /opt/software-factory && git pull
bash monitor/sonde/installieren.sh     # gibt Adresse und Schlüssel aus
bash monitor/sonde/entfernen.sh        # entfernt alles wieder
```

Berührt nicht: n8n, Traefik, Ports 80/443, Firewall, Factory-Dienst.

## PC

Ordner `windows/` irgendwohin kopieren, `Starten.vbs` doppelklicken, unten **Einstellungen** öffnen und Adresse, Schlüssel und GitHub-Schlüssel eintragen.
`Desktop-Verknuepfung.vbs` legt eine Verknüpfung auf den Desktop, `Autostart-einschalten.vbs` startet die Leiste mit Windows.

GitHub-Schlüssel: Fine-grained Token, nur Repo `oberstufen-navigator-desktop`, Rechte **Issues: Read and write** (Metadata: Read kommt automatisch).
