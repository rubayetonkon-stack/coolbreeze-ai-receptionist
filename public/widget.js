(() => {
  const $ = (id) => document.getElementById(id);
  const GREET = "Hi, I'm Riley, the virtual receptionist at CoolBreeze Heating and Air. Ask me about services, prices or hours, or tell me what's going on and I'll set up a visit. Tap the mic and talk, or type below.";
  const SUGG = ["What's your diagnostic fee?", "My AC isn't cooling", "Do you offer emergency service?"];
  const CAP = [["name", "Name"], ["phone", "Phone"], ["email", "Email"], ["address", "Address"], ["postalCode", "ZIP / postal"], ["service", "Service"], ["problem", "Issue"], ["system", "System"], ["urgency", "Urgency"], ["window", "Window"]];
  const state = { sid: sessionStorage.getItem("cb_sid") || "", muted: false, listening: false, busy: false, voiceMode: false, started: false };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis; let rec = null, interimEl = null, voices = [];
  if (synth) { const lv = () => (voices = synth.getVoices()); lv(); synth.onvoiceschanged = lv; }
  const body = $("vwBody");
  const status = (t, wave) => { $("vwStatus").innerHTML = (wave ? '<span class="wave"><i></i><i></i><i></i><i></i></span>' : "") + (t || ""); };
  const IDLE = "Tap the mic and talk";
  function bubble(role, text, via) {
    const d = document.createElement("div"); d.className = "msg " + role; d.textContent = text;
    if (via) { const s = document.createElement("span"); s.className = "via"; s.textContent = via; d.appendChild(s); }
    body.appendChild(d); body.scrollTop = body.scrollHeight; return d;
  }
  function suggest() { const box = $("vwSuggest"); box.innerHTML = ""; SUGG.forEach((q) => { const b = document.createElement("button"); b.textContent = q; b.onclick = () => send(q, "typed"); box.appendChild(b); }); }
  function open() { $("vwPanel").classList.add("open"); $("vwLaunch").style.display = "none"; if (!state.started) { state.started = true; bubble("agent", GREET); suggest(); } status(IDLE); }
  function close() { $("vwPanel").classList.remove("open"); $("vwLaunch").style.display = "flex"; stopAll(); }
  function stopAll() { state.voiceMode = false; if (rec) try { rec.abort(); } catch {} if (synth) synth.cancel(); setListening(false); }
  function setListening(on) { state.listening = on; $("vwMic").classList.toggle("listening", on); }
  function pickVoice() {
    const en = voices.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith("en-us")); const any = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
    return en.find((v) => /google|natural|online|samantha|aria|jenny/i.test(v.name)) || en[0] || any[0] || null;
  }
  function speak(text, done) {
    if (state.muted || !synth) return done && done();
    synth.cancel(); const v = pickVoice(); const parts = text.match(/[^.!?]+[.!?]*/g) || [text]; let i = 0; status("Speaking… (tap mic to interrupt)", true);
    const next = () => {
      if (i >= parts.length) { status(IDLE); return done && done(); }
      const u = new SpeechSynthesisUtterance(parts[i++].trim()); if (v) u.voice = v; u.lang = v ? v.lang : "en-US"; u.rate = 1.03;
      u.onend = next; u.onerror = () => { status(IDLE); done && done(); }; synth.speak(u);
    }; next();
  }
  function renderCaptured(c) {
    const row = $("vwCapRow"); row.innerHTML = ""; let n = 0;
    CAP.forEach(([k, label]) => { if (!c || !c[k]) return; n++; const s = document.createElement("span"); s.className = "chip" + (k === "urgency" ? " urg-" + c[k].toLowerCase() : ""); const v = String(c[k]); s.textContent = label + ": " + (v.length > 34 ? v.slice(0, 33) + "…" : v); row.appendChild(s); });
    $("vwCap").classList.toggle("show", n > 0);
  }
  async function send(text, via) {
    text = String(text || "").trim(); if (!text || state.busy) return;
    $("vwSuggest").innerHTML = ""; bubble("visitor", text, via === "voice" ? "🎙️ voice" : "⌨️ typed");
    state.busy = true; status("Thinking…", true);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, sessionId: state.sid, consent: $("vwConsent").checked || undefined }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || "Error");
      state.sid = j.sessionId; sessionStorage.setItem("cb_sid", j.sessionId);
      if (j.consent && !$("vwConsent").checked) $("vwConsent").checked = true;
      bubble("agent", j.reply, j.source === "ai" ? "AI" : ""); renderCaptured(j.captured); if (j.safety) $("vwAlert").classList.add("show");
      state.busy = false; speak(j.reply, () => { if (state.voiceMode) listen(); });
    } catch (e) { state.busy = false; bubble("agent", "Sorry, there was a connection problem. Please try again."); status(""); }
  }
  function listen() {
    if (!SR) { const m = "Voice input isn't supported in this browser. Please type, or use Chrome or Edge."; status(m); bubble("agent", m); state.voiceMode = false; return; }
    if (synth) synth.cancel();
    rec = new SR(); rec.lang = "en-US"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1; let finalText = "";
    rec.onstart = () => { setListening(true); status("Listening… speak now", true); };
    rec.onresult = (e) => { let interim = ""; for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript; }
      if (!interimEl) interimEl = bubble("interim", ""); interimEl.textContent = (finalText + " " + interim).trim() || "…"; body.scrollTop = body.scrollHeight; };
    rec.onerror = (e) => { if (e.error === "not-allowed") { state.voiceMode = false; status("Microphone permission was blocked. Allow it in the browser, or type."); } };
    rec.onend = () => { setListening(false); if (interimEl) { interimEl.remove(); interimEl = null; } if (finalText.trim()) send(finalText, "voice"); else { state.voiceMode = false; status(IDLE); } };
    try { rec.start(); } catch {}
  }
  $("vwMic").onclick = () => { if (state.listening) { stopAll(); status(IDLE); return; } if (synth && synth.speaking) synth.cancel(); state.voiceMode = true; listen(); };
  $("vwFab").onclick = open; $("vwClose").onclick = close;
  document.querySelectorAll("[data-open-widget]").forEach((el) => el.addEventListener("click", (e) => { e.preventDefault(); open(); }));
  $("vwMute").onclick = () => { state.muted = !state.muted; $("vwMute").textContent = state.muted ? "🔇" : "🔊"; if (state.muted && synth) synth.cancel(); };
  $("vwSend").onclick = () => { const v = $("vwInput").value; $("vwInput").value = ""; send(v, "typed"); };
  $("vwInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("vwSend").click(); });
  $("vwConsent").addEventListener("change", () => { if (!$("vwConsent").checked && state.sid) { fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "I withdraw my consent.", sessionId: state.sid, withdraw: true }) }).then((r) => r.json()).then((j) => { bubble("agent", "Understood. I've removed the details collected in this chat. You can call us instead, or tick the box again whenever you're ready."); renderCaptured({}); }).catch(() => {}); } });
  window.__vw = { open, send };
})();
