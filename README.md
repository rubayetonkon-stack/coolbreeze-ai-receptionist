# CoolBreeze AI Receptionist (demo)

An English voice + chat receptionist widget for a fictional HVAC company website (CoolBreeze Heating & Air). Visitors tap the mic and talk (or type). The receptionist, Riley, answers FAQs (services, prices, hours, service area, payment, warranty, °F / °C), asks for consent, then collects one item at a time: name, phone (any country format), optional email, service address + ZIP / postal code (US, Canada, EU), service needed, problem, system type/age, urgency and preferred window. Emergencies are flagged (gas smell: leave and call the gas company or 911 / 112). Requests appear on the **Service Requests** dashboard (`/dashboard`) with urgency badge, summary and transcript.

All data is fictional. Details are stored only after the visitor consents (checkbox or a spoken yes); unticking the box erases that chat's request.

- Speech-to-text: browser Web Speech API (en-US). Typed input works everywhere.
- Brain: OpenAI-compatible chat API (Gemini via a proxy) when `OPENAI_API_KEY` (or `GEMINI_API_KEY`) is set; otherwise a built-in rules engine, so the demo always works.
- Text-to-speech: browser `speechSynthesis`.
- Store: in-memory (resets on restart).

```
npm start   # http://localhost:3000
```
Env (all optional): `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`, `LLM_PROXY_SECRET`.
