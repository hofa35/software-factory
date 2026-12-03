// Server-Monitor: Messfühler für den VPS.
// Läuft als kleiner Container, liest nur: Auslastung des Servers, Container (über den Docker-Socket,
// ausschließlich GET-Anfragen) und den Schritt laufender Factory-Jobs (status.json).
// Antwortet nur über HTTPS und nur mit dem richtigen Schlüssel (Token).
import { createServer } from "node:https";
import { request } from "node:http";
import { readFileSync, readdirSync, statfsSync, existsSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { join } from "node:path";

const CONF = process.env.SONDE_CONF ?? "/conf";
const PORT = Number(process.env.SONDE_PORT ?? 4011);
const SOCKET = process.env.DOCKER_SOCKET ?? "/var/run/docker.sock";
const JOBS = process.env.SONDE_JOBS ?? "/jobs";
const PROC = process.env.SONDE_PROC ?? "/proc";
const TOKEN = readFileSync(join(CONF, "token"), "utf8").trim();

// ---------- Docker (nur lesen) ----------
function dockerGet(path, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: SOCKET, path, method: "GET", timeout: timeoutMs }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        if (res.statusCode >= 400) return reject(new Error(`docker ${res.statusCode}`));
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("docker timeout")));
    req.on("error", reject);
    req.end();
  });
}

export function gruppeVon(name, labels = {}) {
  if (name === "sf-monitor") return "sonstige";
  if (labels["software-factory"] === "1" || labels["sf.preview"] === "1" || labels["sf.improve"] === "1" || name.startsWith("sf-")) return "factory";
  if (/n8n|traefik/i.test(name)) return "bestellsystem";
  return "sonstige";
}

export function cpuProzent(s) {
  const cpu = s?.cpu_stats, pre = s?.precpu_stats;
  if (!cpu?.cpu_usage || !pre?.cpu_usage) return null;
  const d = cpu.cpu_usage.total_usage - pre.cpu_usage.total_usage;
  const sys = (cpu.system_cpu_usage ?? 0) - (pre.system_cpu_usage ?? 0);
  if (d < 0 || sys <= 0) return 0;
  return Math.round((d / sys) * 1000) / 10; // Anteil am ganzen Server (wie die Gesamtanzeige, 100 % = alle Kerne)
}

export function speicherMB(s) {
  const m = s?.memory_stats;
  if (!m?.usage) return null;
  const cache = m.stats?.inactive_file ?? m.stats?.total_inactive_file ?? 0;
  return Math.round((m.usage - cache) / 1048576);
}

function jobSchritt(repo, issue) {
  if (!repo || !issue) return null;
  const f = join(JOBS, `${repo.replace("/", "__")}__${issue}`, "status.json");
  try {
    const j = JSON.parse(readFileSync(f, "utf8"));
    return { status: j.status ?? null, step: j.step ?? null, at: j.at ?? null };
  } catch { return null; }
}

async function container() {
  const list = await dockerGet("/containers/json?all=1");
  const laufend = list.filter((c) => c.State === "running");
  const stats = await Promise.all(laufend.map((c) => dockerGet(`/containers/${c.Id}/stats?stream=false`).catch(() => null)));
  const byId = new Map(laufend.map((c, i) => [c.Id, stats[i]]));
  return list.map((c) => {
    const name = (c.Names?.[0] ?? c.Id).replace(/^\//, "");
    const l = c.Labels ?? {};
    const s = byId.get(c.Id);
    const out = {
      name, gruppe: gruppeVon(name, l), zustand: c.State, info: c.Status,
      cpu: s ? cpuProzent(s) : null, speicherMB: s ? speicherMB(s) : null,
      limitMB: s?.memory_stats?.limit ? Math.round(s.memory_stats.limit / 1048576) : null,
    };
    if (l["software-factory"] === "1") {
      out.job = {
        repo: l["sf.repo"] ?? null, issue: Number(l["sf.issue"]) || null, phase: l["sf.phase"] ?? null,
        mode: l["sf.mode"] ?? null, modell: l["sf.model"] ?? null,
        schritt: jobSchritt(l["sf.repo"], l["sf.issue"]),
      };
    }
    if (l["sf.preview"] === "1") out.vorschau = { repo: l["sf.repo"] ?? null, issue: Number(l["sf.issue"]) || null };
    return out;
  });
}

// ---------- Server (aus /proc, nur lesen) ----------
function cpuZeiten() {
  const z = readFileSync(join(PROC, "stat"), "utf8").split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
  const idle = z[3] + (z[4] ?? 0);
  const total = z.reduce((a, b) => a + b, 0);
  return { idle, total };
}
let letzteCpu = cpuZeiten();
let cpuJetzt = 0;
setInterval(() => {
  const n = cpuZeiten();
  const dt = n.total - letzteCpu.total, di = n.idle - letzteCpu.idle;
  if (dt > 0) cpuJetzt = Math.round((1 - di / dt) * 1000) / 10;
  letzteCpu = n;
}, 2000).unref();

function server() {
  const mem = Object.fromEntries(readFileSync(join(PROC, "meminfo"), "utf8").split("\n").filter(Boolean)
    .map((z) => { const [k, v] = z.split(":"); return [k.trim(), parseInt(v, 10) * 1024]; }));
  const fs = statfsSync(existsSync("/host-root") ? "/host-root" : "/");
  const [l1, l5, l15] = readFileSync(join(PROC, "loadavg"), "utf8").split(" ").map(Number);
  const kerne = readFileSync(join(PROC, "stat"), "utf8").split("\n").filter((z) => /^cpu\d+/.test(z)).length || 1;
  return {
    cpu: cpuJetzt, kerne, last: [l1, l5, l15],
    speicher: { gesamt: mem.MemTotal, frei: mem.MemAvailable, swapGesamt: mem.SwapTotal ?? 0, swapFrei: mem.SwapFree ?? 0 },
    platte: { gesamt: fs.blocks * fs.bsize, frei: fs.bavail * fs.bsize },
    laufzeitSek: Math.round(Number(readFileSync(join(PROC, "uptime"), "utf8").split(" ")[0])),
  };
}

// Container-Werte höchstens alle 10 Sekunden neu holen (spart Leistung)
let cache = { zeit: 0, daten: null, fehler: null };
let laeuft = null;
async function containerGecached() {
  if (Date.now() - cache.zeit < 10_000) return cache;
  if (!laeuft) laeuft = container().then((d) => (cache = { zeit: Date.now(), daten: d, fehler: null }))
    .catch((e) => (cache = { zeit: Date.now(), daten: cache.daten, fehler: String(e.message ?? e) }))
    .finally(() => (laeuft = null));
  await laeuft;
  return cache;
}

function tokenOk(req) {
  const h = String(req.headers.authorization ?? "");
  const t = Buffer.from(h.startsWith("Bearer ") ? h.slice(7) : "");
  const soll = Buffer.from(TOKEN);
  return t.length === soll.length && timingSafeEqual(t, soll);
}

if (process.env.SONDE_NO_SERVER !== "1") {
  createServer({ key: readFileSync(join(CONF, "key.pem")), cert: readFileSync(join(CONF, "cert.pem")) }, async (req, res) => {
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
    if (req.method !== "GET") return send(405, { fehler: "nur lesen" });
    if (!tokenOk(req)) return send(401, { fehler: "falscher Schlüssel" });
    if (req.url !== "/status") return send(404, { fehler: "unbekannt" });
    try {
      const c = await containerGecached();
      send(200, { zeit: new Date().toISOString(), server: server(), container: c.daten ?? [], containerFehler: c.fehler });
    } catch (e) { send(500, { fehler: String(e.message ?? e) }); }
  }).listen(PORT, () => console.log(`Messfühler läuft auf Port ${PORT}`));
}
