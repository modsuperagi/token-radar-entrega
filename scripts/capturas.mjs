// Local headless captures. Uses system Chrome + puppeteer-core in /tmp/frente-b-tools.
// Not part of the graded entry. Does not talk to make.fun.
import puppeteer from "puppeteer-core";
import { mkdirSync, writeFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const dash = resolve("/workspace/captacao/frente-b/out/dashboard/index.html");
const outDir = resolve("/workspace/captacao/frente-b/screenshots");
mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--window-size=1440,900"],
});

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(dash).href, { waitUntil: "domcontentloaded", timeout: 30000 });
await page.waitForFunction(() => document.querySelectorAll("#rows tr").length > 0, { timeout: 15000 });
await new Promise((r) => setTimeout(r, 400));

async function shot(name, qualityStart = 82) {
  const path = resolve(outDir, name);
  let q = qualityStart;
  let info;
  for (let i = 0; i < 8; i++) {
    await page.screenshot({ path, type: "jpeg", quality: q, captureBeyondViewport: false });
    const bytes = statSync(path).size;
    const dim = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    info = { path, bytes, quality: q, viewport: dim };
    if (bytes > 512 * 1024) { q = Math.max(40, q - 12); continue; }
    if (bytes > 360 * 1024) { q = Math.max(40, q - 6); continue; }
    if (bytes < 280 * 1024 && q < 92) { q = Math.min(92, q + 5); continue; }
    break;
  }
  console.log(JSON.stringify(info));
  return info;
}

await shot("1-board.jpg", 84);

// Detail: pick a mid-board protocol so the pane is clearly specific
const clicked = await page.evaluate(() => {
  const rows = [...document.querySelectorAll("#rows tr")];
  const target = rows[Math.min(6, rows.length - 1)] || rows[0];
  if (target) target.click();
  return target ? target.innerText.slice(0, 80) : null;
});
await new Promise((r) => setTimeout(r, 300));
console.log("detail row", clicked);
await shot("2-detail.jpg", 84);

// Filtered view: watchlist only
await page.evaluate(() => {
  const box = document.getElementById("watch");
  box.checked = true;
  box.dispatchEvent(new Event("change", { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));
const filtered = await page.evaluate(() => document.getElementById("count").textContent);
console.log("filtered", filtered);
await shot("3-filtered.jpg", 84);

await browser.close();
