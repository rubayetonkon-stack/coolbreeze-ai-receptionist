// Fictional sample business used by the demo. All data is made up.
export const BUSINESS = {
  name: "CoolBreeze Heating & Air",
  city: "Brookhaven Heights",
  phone: "(555) 010-0142",
  area: "Brookhaven Heights and a 30-mile (50 km) radius, including Pinecrest, Lakeview and Oak Hollow",
  hours: "Monday to Friday 7:00 AM to 7:00 PM, Saturday 8:00 AM to 4:00 PM, closed Sunday. Emergency service is available 24/7.",
  services: [
    { key: "AC repair", price: "diagnostic $89, repairs from $149 plus parts" },
    { key: "Heating / furnace repair", price: "diagnostic $89, repairs from $159 plus parts" },
    { key: "Maintenance tune-up", price: "$129 for one system, $219 for AC and furnace together" },
    { key: "New system installation", price: "free in-home estimate; typical full systems from $5,500" },
    { key: "Duct cleaning", price: "from $349 for a whole home" },
    { key: "Emergency service (24/7)", price: "after-hours dispatch fee $149, plus the repair" },
  ],
  facts: [
    "The $89 diagnostic fee is waived if you go ahead with the repair.",
    "Payment: all major cards, cash, check and e-transfer. Financing: 0% for 12 months on installs (subject to credit approval).",
    "Warranty: 1 year on labor, plus manufacturer parts warranty.",
    "Technicians are licensed, insured, background-checked and NATE-certified. We service all major brands.",
    "Emergency means: no heat in freezing weather, no cooling in extreme heat (about 95°F / 35°C and above), water leaking from the system, burning smell or smoke.",
    "Gas smell: leave the building immediately and call your gas company or local emergency number (911 / 112) from outside. Do not use switches or phones indoors.",
    "Typical response: same-day for emergencies, next business day for most repairs.",
  ],
};

export function businessBlock() {
  const b = BUSINESS;
  return [
    `Business: ${b.name}, an HVAC company in ${b.city} (fictional). Phone ${b.phone}.`,
    `Service area: ${b.area}.`,
    `Hours: ${b.hours}`,
    "Services and sample prices (USD):",
    ...b.services.map((s) => `- ${s.key}: ${s.price}`),
    "Other facts:",
    ...b.facts.map((f) => `- ${f}`),
  ].join("\n");
}
