import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";

const directory = new URL("../research-materials/rainwater/", import.meta.url);
const source = (
  await readFile(new URL("reading.txt", directory), "utf8")
).trim();
const questions = [
  {
    prompt:
      "Why can building more roads and roofs increase the risk of street flooding?",
    options: [
      "It causes household wastewater to evaporate more slowly.",
      "It prevents some rainfall from entering soil, increasing surface runoff.",
      "It makes all rainfall travel through planted areas first.",
      "It increases how much water underground pipes can hold.",
    ],
    answer: 1,
    explanation:
      "Hard surfaces prevent infiltration, leaving more water to run over the surface and potentially arrive quickly at the same place.",
    sourceQuote:
      "Soil and vegetation can absorb some rainfall, but roofs, roads and pavements often prevent water from soaking into the ground.",
  },
  {
    prompt:
      "Two drainage designs send the same amount of water into a combined sewer. Why could the design that releases it more slowly help?",
    options: [
      "It separates household wastewater from rainwater inside the sewer.",
      "It removes the need to maintain the underground pipes.",
      "It increases the total rainfall that the city receives.",
      "It spreads the incoming flow over time, reducing the peak load.",
    ],
    answer: 3,
    explanation:
      "The timing of arrival matters as well as the total volume. A slower release can lower the peak load on a combined sewer.",
    sourceQuote:
      "Slowing its arrival also matters: spreading the flow over time can lower the peak load, even when some water eventually reaches a pipe.",
  },
  {
    prompt:
      "What is the main difference between permeable pavement and a rainwater tank in the passage?",
    options: [
      "Pavement manages water beneath a usable surface; a tank stores roof water for later use.",
      "Pavement stores roof water for later use; a tank filters water beneath a road.",
      "Pavement carries household wastewater; a tank carries stormwater to a river.",
      "Pavement depends on planted soil; a tank depends on pores in the road surface.",
    ],
    answer: 0,
    explanation:
      "The passage distinguishes the functions: water passes through pavement into a layer beneath, while a tank captures water to use later.",
    sourceQuote:
      "These methods have different functions: pavement manages water beneath a walking or driving surface, while a tank stores it for later use.",
  },
  {
    prompt:
      "A rain garden's inlet becomes blocked by litter. Which action most directly addresses the problem described?",
    options: [
      "Add more hard surfaces to direct additional runoff toward the garden.",
      "Leave the garden permanently full so the soil stays covered.",
      "Inspect and clear the inlet so runoff can enter the garden again.",
      "Remove the overflow route so all stormwater stays on the street.",
    ],
    answer: 2,
    explanation:
      "The passage identifies blocked inlets as a maintenance problem and explains that inspections and clearing blockages help restore performance.",
    sourceQuote:
      "Regular inspections help workers find these problems, clear blockages and replace damaged parts.",
  },
  {
    prompt:
      "Why might a city connect a rain garden to conventional drainage instead of relying on the garden alone?",
    options: [
      "The pipes can make the garden's storage capacity unlimited.",
      "The garden intercepts runoff, while pipes carry water beyond its capacity.",
      "The garden converts household wastewater into stored roof water.",
      "The pipes keep the garden permanently full between rainstorms.",
    ],
    answer: 1,
    explanation:
      "A planted system has limited capacity. Conventional drainage provides a route for excess water during larger storms.",
    sourceQuote:
      "A rain garden can intercept runoff before it enters a sewer, while pipes carry water that exceeds the garden's capacity.",
  },
];
const title = "Rainwater v1 — five-question comprehension quiz";
await writeFile(
  new URL("quiz-library.json", directory),
  `${JSON.stringify({ title, source, content: { questions } }, null, 2)}\n`,
);
const letters = "ABCD";
await writeFile(
  new URL("quiz.md", directory),
  `# Rainwater comprehension quiz\n\nChoose one answer for each question. Answer using the reading passage.\n\n${questions.map((question, index) => `${index + 1}. ${question.prompt}\n\n${question.options.map((option, item) => `   - **${letters[item]}.** ${option}`).join("\n")}\n`).join("\n")}`,
);
await writeFile(
  new URL("answer-key.md", directory),
  `# Researcher answer key — Rainwater v1\n\nKeep this file and quiz-library.json separate from participant materials.\n\nOne point per correct answer; total 0–5. No penalty for an incorrect answer.\n\n${questions.map((question, index) => `## Question ${index + 1}: ${letters[question.answer]} (index ${question.answer})\n\n${question.explanation}\n\nEvidence: “${question.sourceQuote}”\n`).join("\n")}\nThe questions sample cause and effect, application, comparison and integration across paragraphs. This is an original, unvalidated comprehension measure. Pilot for clarity and ceiling/floor effects before freezing the study materials.\n`,
);
const escapeHtml = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const [heading, ...paragraphs] = source.split(/\n\s*\n/);
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(heading)}</title><style>@page{size:A4;margin:19mm 20mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.4;color:#111;margin:0}h1{font-size:20pt;line-height:1.2;margin:0 0 16pt}p{margin:0 0 10pt;orphans:3;widows:3}p:last-child{margin-bottom:0}</style></head><body><main><h1>${escapeHtml(heading)}</h1>${paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("")}</main></body></html>`;
await writeFile(new URL("reading.html", directory), html);
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.pdf({
    path: fileURLToPath(new URL("reading.pdf", directory)),
    format: "A4",
    preferCSSPageSize: true,
    printBackground: true,
    tagged: true,
    outline: true,
  });
} finally {
  await browser.close();
}
console.log(
  `Created rainwater materials (${source.split(/\s+/).length - heading.split(/\s+/).length} passage words).`,
);
