// Server-Monitor für den Windows-Desktop.
// Kleines Programm, das nur auf deinem PC läuft (http://127.0.0.1:4790).
// Holt die Werte vom Messfühler auf dem Server und den Factory-Status von GitHub
// und zeigt beides in einer schmalen Leiste am Bildschirmrand.
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
import { connect as tlsConnect } from "node:tls";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HIER = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MONITOR_PORT ?? 4790);
const EINST = process.env.MONITOR_EINSTELLUNGEN ?? join(HIER, "einstellungen.json");
const SONDE_PORT = Number(process.env.MONITOR_SONDE_PORT ?? 4011);
const GH_BASE = process.env.MONITOR_GITHUB_BASE ?? "https://api.github.com";

// Status-Labels der Factory → Anzeige
export const STATUS = {
  new: "Neu", checking: "In Prüfung", question: "Rückfrage", rejected: "Abgelehnt", approved: "Freigegeben",
  working: "In Arbeit", accepting: "Abnahme", review: "Review", done: "Fertig", failed: "Fehlgeschlagen",
};
export const SCHRITTE = { architecture: "Architektur", implementing: "Umsetzung", verifying: "Tests" };
export const PHASEN = { check: "Prüfen", build: "Bauen", accept: "Abnahme", improve: "Verbessern" };

// ---------- Einstellungen ----------
const STANDARD = { adresse: "", schluessel: "", githubToken: "", repos: ["hofa35/oberstufen-navigator-desktop"], zertifikat: "", openrouterLabel: "einfach" };
function laden() {
  try { return { ...STANDARD, ...JSON.parse(readFileSync(EINST, "utf8")) }; } catch { return { ...STANDARD }; }
}
function speichern(e) { writeFileSync(EINST, JSON.stringify(e, null, 2)); }
let einst = laden();

// ---------- Messfühler (HTTPS mit festgehaltenem Zertifikat) ----------
// Beim ersten Kontakt wird das Zertifikat des Servers gemerkt. Danach wird nur noch mit genau
// diesem Zertifikat gesprochen; der Schlüssel geht nie an einen anderen Server.
function zertifikatHolen(host) {
  return new Promise((resolve, reject) => {
    const s = tlsConnect({ host, port: SONDE_PORT, rejectUnauthorized: false, timeout: 6000 }, () => {
      const c = s.getPeerCertificate(true);
      s.end();
      if (!c?.raw) return reject(new Error("kein Zertifikat"));
      const b64 = c.raw.toString("base64").match(/.{1,64}/g).join("\n");
      resolve(`-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`);
    });
    s.on("timeout", () => s.destroy(new Error("Server antwortet nicht")));
    s.on("error", reject);
  });
}

function sondeAbfragen() {
  return new Promise(async (resolve, reject) => {
    if (!einst.adresse || !einst.schluessel) return reject(new Error("Adresse und Schlüssel fehlen (Einstellungen)"));
    try {
      if (!einst.zertifikat) { einst.zertifikat = await zertifikatHolen(einst.adresse); speichern(einst); }
    } catch (e) { return reject(e); }
    const req = httpsRequest({
      host: einst.adresse, port: SONDE_PORT, path: "/status", method: "GET", timeout: 15000,
      ca: einst.zertifikat, checkServerIdentity: () => undefined, // Zertifikat ist festgehalten, Name egal
      headers: { authorization: `Bearer ${einst.schluessel}` },
    }, (res) => {
      let b = ""; res.setEncoding("utf8");
      res.on("data", (c) => (b += c));
      res.on("end", () => {
        if (res.statusCode === 401) return reject(new Error("Schlüssel passt nicht"));
        if (res.statusCode !== 200) return reject(new Error(`Server meldet ${res.statusCode}`));
        try { resolve(JSON.parse(b)); } catch (e) { reject(e); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("Server antwortet nicht")));
    req.on("error", (e) => reject(/certificate|self.signed|CERT/i.test(e.message)
      ? new Error("Das Zertifikat des Servers hat sich geändert. Wenn du den Messfühler neu eingerichtet hast: Einstellungen → „Zertifikat neu lernen“.")
      : e));
    req.end();
  });
}

// ---------- GitHub ----------
async function gh(pfad, method = "GET", body) {
  if (!einst.githubToken) throw new Error("GitHub-Schlüssel fehlt (Einstellungen)");
  const r = await fetch(`${GH_BASE}${pfad}`, {
    method,
    headers: { authorization: `Bearer ${einst.githubToken}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "server-monitor", ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) throw new Error("GitHub-Schlüssel ungültig oder abgelaufen");
  if (r.status === 403 || r.status === 404) throw new Error(`GitHub verweigert den Zugriff (${r.status}). Rechte des Schlüssels prüfen.`);
  if (!r.ok) throw new Error(`GitHub meldet ${r.status}`);
  return r.status === 204 ? null : r.json();
}

export function issueAufbereiten(repo, i, orLabel) {
  const namen = i.labels.map((l) => (typeof l === "string" ? l : l.name));
  const st = namen.find((n) => n.startsWith("factory:"))?.slice(8) ?? "new";
  return {
    repo, nummer: i.number, titel: i.title, url: i.html_url, status: st, statusText: STATUS[st] ?? st,
    openrouter: namen.includes(orLabel), aktualisiert: i.updated_at,
  };
}

// GraphQL zuerst: Die REST-Liste von GitHub hinkt neuen Issues manchmal viele Minuten hinterher.
const ISSUE_FELDER = "number title url updatedAt labels(first: 30) { nodes { name } }";
async function issuesGraphql(repo) {
  const [owner, name] = repo.split("/");
  const query = `query($o: String!, $n: String!) { repository(owner: $o, name: $n) {
    offen: issues(labels: ["factory"], states: OPEN, first: 50, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { ${ISSUE_FELDER} } }
    zu: issues(labels: ["factory"], states: CLOSED, first: 3, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { ${ISSUE_FELDER} } } } }`;
  const r = await gh("/graphql", "POST", { query, variables: { o: owner, n: name } });
  if (r.errors?.length || !r.data?.repository) throw new Error(r.errors?.[0]?.message ?? "GraphQL ohne Daten");
  const umbauen = (i) => ({ number: i.number, title: i.title, html_url: i.url, updated_at: i.updatedAt, labels: i.labels.nodes });
  return { offen: r.data.repository.offen.nodes.map(umbauen), zu: r.data.repository.zu.nodes.map(umbauen) };
}
async function issuesRest(repo) {
  const offen = (await gh(`/repos/${repo}/issues?labels=factory&state=open&per_page=50`)).filter((i) => !i.pull_request);
  const zu = (await gh(`/repos/${repo}/issues?labels=factory&state=closed&per_page=3&sort=updated`)).filter((i) => !i.pull_request);
  return { offen, zu };
}

async function factoryIssues() {
  const alle = [];
  for (const repo of einst.repos) {
    const { offen, zu } = await issuesGraphql(repo).catch(() => issuesRest(repo));
    for (const i of offen) alle.push(issueAufbereiten(repo, i, einst.openrouterLabel));
    for (const i of zu) alle.push({ ...issueAufbereiten(repo, i, einst.openrouterLabel), geschlossen: true });
  }
  return alle;
}

async function umschalten(repo, nummer, openrouter) {
  if (!einst.repos.includes(repo)) throw new Error("Repo nicht in den Einstellungen");
  const n = Number(nummer);
  if (!Number.isInteger(n) || n <= 0) throw new Error("ungültige Nummer");
  const label = encodeURIComponent(einst.openrouterLabel);
  if (openrouter) await gh(`/repos/${repo}/issues/${n}/labels`, "POST", { labels: [einst.openrouterLabel] });
  else await gh(`/repos/${repo}/issues/${n}/labels/${label}`, "DELETE").catch((e) => { if (!/404/.test(e.message)) throw e; });
}

// ---------- Zwischenspeicher: Server alle 5 s, GitHub alle 60 s ----------
const zustand = { sonde: null, sondeFehler: null, sondeZeit: null, cpuVerlauf: [], issues: null, githubFehler: null, githubZeit: null };
async function sondeTick() {
  try {
    const d = await sondeAbfragen();
    zustand.sonde = d; zustand.sondeFehler = null; zustand.sondeZeit = new Date().toISOString();
    zustand.cpuVerlauf.push(d.server.cpu); if (zustand.cpuVerlauf.length > 72) zustand.cpuVerlauf.shift();
  } catch (e) { zustand.sondeFehler = e.message; }
}
async function githubTick() {
  try { zustand.issues = await factoryIssues(); zustand.githubFehler = null; zustand.githubZeit = new Date().toISOString(); }
  catch (e) { zustand.githubFehler = e.message; }
}

// ---------- Lokale Webseite ----------
function antwort(res, code, obj, typ = "application/json; charset=utf-8") {
  res.writeHead(code, { "content-type": typ, "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(typeof obj === "string" ? obj : JSON.stringify(obj));
}
function lesen(req) {
  return new Promise((resolve, reject) => {
    let b = ""; req.setEncoding("utf8");
    req.on("data", (c) => { b += c; if (b.length > 20000) req.destroy(); });
    req.on("end", () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
  });
}
const oeffentlich = () => ({
  adresse: einst.adresse, repos: einst.repos, openrouterLabel: einst.openrouterLabel,
  schluesselGesetzt: !!einst.schluessel, githubGesetzt: !!einst.githubToken, zertifikatGemerkt: !!einst.zertifikat,
});

export function starten() {
  const server = createServer(async (req, res) => {
    // Nur Anfragen von dieser Seite selbst annehmen (Schutz gegen fremde Webseiten)
    if (req.headers.host !== `127.0.0.1:${PORT}` && req.headers.host !== `localhost:${PORT}`) return antwort(res, 403, { fehler: "nein" });
    if (req.method !== "GET" && req.headers["x-monitor"] !== "1") return antwort(res, 403, { fehler: "nein" });
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    try {
      if (req.method === "GET" && url.pathname === "/") return antwort(res, 200, readFileSync(join(HIER, "leiste.html"), "utf8"), "text/html; charset=utf-8");
      if (req.method === "GET" && url.pathname === "/daten") return antwort(res, 200, { ...zustand, einstellungen: oeffentlich() });
      if (req.method === "POST" && url.pathname === "/einstellungen") {
        const b = await lesen(req);
        if (typeof b.adresse === "string") { const a = b.adresse.trim(); if (a !== einst.adresse) einst.zertifikat = ""; einst.adresse = a; }
        if (typeof b.schluessel === "string" && b.schluessel.trim()) einst.schluessel = b.schluessel.trim();
        if (typeof b.githubToken === "string" && b.githubToken.trim()) einst.githubToken = b.githubToken.trim();
        if (Array.isArray(b.repos)) einst.repos = b.repos.map(String).map((s) => s.trim()).filter((s) => /^[\w.-]+\/[\w.-]+$/.test(s));
        if (b.zertifikatNeu === true) einst.zertifikat = "";
        speichern(einst);
        await Promise.all([sondeTick(), githubTick()]);
        return antwort(res, 200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/umschalten") {
        const b = await lesen(req);
        await umschalten(String(b.repo), b.nummer, !!b.openrouter);
        await githubTick();
        return antwort(res, 200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/beenden") { antwort(res, 200, { ok: true }); setTimeout(() => process.exit(0), 200); return; }
      antwort(res, 404, { fehler: "unbekannt" });
    } catch (e) { antwort(res, 400, { fehler: e.message }); }
  });
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE") { console.log("Server-Monitor läuft schon."); process.exit(0); }
    throw e;
  });
  server.listen(PORT, "127.0.0.1", () => console.log(`Server-Monitor: http://127.0.0.1:${PORT}`));
  sondeTick(); githubTick();
  setInterval(sondeTick, 5000);
  setInterval(githubTick, 60000);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) starten();
