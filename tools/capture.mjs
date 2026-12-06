import pkg from "/workspace/portfolio/tools/node_modules/playwright-core/index.js";
import fs from "node:fs";
const { chromium } = pkg;
const BASE = process.argv[2] || "https://coolbreeze-ai-receptionist.onrender.com";
const MODE = process.argv[3] || "shots";
const IMG = "/workspace/fiverr-gigs/profile-extras/images";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--font-render-hinting=none"] });

// Masks the last 4 digits of any phone-like number in the page text (Fiverr: no phone numbers in images/videos).
const MASK = () => {
  const re = /\+?\(?\d[\d\s().-]{6,}\d/g;
  const mask = (m) => { const d = m.replace(/\D/g, ""); if (d.length < 7 || d.length > 15) return m; let c = 0, out = ""; for (let i = m.length - 1; i >= 0; i--) { if (/\d/.test(m[i]) && c < 4) { out = "•" + out; c++; } else out = m[i] + out; } return out; };
  let busy = false;
  const run = () => { if (busy) return; busy = true; const w = document.createTreeWalker(document.body || document, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.nodeValue && re.test(n.nodeValue)) { re.lastIndex = 0; const nv = n.nodeValue.replace(re, mask); if (nv !== n.nodeValue) n.nodeValue = nv; } re.lastIndex = 0; } busy = false; };
  new MutationObserver(run).observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener("DOMContentLoaded", run); setInterval(run, 400);
};
async function newCtx(extra = {}) { const c = await b.newContext({ viewport: { width: 1280, height: 800 }, ...extra }); await c.addInitScript(MASK); return c; }
const waitReply = (p) => p.waitForFunction(() => !document.querySelector("#vwStatus").textContent.includes("Thinking"), null, { timeout: 40000 });
async function typed(p, text, delay = 25) { await p.click("#vwInput"); await p.type("#vwInput", text, { delay }); await sleep(250); await p.press("#vwInput", "Enter"); await waitReply(p); await sleep(900); }
async function voice(p, text, wordMs = 200) {
  await p.evaluate(() => { document.querySelector("#vwMic").classList.add("listening"); document.querySelector("#vwStatus").innerHTML = '<span class="wave"><i></i><i></i><i></i><i></i></span>Listening… speak now'; const d = document.createElement("div"); d.className = "msg interim"; d.id = "fakeInterim"; document.querySelector("#vwBody").appendChild(d); });
  const words = text.split(" ");
  for (let i = 1; i <= words.length; i++) { await p.evaluate((t) => { const d = document.getElementById("fakeInterim"); d.textContent = t; d.parentNode.scrollTop = 1e6; }, words.slice(0, i).join(" ")); await sleep(wordMs); }
  await sleep(300);
  await p.evaluate((t) => { document.getElementById("fakeInterim").remove(); document.querySelector("#vwMic").classList.remove("listening"); window.__vw.send(t, "voice"); }, text);
  await sleep(200); await waitReply(p); await sleep(1000);
}
async function seedExtra() { // a few real requests through the API, with consent
  const post = (sid, text) => fetch(BASE + "/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, sessionId: sid, consent: true }) });
  const flow = ["Hi, I'd like to book an annual maintenance tune-up for my heat pump", "Hannah Becker", "+49 151 555 0142", "skip", "Gartenstrasse 7, Oak Hollow 80331", "Heat pump, about 4 years old", "routine", "Next Tuesday afternoon", "yes"];
  const sid = "seed-" + Math.random().toString(36).slice(2, 8); for (const m of flow) { await post(sid, m); await sleep(150); }
}

if (MODE === "shots") {
  await seedExtra();
  const ctx = await newCtx(); const p = await ctx.newPage();
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 }); await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await p.reload(); await sleep(1500);
  await p.screenshot({ path: `${IMG}/coolbreeze-1-website-and-voice-widget.png` });
  await p.click("#vwFab"); await sleep(600);
  await voice(p, "My furnace stopped working and it's freezing outside, can you send someone?", 55);
  await typed(p, "Yes, that's fine", 10);
  await voice(p, "Alex Rivera", 55);
  await voice(p, "+1 613 555 0177", 55);
  await typed(p, "skip", 10);
  await typed(p, "58 Cedar Avenue, Pinecrest, K2P 1A4", 5);
  await typed(p, "Gas furnace, about 12 years old", 5);
  await typed(p, "As soon as possible tonight", 5);
  await sleep(500);
  await p.screenshot({ path: `${IMG}/coolbreeze-2-conversation-and-service-request.png` });
  await p.goto(BASE + "/dashboard", { waitUntil: "domcontentloaded", timeout: 60000 }); await sleep(1800);
  await p.screenshot({ path: `${IMG}/coolbreeze-3-service-requests-dashboard.png` });
  await ctx.close();
} else {
  fs.mkdirSync("/tmp/cb-video", { recursive: true });
  const ctx = await newCtx({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: "/tmp/cb-video", size: { width: 1280, height: 720 } } });
  const p = await ctx.newPage();
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 }); await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await p.reload(); await sleep(3000);
  await p.mouse.wheel(0, 480); await sleep(1600); await p.mouse.wheel(0, -480); await sleep(900);
  await p.hover("#vwFab"); await sleep(400); await p.click("#vwFab"); await sleep(1800);
  await voice(p, "What's your diagnostic fee?", 175);
  await voice(p, "My furnace stopped working and it's freezing outside", 175);
  await voice(p, "Yes, that's fine", 175);
  await voice(p, "Alex Rivera", 175);
  await voice(p, "+1 613 555 0177", 175);
  await typed(p, "skip", 15);
  await typed(p, "58 Cedar Avenue, Pinecrest, K2P 1A4", 8);
  await voice(p, "Gas furnace, about 12 years old", 175);
  await voice(p, "As soon as possible tonight", 175);
  await sleep(2200);
  await p.goto(BASE + "/dashboard", { waitUntil: "domcontentloaded", timeout: 60000 }); await sleep(3200);
  await p.click("tr.lead >> nth=0").catch(() => {}); await sleep(5500);
  const v = p.video(); await ctx.close(); fs.copyFileSync(await v.path(), "/tmp/cb-video/raw.webm");
}
await b.close();
