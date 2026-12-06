import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { respond, llmProvider, FIELDS } from "./agent.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, "..", "public");
const PORT = Number(process.env.PORT || 3000);

// In-memory demo store (free hosting: resets on restart). Seeded with fictional sample requests.
// Customer details are stored only after the visitor consents (checkbox or a spoken yes).
const sessions = new Map();
const leads = new Map();
const now = Date.now();
const ago = (m) => new Date(now - m * 60000).toISOString();
const seed = [
  { name: "Daniel Moreau", phone: "+1 555 010 0188", email: "", address: "214 Birch Lane, Brookhaven Heights", postalCode: "55501", service: "AC repair", problem: "AC runs but blows warm air; breaker has not tripped", system: "12-year-old split system", urgency: "Soon", window: "Tomorrow morning", min: 55,
    summary: "Daniel Moreau needs AC repair (blows warm air). Urgency: Soon. Preferred: Tomorrow morning.",
    transcript: [["visitor", "My AC is running but it's blowing warm air"], ["agent", "I'm sorry to hear that. We use your details only to arrange your service. Is it OK if I take your details?"], ["visitor", "Yes, that's fine"], ["agent", "Thank you. May I have your full name?"]] },
  { name: "Priya Nair", phone: "+1 555 010 0121", email: "", address: "88 Lakeshore Drive, Pinecrest", postalCode: "M5V 0A0", service: "Heating / furnace repair", problem: "No heat, furnace not igniting, -12°C outside", system: "Gas furnace, 8 years", urgency: "Emergency", window: "As soon as possible", min: 18,
    summary: "Priya Nair needs Heating / furnace repair (no heat at -12°C). Urgency: Emergency. Preferred: As soon as possible.", transcript: [["visitor", "No heat, furnace won't start and it's -12 degrees outside"], ["agent", "That sounds urgent. We use your details only to arrange your service. Is it OK if I take your details?"]] },
  { name: "Lukas Weber", phone: "+49 30 555 0123", email: "", address: "Lindenweg 12, Oak Hollow", postalCode: "10115", service: "Maintenance tune-up", problem: "Annual tune-up before winter", system: "Heat pump, 5 years", urgency: "Routine", window: "Next week, afternoons", min: 190,
    summary: "Lukas Weber needs a Maintenance tune-up (annual). Urgency: Routine. Preferred: Next week, afternoons.", transcript: [] },
];
for (const s of seed) {
  const id = randomUUID(); const { min, transcript, ...rest } = s;
  leads.set(id, { id, ...rest, status: "Complete", consent: true, source: "sample", transcript: transcript.map(([role, text]) => ({ role, text })), createdAt: ago(min), updatedAt: ago(min) });
}

const send = (res, status, body, type = "application/json; charset=utf-8") => {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
async function readJson(req) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > 64 * 1024) throw new Error("too large"); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };
const hits = new Map();
function limited(ip) { const t = Date.now(); const arr = (hits.get(ip) || []).filter((x) => t - x < 60000); arr.push(t); hits.set(ip, arr); return arr.length > 40; }
const complete = (l) => !!(l.name && l.phone && l.address && l.postalCode && l.service && l.urgency && l.window);

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname === "/health") return send(res, 200, { ok: true, ai: llmProvider() });

    if (req.method === "POST" && url.pathname === "/api/chat") {
      const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
      if (limited(ip)) return send(res, 429, { error: "Too many messages, please wait a minute." });
      const body = await readJson(req);
      const text = String(body.text || "").trim().slice(0, 500);
      if (!text) return send(res, 400, { error: "Empty message" });
      const sid = String(body.sessionId || "").slice(0, 64) || randomUUID();
      let session = sessions.get(sid);
      if (!session) { session = { id: sid, messages: [], lead: {}, st: {}, consent: false, askedFor: null }; sessions.set(sid, session); }
      if (typeof body.consent === "boolean") {
        if (session.consent && !body.consent) { leads.delete(sid); session.lead = {}; session.st = {}; session.askedFor = null; } // consent withdrawn: erase
        const granted = body.consent && !session.consent;
        session.consent = body.consent;
        if (granted && session.askedFor === "consent") session.askedFor = "name"; // consent given via the checkbox; take the next answer as the name
      }
      const out = await respond(session, text);
      session.messages.push({ role: "visitor", text }, { role: "agent", text: out.reply });
      session.messages = session.messages.slice(-40);
      let lead = null;
      if (session.consent) {
        for (const k of FIELDS) if (out.lead?.[k]) session.lead[k] = out.lead[k];
        if (session.lead.name || session.lead.phone || session.lead.email || session.lead.service) {
          const prev = leads.get(sid);
          lead = prev || { id: sid, createdAt: new Date().toISOString(), source: "website voice widget", consent: true };
          Object.assign(lead, FIELDS.reduce((o, k) => ((o[k] = session.lead[k] || ""), o), {}), { summary: out.summary || lead.summary || "", status: complete(session.lead) ? "Complete" : "In progress", transcript: session.messages.slice(-24), updatedAt: new Date().toISOString() });
          leads.set(sid, lead);
        }
      }
      if (sessions.size > 2000) sessions.delete(sessions.keys().next().value);
      if (leads.size > 500) leads.delete(leads.keys().next().value);
      const captured = session.consent ? FIELDS.reduce((o, k) => ((o[k] = session.lead[k] || ""), o), {}) : {};
      return send(res, 200, { sessionId: sid, reply: out.reply, source: out.source, consent: !!session.consent, captured, summary: out.summary, safety: !!out.safety, leadSaved: !!lead });
    }

    if (req.method === "GET" && url.pathname === "/api/leads") {
      return send(res, 200, { leads: [...leads.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) });
    }

    let p = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!path.extname(p) && fs.existsSync(path.join(PUBLIC, p + ".html"))) p += ".html";
    const file = path.normalize(path.join(PUBLIC, p));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, "Not found", "text/plain");
    return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || "application/octet-stream");
  } catch (err) {
    console.error("Request error:", err.message);
    return send(res, 500, { error: "Something went wrong" });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(PORT, () => console.log(`CoolBreeze AI Receptionist on :${PORT} (ai=${llmProvider()})`));
