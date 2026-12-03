# Modell je Rolle, OpenRouter und Kern-Begrenzung

Erweiterung dieser Kopie der Factory. Alles ist **aus**, solange nichts in `/etc/software-factory/config.json` steht.
Nach jeder Änderung: `systemctl restart software-factory`.

## Modell je Rolle

```json
"model": "opus",
"models": { "check": "sonnet", "build": "opus", "accept": "sonnet", "improve": "sonnet" }
```

Fehlt eine Rolle unter `models`, gilt `model`. Rollen: `check` (Prüfung), `build` (Bau), `accept` (Abnahme), `improve` (Verbesserungs-Lauf).

## Kleine Aufgaben über OpenRouter

```json
"openrouter": { "model": "z-ai/glm-4.6", "label": "einfach", "phases": ["check", "build"] }
```

- Ein Issue mit den Labels `factory` **und** `einfach` wird in Prüfung und Bau über OpenRouter bearbeitet.
- Die **Abnahme läuft immer mit Claude**, auch wenn `accept` unter `phases` steht. So bleibt die unabhängige Kontrolle gleich streng.
- Ohne Label `einfach`, ohne `openrouter.model` oder ohne Key läuft alles wie bisher mit Claude.
- Technisch: Claude Code im Container spricht über die Anthropic-kompatible Schnittstelle von OpenRouter
  (`ANTHROPIC_BASE_URL=https://openrouter.ai/api`, Key als `ANTHROPIC_AUTH_TOKEN`). Der Claude-Login wird in diesen Läufen nicht in den Container gegeben.
- Grenzen: OpenRouter sichert den Betrieb mit Claude Code nur für Claude-Modelle zu. Andere Modelle scheitern bei langen Aufgaben häufiger.
  Deshalb nur für wirklich kleine Aufgaben. Ob es sich lohnt, zeigt `factory-stats` (das Modell steht in jeder Zeile von `metrics.jsonl`).
- Bei OpenRouter für den Key ein **Ausgabenlimit** setzen und Anbieter ausschließen, die Daten zum Training nutzen.

**Key eintragen** (auf dem Server, Zeile für Zeile; der Key ist beim Einfügen sichtbar, danach wird der Bildschirm gelöscht):

```bash
read -r -d '#' K
```
Key einfügen, dann die Taste `#` drücken (kein Enter nötig). Dann:
```bash
sed -i '/^OPENROUTER_API_KEY=/d' /etc/software-factory/secrets.env; echo "OPENROUTER_API_KEY=$(echo $K | tr -d ' \r\n')" >> /etc/software-factory/secrets.env; unset K; clear; grep -c '^OPENROUTER_API_KEY=sk-or-' /etc/software-factory/secrets.env
```
Es sollte `1` erscheinen.

## Kern-Begrenzung

```json
"cpus": "1.5"
```

Begrenzt jeden Agent- und Vorschau-Container auf so viele Rechenkerne. Sinnvoll, wenn auf demselben Server andere Dienste laufen.
Leer oder fehlend = keine Grenze.

## Denkstufe für OpenRouter (`openrouter.effort`)

Optional, z. B. `"effort": "high"` (Werte: `low`, `medium`, `high`, `max`). Die Factory gibt den Wert als `CLAUDE_CODE_EFFORT_LEVEL` an den Lauf. Claude Code schickt ihn als `output_config.effort`, OpenRouter übersetzt das in `reasoning.effort`. Ob das Modell die Stufe wirklich nutzt, zeigt die OpenRouter-Aktivität (Spalte Reasoning-Tokens). Leer oder weggelassen = Standard des Modells.

```bash
cd /etc/software-factory && jq '.openrouter.effort="high"' config.json > c.tmp && mv c.tmp config.json
```

## Nutzungslimit: automatisch weitermachen (`limit`)

Bricht ein Lauf ab, weil das Nutzungslimit (oder ein Rate-Limit, HTTP 429) erreicht ist, wertet die Factory das nicht als Fehler. Sie schreibt ins Issue „⏸️ Nutzungslimit erreicht – macht ab HH:MM Uhr automatisch weiter“ und setzt dieselbe Phase danach allein fort. Nennt die Meldung eine Uhrzeit (Zeitstempel), gilt diese plus 2 Minuten, sonst wird `waitMinutes` gewartet und dann erneut versucht.

Optional in der Config (Standardwerte):

```json
"limit": { "waitMinutes": 30, "maxResumes": 12, "timezone": "Europe/Berlin" }
```

Nach `maxResumes` Pausen am Stück gibt es den normalen Fehlerkommentar (Schutz vor Endlosschleifen). Ein Kommentar des Menschen startet wie bisher sofort neu.
