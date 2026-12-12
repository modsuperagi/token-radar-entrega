// Why this file exists: the bounty wants three screenshots of the real
// dashboard, each under 512 KiB and within the size caps. This helper drives a
// local headless Chrome, captures the board, a protocol detail, and the
// watchlist-filtered view, and tunes JPEG quality on each pass so the file
// lands in a comfortable band rather than merely under the ceiling. It is a
// development tool only: it is not part of the graded entry, and it never
// contacts make.fun.
//
// Requires system Chrome plus puppeteer-core, which live outside this repo.
// Paths default to this checkout and can be overridden with two env vars:
//   RADAR_DASHBOARD   absolute path to the built index.html
//   RADAR_SCREENSHOTS absolute output directory for the JPEGs

import puppeteer from "puppeteer-core";
import { mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = resolve(HERE, "..");

const dashboard =
  process.env.RADAR_DASHBOARD || join(PROJECT, "out/dashboard/index.html");
const shotsDir = process.env.RADAR_SCREENSHOTS || join(PROJECT, "screenshots");
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome-stable";

// A ceiling set by the gate, and a target band we would rather sit inside.
const MAX_BYTES = 512 * 1024;
const PREFERRED_MAX = 360 * 1024;
const PREFERRED_MIN = 280 * 1024;

mkdirSync(shotsDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--window-size=1440,900"],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

  await page.goto(pathToFileURL(dashboard).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await page.waitForFunction(() => document.querySelectorAll("#rows tr").length > 0, {
    timeout: 15_000,
  });
  // Let fonts and the first detail render settle before the first frame.
  await new Promise((r) => setTimeout(r, 400));

  /** Screenshot the viewport, nudging JPEG quality into the preferred band. */
  async function capture(name: string, startQuality = 84) {
    const path = resolve(shotsDir, name);
    let quality = startQuality;
    let info: { path: string; bytes: number; quality: number } | null = null;

    for (let attempt = 0; attempt < 8; attempt++) {
      await page.screenshot({ path, type: "jpeg", quality, captureBeyondViewport: false });
      const bytes = statSync(path).size;
      info = { path, bytes, quality };

      if (bytes > MAX_BYTES) { quality = Math.max(40, quality - 12); continue; }
      if (bytes > PREFERRED_MAX) { quality = Math.max(40, quality - 6); continue; }
      if (bytes < PREFERRED_MIN && quality < 92) { quality = Math.min(92, quality + 5); continue; }
      break;
    }

    console.log(JSON.stringify(info));
    return info!;
  }

  // 1. The unfiltered board.
  await capture("1-board.jpg");

  // 2. A mid-board detail panel, so the shot is clearly about one protocol.
  const clicked = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#rows tr")];
    const target = rows[Math.min(6, rows.length - 1)] || rows[0];
    if (target) (target as HTMLElement).click();
    return target ? (target as HTMLElement).innerText.slice(0, 80) : null;
  });
  await new Promise((r) => setTimeout(r, 300));
  console.log("detail row", clicked);
  await capture("2-detail.jpg");

  // 3. The watchlist-only view.
  await page.evaluate(() => {
    const box = document.getElementById("watch") as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 300));
  const filtered = await page.evaluate(() => document.getElementById("count")!.textContent);
  console.log("filtered", filtered);
  await capture("3-filtered.jpg");
} finally {
  await browser.close();
}
