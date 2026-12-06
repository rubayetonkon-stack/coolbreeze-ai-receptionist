import { BUSINESS, businessBlock } from "./business.js";

export const FIELDS = ["name", "phone", "email", "address", "postalCode", "service", "problem", "system", "urgency", "window"];
const NAME = "Riley";

export function llmProvider() {
  return (process.env.LLM_PROVIDER || ((process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY) ? "openai" : "mock")).toLowerCase();
}

/** returns { reply, lead, summary, source, safety } ; mutates session (lead, consent, st) */
export async function respond(session, text) {
  session.lead = session.lead || {};
  session.st = session.st || {};
  if (llmProvider() === "openai") {
    try {
      const out = await llmRespond(session, text);
      return { ...out, source: "ai" };
    } catch (err) {
      console.error("LLM failed, using rule-based fallback:", sanitize(err.message));
    }
  }
  return { ...ruleRespond(session, text), source: "rules" };
}

function sanitize(msg) {
  let t = String(msg || "").replace(/\s+/g, " ").trim();
  for (const k of [process.env.OPENAI_API_KEY, process.env.GEMINI_API_KEY, process.env.LLM_PROXY_SECRET]) if (k) t = t.split(k).join("[redacted]");
  return t.slice(0, 300);
}

export const GAS = /gas (smell|leak)|smell(s|ing)? (of )?gas|smell(s|ing)? (a )?gas|rotten egg|carbon monoxide|co alarm|co detector/i;
const GAS_MSG = "Safety first: if you smell gas, leave the building right now, don't use light switches or phones inside, and call your gas company or your local emergency number (911 / 112) from outside.";

// ---------------- AI (OpenAI-compatible endpoint; Gemini via the PageBot proxy) ----------------
async function llmRespond(session, text) {
  const base = (process.env.OPENAI_BASE_URL || (process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY ? "https://generativelanguage.googleapis.com/v1beta/openai" : "https://api.openai.com/v1")).replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || (process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY ? "gemini-2.5-flash" : "gpt-4o-mini");
  const apiKey = process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY;
  const system = `You are "${NAME}", the friendly virtual receptionist on the website of ${BUSINESS.name}. Customers are in the USA, Canada and the EU.
Your replies are SPOKEN ALOUD: 1 to 3 short sentences, no lists, no markdown, no emojis. Clear, warm North American English.
Answer questions ONLY from the business facts below; if unsure, say a dispatcher will confirm. Handle both °F and °C (convert when helpful, e.g. 95°F is 35°C).
SAFETY: if the customer mentions a gas smell, carbon monoxide or smoke, tell them to leave the building and call their gas company or local emergency number (911 / 112) from outside, and mark urgency "Emergency". No heat in freezing weather or no cooling in extreme heat is also "Emergency".

PRIVACY / CONSENT: Before collecting ANY personal detail, ask once: "We use your details only to arrange your service. Is it OK if I take your details?" and wait for a yes. consentGiven right now: ${session.consent ? "true" : "false"}. If it is false, do not ask for or store personal details; if the customer says no, politely offer the phone number ${BUSINESS.phone} instead.

After consent, collect ONE item at a time, in this order, skipping what you already have: full name, phone (any international format), email (optional, offer to skip), service address, ZIP / postal code (US ZIP, Canadian or EU postal code), service needed, short problem description, system type and age if known (optional), urgency (Emergency / Soon / Routine), preferred appointment window.
When you have everything, read back the details briefly and say a dispatcher will confirm shortly.

BUSINESS FACTS:
${businessBlock()}

Details already collected (JSON): ${JSON.stringify(session.consent ? session.lead : {})}

Return ONLY a JSON object, no code fences, exactly these keys:
{"reply":"what you say","consent":true or false,"lead":{"name":"","phone":"","email":"","address":"","postalCode":"","service":"","problem":"","system":"","urgency":"","window":""},"summary":"one English sentence summarising the request so far","safety":true or false}
"consent" is true only if the customer said yes (now or earlier) or consentGiven is true. Fill "lead" only with values the customer actually stated; "" for unknown. "urgency" must be Emergency, Soon, Routine or "". "service" is one of: AC repair, Heating / furnace repair, Maintenance tune-up, New system installation, Duct cleaning, Emergency service. "safety" is true only for gas/CO/smoke situations.`;

  const history = (session.messages || []).slice(-14).map((m) => ({ role: m.role === "visitor" ? "user" : "assistant", content: m.text }));
  const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  if (process.env.LLM_PROXY_SECRET) headers["x-llm-proxy-secret"] = process.env.LLM_PROXY_SECRET.trim();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try {
    res = await fetch(`${base}/chat/completions`, { method: "POST", headers, signal: ctrl.signal,
      body: JSON.stringify({ model, temperature: 0.3, messages: [{ role: "system", content: system }, ...history, { role: "user", content: text }] }) });
  } finally { clearTimeout(timer); }
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content || "";
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("LLM returned no JSON");
  const j = JSON.parse(m[0]);
  if (!j.reply) throw new Error("LLM JSON missing reply");
  if (j.consent === true) session.consent = true;
  const lead = session.consent ? cleanLead(j.lead || {}) : {};
  return { reply: String(j.reply).replace(/[*#_`]/g, "").trim(), lead, summary: String(j.summary || "").trim(), safety: j.safety === true || GAS.test(text) };
}

export function cleanLead(l) {
  const out = {};
  for (const k of FIELDS) {
    let v = String(l[k] ?? "").trim();
    if (!v || /^(unknown|n\/a|none|null|not sure)$/i.test(v)) continue;
    if (k === "phone") { const d = v.replace(/[^\d+]/g, ""); if (d.replace(/\D/g, "").length < 7) continue; v = d.startsWith("+") ? "+" + d.slice(1).replace(/\+/g, "") : d; }
    if (k === "urgency") { const u = /emerg/i.test(v) ? "Emergency" : /soon/i.test(v) ? "Soon" : /routine/i.test(v) ? "Routine" : ""; if (!u) continue; v = u; }
    out[k] = v.slice(0, 160);
  }
  return out;
}

// ---------------- Rule-based fallback (no API key needed) ----------------
const SERVICE_WORDS = [
  [/\b(ac|a\/c|air ?con(ditioner|ditioning)?|cooling|cool air|warm air|not cold|compressor)\b/i, "AC repair"],
  [/furnace|heat(er|ing)?\b|boiler|heat pump|no heat|thermostat/i, "Heating / furnace repair"],
  [/tune.?up|maintenance|service plan|annual|inspection|check.?up/i, "Maintenance tune-up"],
  [/install|replace(ment)?|new (system|unit|ac|furnace|hvac)|upgrade/i, "New system installation"],
  [/duct|vent cleaning/i, "Duct cleaning"],
  [/emergency/i, "Emergency service"],
];
const SLOTS = ["name", "phone", "email", "address", "postalCode", "service", "problem", "system", "urgency", "window"];
const PROMPTS = {
  name: "May I have your full name?",
  phone: "What's the best phone number to reach you? Any country format is fine.",
  email: "Would you like a confirmation by email? Share an address, or just say skip.",
  address: "What's the service address? Please include the ZIP / postal code.",
  postalCode: "Thanks. And what's the ZIP / postal code for that address?",
  service: "Which service do you need: AC repair, heating or furnace repair, a maintenance tune-up, a new system installation, or duct cleaning?",
  problem: "Can you describe what's going on? For example, no cooling, strange noises, or a tripped breaker.",
  system: "Do you know your system type and age? For example, a 10-year-old gas furnace. It's fine to say not sure.",
  urgency: "How urgent is it: an emergency, soon, or routine?",
  window: "What appointment window works best? For example, tomorrow morning or Thursday afternoon.",
};

export function findPostal(text) {
  const t = String(text || "");
  let m;
  if ((m = t.match(/\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/i))) return m[0].toUpperCase().replace(/^(.{3})[ -]?(.{3})$/, "$1 $2");
  if ((m = t.match(/\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/i)) && /[a-z]/i.test(m[0])) return m[0].toUpperCase();
  if ((m = t.match(/\b\d{4}\s?[A-Z]{2}\b/i))) return m[0].toUpperCase();
  if ((m = t.match(/\b\d{5}(?:-\d{4})?\b/))) return m[0];
  return "";
}
function findPhone(text) {
  const re = /(\+?\(?\d[\d\s().-]{5,}\d)/g;
  for (const m of String(text).matchAll(re)) {
    const digits = m[1].replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15) { const d = m[1].replace(/[^\d+]/g, ""); return { raw: m[1], value: d.startsWith("+") ? "+" + d.slice(1).replace(/\+/g, "") : d }; }
  }
  return null;
}
const titleCase = (s) => s.replace(/\b([a-z])/g, (c) => c.toUpperCase());
const YES = /\b(yes|yeah|yep|yup|sure|ok|okay|fine|go ahead|please do|that'?s fine|no problem|of course|absolutely|correct|right|sounds good|that is correct|looks good|all good)\b/i;
const NO = /\b(no|nope|nah|don'?t|do not|not ok|not okay|rather not|wrong|incorrect|change)\b/i;
const SKIP = /\b(skip|no email|don'?t have|do not have|rather not|prefer not|no thanks|none|n\/a|pass)\b|^no\.?$/i;
const QUESTION = /\?|^(how|what|when|where|do you|does|can you|could you|is there|are you|will|why|which|who)\b/i;

function urgencyFrom(t, isQ) {
  const cold = /(no|without|out of|not (working|giving|producing)|broken|stopped)[^.]{0,20}\bheat\b|furnace[^.]{0,25}(not working|broken|out|dead|stopped)|heater[^.]{0,25}(not working|broken|out|dead)/.test(t) && /freez|winter|snow|cold|below|sub.?zero|-\d|degrees/.test(t);
  const hot = /(no|without|out of|not (working|cooling)|broken|stopped|died)[^.]{0,20}\b(ac|a\/c|air ?conditioning|cooling)\b|ac[^.]{0,25}(not working|broken|died|dead|stopped)/.test(t) && /heat ?wave|extreme|scorching|very hot|boiling|\b(9\d|10\d)\b|\b(3[5-9]|4\d)\s?°?\s?c\b|baby|elderly|infant/.test(t);
  if ((!isQ && /emergenc/.test(t)) || /asap|right now|immediately|urgent|as soon as possible|flood|leaking water|burning smell|smoke|sparks/.test(t) || cold || hot) return "Emergency";
  if (/\bsoon\b|this week|in a few days|couple of days|tomorrow|next day|today/.test(t)) return "Soon";
  if (/routine|not urgent|no rush|whenever|next week|flexible|sometime|low priority|annual|maintenance/.test(t)) return "Routine";
  return "";
}

function cleanProblem(text) {
  const sents = text.trim().split(/(?<=[.?!])\s+/).filter((x) => !/\b(book|schedule|appointment|can you|could you|can i|could i|please send)\b/i.test(x));
  return (sents.join(" ") || text).trim().replace(/[, ]*(and |but )?(i|we) (want|need|would like|'d like|wanna) to (book|schedule|make)[^.?!]*/i, "").replace(/[, ]*(can|could|would) you (please )?(send|come|help)[^.?!]*[.?!]*$/i, "").replace(/[, ]*please (send|help)[^.?!]*[.?!]*$/i, "").replace(/^(hi|hello|hey)[,!. ]+/i, "").replace(/[.]+$/, "").replace(/^./, (c) => c.toUpperCase()).slice(0, 140);
}

function cleanWindow(text) {
  return text.trim().replace(/^(no|yes|yeah|nope|actually)[,. ]+/i, "").replace(/^(please )?(change|make|set|move) (the |my )?(time|window|appointment)( it)? to\s+/i, "").replace(/^(i('d| would) (like|prefer)|how about|let'?s say)\s+/i, "").replace(/[.]+$/, "").replace(/^./, (c) => c.toUpperCase()).slice(0, 80);
}

function tempReply(text) {
  const m = text.match(/(-?\d{1,3})\s*(°\s*)?(f\b|c\b|fahrenheit|celsius|degrees?)/i);
  if (!m) return "";
  let n = Number(m[1]); const u = (m[3] || "").toLowerCase();
  const isC = u.startsWith("c") || (u.startsWith("degree") && /celsius|°c|\bc\b/i.test(text)) || (u.startsWith("degree") && n <= 45 && n >= -30 && /\bc\b|celsius|canada|europe|euro/i.test(text));
  if (isC) { const f = Math.round(n * 9 / 5 + 32); return `${n}°C is about ${f}°F.`; }
  const c = Math.round((n - 32) * 5 / 9); return `${n}°F is about ${c}°C.`;
}

function ruleRespond(session, text) {
  const lead = session.lead; const st = session.st;
  const t = text.toLowerCase();
  const parts = []; let safety = false;
  const asked = session.askedFor || null;
  session.askedFor = null;
  const before = JSON.stringify(lead);

  // 1. Safety first
  if (GAS.test(text)) { safety = true; lead.urgency = "Emergency"; if (!lead.problem) lead.problem = "Reported gas smell (customer told to leave and call 911 / 112)"; if (!lead.service) lead.service = "Emergency service"; parts.push(GAS_MSG); st.gas = true; }

  // 2. Consent answer
  if (asked === "consent" && !session.consent) {
    if (YES.test(text) && !/\bno\b/i.test(text.replace(/no problem/i, ""))) { session.consent = true; parts.push("Thank you."); }
    else if (NO.test(text)) { st.declined = true; parts.push(`No problem, I won't take any details. You can call us at ${BUSINESS.phone} anytime, and I'm happy to keep answering questions.`); return finish(session, parts, "Visitor declined to share details.", safety); }
  }
  if (st.declined && !session.consent) { /* only FAQ from here */ }

  // 3. Extract (non-personal first; personal only with consent)
  for (const [re, label] of SERVICE_WORDS) if (re.test(text)) { if (!lead.service || asked === "service" || label === "Emergency service" && !lead.service) lead.service = label; break; }
  const u = urgencyFrom(t, QUESTION.test(text.trim())); if (u && (!lead.urgency || asked === "urgency" || u === "Emergency")) lead.urgency = u;
  if (!lead.problem && lead.service && text.length > 14 && /not |won't|isn't|broken|noise|leak|warm|hot|cold|stopp|dead|smell|trip|frozen|ice|cycling|error|fail/i.test(text)) lead.problem = cleanProblem(text);
  const yrs = t.match(/(\d{1,2})[- ]?(?:year|yr)s?[- ]?old/); if (yrs && !lead.system) lead.system = text.trim().slice(0, 100);

  if (session.consent) {
    const ph = asked !== "address" ? findPhone(text) : null;
    if (ph) lead.phone = ph.value;
    const em = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i); if (em) lead.email = em[0];
    else if (asked === "email" && SKIP.test(text)) { st.emailSkipped = true; }
    const nm = text.match(/(?:my name is|this is|i am|i'm|name's|it's|call me)\s+([A-Za-z][A-Za-z .'-]{1,40})/i);
    if (nm && !/\b(calling|looking|having|need|with|in a)\b/i.test(nm[1])) lead.name = titleCase(nm[1].replace(/\b(and|my|phone|number|email|the|at)\b.*$/i, "").trim());
    else if (asked === "name" && !ph && !em && text.trim().split(/\s+/).length <= 5 && !/^(yes|yeah|yep|yup|sure|ok|okay|skip|no|none)\b/i.test(text.trim())) lead.name = titleCase(text.trim().replace(/[.!,]+$/, ""));
    if (asked === "address" || asked === "postalCode") {
      const stripped = ph ? text.replace(ph.raw, "") : text;
      const pc = findPostal(stripped) || ((asked === "postalCode" || asked === "address") && /\b\d{4}\b/.test(stripped) ? stripped.match(/\b\d{4}\b/)[0] : "");
      if (pc) lead.postalCode = pc;
      if (asked === "address") lead.address = stripped.trim().replace(/[.]+$/, "").slice(0, 120);
      else if (!pc && stripped.trim().length <= 12) lead.postalCode = stripped.trim().toUpperCase();
    }
    if (asked === "problem" && !(u && text.length < 14)) lead.problem = cleanProblem(text);
    if (asked === "system") lead.system = /not sure|don'?t know|no idea|unknown|unsure/i.test(text) ? "Not sure" : text.trim().slice(0, 100);
    if (asked === "window" || (asked !== "fix" && asked !== "confirm" && lead.name && /tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|morning|afternoon|evening|asap|this week|next week|anytime|\d\s?(am|pm)/i.test(text) && st.started)) { if (!st.confirmed || asked === "window") lead.window = cleanWindow(text); }
    if (asked === "service" && !lead.service) lead.service = text.trim().slice(0, 60);
    if (asked === "urgency" && !u) { st.urgTries = (st.urgTries || 0) + 1; if (st.urgTries >= 2) lead.urgency = "Routine"; }
    if (asked === "fix" || asked === "confirm") {
      const pc2 = findPostal(text); if (pc2 && text.length > 8) { lead.postalCode = pc2; lead.address = text.trim().replace(/[.]+$/, "").slice(0, 120); }
      if (/tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|morning|afternoon|evening|asap|this week|next week|anytime|\d\s?(am|pm)/i.test(text) && !YES.test(text.replace(/\b(morning|afternoon)\b/gi, ""))) lead.window = cleanWindow(text);
      if (/emergency|soon|routine/i.test(text) && u) lead.urgency = u;
    }
  }

  if (u === "Emergency" && !safety && !st.urgentTold) { st.urgentTold = true; parts.push("That sounds urgent, and we do have emergency technicians on call 24/7."); }

  // 4. FAQ answers
  const q = QUESTION.test(text.trim());
  const faq = !asked || q || asked === "consent" ? faqParts(t, text, q) : [];
  parts.push(...faq);

  // 5. Post-confirmation
  if (st.confirmed) {
    if (asked === "confirm" || asked === "fix") {
      const changed = JSON.stringify(lead) !== before;
      if (changed) { st.confirmed = false; parts.push("Got it, I've updated that."); }
      else if (asked === "confirm" && NO.test(text) && !YES.test(text)) { st.confirmed = false; parts.push("No problem. Tell me what to change, for example your phone number, address or time."); session.askedFor = "fix"; return finish(session, parts, null, safety); }
      else if (asked === "confirm") { parts.push("Wonderful, you're all set. A dispatcher will confirm your appointment shortly. Is there anything else I can help with?"); return finish(session, parts, null, safety); }
      else { parts.push("Sorry, I didn't catch what to change. You can say, for example, my phone number is something else, or give me a new address or time."); session.askedFor = "fix"; return finish(session, parts, null, safety); }
    }
  }

  // 6. Decide whether we're in the service-request flow
  const wants = st.started || lead.service || lead.urgency === "Emergency" || /book|schedule|appointment|send (someone|a tech)|come out|technician|need (a |an )?(repair|service|someone|help)|fix|quote|estimate|install/i.test(t) || asked === "fix";
  if (wants && !session.consent) {
    if (st.declined) { /* stay quiet */ }
    else if (asked === "consent") { parts.push("Is it OK if I take your details so we can arrange your service? We use them only for that."); session.askedFor = "consent"; }
    else if (!st.askedConsent) { st.started = true; st.askedConsent = true; parts.push(`${parts.length ? "" : "Happy to help arrange that. "}We use your details only to arrange your service. Is it OK if I take your details?`); session.askedFor = "consent"; }
    else { session.askedFor = "consent"; parts.push("Is it OK if I take your details?"); }
    return finish(session, parts, null, safety);
  }
  if (wants && session.consent) {
    st.started = true;
    const next = SLOTS.find((s) => {
      if (s === "email") return !lead.email && !st.emailSkipped;
      if (s === "system") return !lead.system && !st.systemAsked;
      if (s === "urgency") return !lead.urgency;
      return !lead[s];
    });
    if (next === "postalCode" && lead.address) { /* ask postal only */ }
    if (next) { if (next === "system") st.systemAsked = true; session.askedFor = next; parts.push(PROMPTS[next]); }
    else if (!st.confirmed) {
      st.confirmed = true; session.askedFor = "confirm";
      parts.push(`Let me confirm: ${lead.name}, ${lead.phone}, at ${lead.address}${lead.postalCode && !lead.address.includes(lead.postalCode) ? ", " + lead.postalCode : ""}. You need ${lead.service}: ${lead.problem}.${lead.system ? " System: " + lead.system + "." : ""} Urgency: ${lead.urgency}. Preferred window: ${lead.window}. Is everything correct?`);
    } else { parts.push("Thanks, I've updated that. Anything else to change?"); session.askedFor = "confirm"; }
  }
  if (!parts.length) parts.push(`I can help with our services, prices, hours and service area, or arrange a visit. What would you like to know?`);
  return finish(session, parts, null, safety);
}

function finish(session, parts, summaryOverride, safety) {
  const l = session.lead;
  let summary = summaryOverride;
  if (!summary) summary = l.service ? `${l.name || "Customer"} needs ${l.service}${l.problem ? ` (${l.problem.slice(0, 80)})` : ""}${l.urgency ? `. Urgency: ${l.urgency}` : ""}${l.window ? `. Preferred: ${l.window}` : ""}.` : "Visitor asked general questions.";
  return { reply: parts.filter(Boolean).join(" "), lead: session.consent ? { ...l } : {}, summary, safety };
}

function faqParts(t, text, q) {
  const parts = [];
  const temp = /degree|°|celsius|fahrenheit|thermostat|temperature|\b\d{2,3}\s?[fc]\b/i.test(text) ? tempReply(text) : "";
  if (temp) parts.push(temp);
  const asksPrice = /price|cost|fee|charge|how much|diagnostic|quote|estimate|rates?\b|\$|financ|cheap|afford/.test(t);
  if (/hour|open|close|when are you|what time/.test(t) && !/appointment window/.test(t)) parts.push(`We're open ${BUSINESS.hours}`);
  if (asksPrice) {
    const hit = SERVICE_WORDS.find(([re]) => re.test(text));
    const s = hit && BUSINESS.services.find((x) => x.key.toLowerCase().startsWith(hit[1].toLowerCase().slice(0, 6)));
    if (/diagnostic/.test(t)) parts.push("Our diagnostic fee is $89, and it's waived if you go ahead with the repair.");
    else if (s) parts.push(`${s.key}: ${s.price}.`);
    else parts.push("Our diagnostic is $89, waived with a repair. Tune-ups are $129, AC or furnace repairs start at $149, and duct cleaning starts at $349.");
  } else if (/what services|services do you|do you (offer|do|repair|install|fix|service)|what do you (offer|do)/.test(t)) {
    parts.push("We do AC repair, heating and furnace repair, maintenance tune-ups, new system installation, duct cleaning, and 24/7 emergency service.");
  }
  if (/service area|do you (serve|cover|come|travel)|where are you|located|location|what areas|my (zip|postal)|my area/.test(t)) parts.push(`We serve ${BUSINESS.area}.`);
  if (/emergency|24\/7|24 hour|after.?hours|weekend|middle of the night/.test(t) && q) parts.push("We have emergency technicians on call 24/7, with same-day response. As a guide, no cooling above about 95°F (35°C) or no heat in freezing weather counts as an emergency.");
  if (/pay|card|check\b|cash|financ|warrant|guarantee/.test(t) && q) parts.push("We accept all major cards, cash, check and e-transfer. Installs have 0% financing for 12 months with approval, and repairs carry a one-year labor warranty.");
  if (/licen|insur|certif|nate|background/.test(t)) parts.push("Our technicians are licensed, insured, background-checked and NATE-certified.");
  if (/brand|carrier|trane|lennox|rheem|goodman|daikin|mitsubishi/.test(t)) parts.push("We service all major brands.");
  if (/^(hi|hello|hey|good (morning|afternoon|evening))\b/.test(t) && !parts.length) parts.push(`Hi, thanks for visiting ${BUSINESS.name}.`);
  if (/thank/.test(t) && !parts.length) parts.push("You're welcome!");
  return parts;
}
