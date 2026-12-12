// Why this file exists: the bounty's scorer is sealed, so this script is our
// own replay of the seven published gate checks. If an output directory passes
// here, it satisfies every rule the rules text states — and nothing more is
// claimed. It never touches the network.
//
// The seven checks, in order:
//   1. dashboard_files  the page is offline, small, and plainly named;
//   2. board_file       the board has 100-4000 real snapshot rows, well shaped;
//   3. sorted_by_value  ranks are exactly 1..N and value never rises;
//   4. coverage         every watchlist slug appears on the board;
//   5. farm_steps       every row carries 3-12 steps of 20-600 characters;
//   6. screenshots      3-4 PNG/JPEG files inside the size and dimension caps;
//   7. dossier_matches  out/dossier.json equals what the vendor library writes.
//
// Checks 1-6 are self-contained. Check 7 needs the vendor module, so it is
// resolved after the synchronous pass (top-level await at the bottom).

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

type Row = {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: unknown;
};

type Result = { id: string; pass: boolean; detail: string };

// Caps from the published rules. They only ever reject; they never reshape.
const LIMITS = {
  dashboardFiles: 400,
  dashboardBytes: 4 * 1024 * 1024,
  boardBytes: 8 * 1024 * 1024,
  boardRows: { min: 100, max: 4000 },
  screenshotCount: { min: 3, max: 4 },
  screenshotBytes: 512 * 1024,
  screenshotLongest: 1440,
  screenshotShortest: 800,
  stepCount: { min: 3, max: 12 },
  stepChars: { min: 20, max: 600 },
  implied: { max: 100_000_000_000_000 },
};

/** A filename a dossier accepts: letter/digit/_ first, then letters, digits and . _ -, up to 128. */
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
/** An HTML attribute that would pull something off the network. */
const NET_HTML_ATTR =
  /(?:src|href|srcset|poster|action|data|cite|formaction|ping|background|codebase|manifest|profile|icon|archive)\s*=\s*(['"])\s*https?:\/\//i;
/** Any URL in CSS. */
const NET_ANY_URL = /https?:\/\//i;
/** A module import/require whose specifier is a URL. */
const NET_IMPORT =
  /(?:\bimport\b|\bexport\b[\s\S]*?\bfrom\b|\brequire\s*\(|\bimport\s*\()\s*(?:[^'";]*?)(['"`])https?:\/\//i;

const pass = (id: string, detail: string): Result => ({ id, pass: true, detail });
const fail = (id: string, detail: string): Result => ({ id, pass: false, detail });

/** Every file under `dir`, relative to it, in a stable path order. Dot dirs are refused. */
function listFiles(dir: string, prefix = "", acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const rel = prefix ? prefix + "/" + entry.name : entry.name;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".")) throw new Error("dot directory: " + rel);
      listFiles(full, rel, acc);
    } else if (entry.isFile()) {
      acc.push(rel);
    }
  }
  return acc;
}

/** Width and height of a PNG header, or null if this is not one. */
function pngSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length < 24) return null;
  if (buf.subarray(0, 8).toString("binary") !== "\x89PNG\r\n\x1a\n") return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** Width and height from a JPEG frame header, or null if this is not one. */
function jpegSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    // Standalone markers carry no length; skip them.
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    // SOF0..SOF15 minus the non-frame markers (DHT, JPG, DAC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

/** Check 1: the dashboard is an offline, plainly named, small static bundle. */
function checkDashboard(dash: string): Result {
  const files = listFiles(dash);
  let bytes = 0;
  const namesOk = files.every((f) => {
    bytes += statSync(join(dash, f)).size;
    return f.split("/").every((part) => PLAIN_NAME.test(part));
  });

  const hasHtml = files.some((f) => f === "index.html" || f.endsWith("/index.html"));
  const hasCss = files.some((f) => f.endsWith(".css"));
  const hasJs = files.some((f) => f.endsWith(".js"));

  let netHit = "";
  for (const f of files) {
    const ext = extname(f).toLowerCase();
    if (![".html", ".css", ".js", ".mjs"].includes(ext)) continue;
    const text = readFileSync(join(dash, f), "utf8");
    if (ext === ".html" && NET_HTML_ATTR.test(text)) { netHit = f + " html attribute"; break; }
    if (ext === ".css" && NET_ANY_URL.test(text)) { netHit = f + " css"; break; }
    if ((ext === ".js" || ext === ".mjs") && NET_IMPORT.test(text)) { netHit = f + " js import"; break; }
  }

  const ok =
    hasHtml &&
    hasCss &&
    hasJs &&
    files.length <= LIMITS.dashboardFiles &&
    bytes <= LIMITS.dashboardBytes &&
    namesOk &&
    !netHit;

  return ok
    ? pass("dashboard_files", `${files.length} files, ${bytes} bytes, no network refs`)
    : fail(
        "dashboard_files",
        `html=${hasHtml} css=${hasCss} js=${hasJs} n=${files.length} bytes=${bytes} namesOk=${namesOk} net=${netHit || "none"}`,
      );
}

/** Shared row-shape facts used by checks 2 and 3. */
function loadBoard(outDir: string) {
  const boardRaw = JSON.parse(readFileSync(join(outDir, "board.json"), "utf8"));
  const rows: Row[] = Array.isArray(boardRaw) ? boardRaw : boardRaw.rows;
  const bytes = statSync(join(outDir, "board.json")).size;
  return { rows, bytes };
}

/** Check 2: rows are real, unique, well-shaped snapshot protocols. */
function checkBoard(rows: Row[], boardBytes: number, snapshotSlugs: Set<string>): Result {
  const invented: string[] = [];
  let shapeOk =
    Array.isArray(rows) &&
    rows.length >= LIMITS.boardRows.min &&
    rows.length <= LIMITS.boardRows.max &&
    boardBytes <= LIMITS.boardBytes;

  for (const r of rows || []) {
    if (!r || typeof r.slug !== "string" || /\s/.test(r.slug) || r.slug.length < 1 || r.slug.length > 128) {
      shapeOk = false;
    } else if (!snapshotSlugs.has(r.slug)) {
      invented.push(r.slug);
    }
    if (typeof r.name !== "string" || r.name.length < 1) shapeOk = false;
    if (!Number.isInteger(r.rank) || r.rank <= 0) shapeOk = false;
    if (
      !Number.isInteger(r.implied_value_usd) ||
      r.implied_value_usd <= 0 ||
      r.implied_value_usd > LIMITS.implied.max
    ) {
      shapeOk = false;
    }
    if (!Array.isArray(r.farm_steps)) shapeOk = false;
  }

  const unique = new Set(rows.map((r) => r.slug)).size === rows.length;
  const flat = rows.length >= 2 && rows.every((r) => r.implied_value_usd === rows[0].implied_value_usd);

  return shapeOk && invented.length === 0 && unique && !flat
    ? pass("board_file", `${rows.length} rows, ${boardBytes} bytes`)
    : fail("board_file", `shape=${shapeOk} invented=${invented.slice(0, 5)} unique=${unique} flat=${flat}`);
}

/** Check 3: ranks are exactly 1..N and value never rises as rank ascends. */
function checkSorted(rows: Row[]): Result {
  const ranks = rows.map((r) => r.rank).sort((a, b) => a - b);
  const ranksExact = ranks.length > 0 && ranks.every((v, i) => v === i + 1);
  const ordered = [...rows].sort((a, b) => a.rank - b.rank);
  const notRising = ordered.every((r, i) => i === 0 || r.implied_value_usd <= ordered[i - 1].implied_value_usd);
  const flat = rows.length >= 2 && rows.every((r) => r.implied_value_usd === rows[0].implied_value_usd);

  return ranksExact && notRising && !flat
    ? pass("sorted_by_value", `ranks 1..${rows.length}, values non-increasing`)
    : fail("sorted_by_value", `ranksExact=${ranksExact} notRising=${notRising} flat=${flat}`);
}

/** Check 4: the watchlist is fully present. */
function checkCoverage(rows: Row[], watchlist: string[]): Result {
  const boardSlugs = new Set(rows.map((r) => r.slug));
  const missing = watchlist.filter((s) => !boardSlugs.has(s));
  return missing.length === 0
    ? pass("coverage", `watchlist ${watchlist.length}/${watchlist.length}`)
    : fail("coverage", `missing ${missing.join(", ")}`);
}

/** Check 5: every row's farm plan is 3-12 readable steps. */
function checkFarmSteps(rows: Row[]): Result {
  for (const r of rows) {
    const steps = r.farm_steps;
    if (!Array.isArray(steps) || steps.length < LIMITS.stepCount.min || steps.length > LIMITS.stepCount.max) {
      return fail("farm_steps", `${r.slug} steps ${Array.isArray(steps) ? steps.length : typeof steps}`);
    }
    for (const s of steps) {
      const n = typeof s === "string" ? s.trim().length : NaN;
      if (typeof s !== "string" || n < LIMITS.stepChars.min || n > LIMITS.stepChars.max) {
        return fail("farm_steps", `${r.slug} step length ${typeof s === "string" ? n : typeof s}`);
      }
    }
  }
  return pass("farm_steps", "every row has 3-12 steps of 20-600 chars");
}

/** Check 6: 3-4 screenshots, each a PNG/JPEG within the byte and dimension caps. */
function checkScreenshots(shotDir: string): Result {
  const names = existsSync(shotDir)
    ? readdirSync(shotDir, { withFileTypes: true })
        .filter((e) => e.isFile() && !e.name.startsWith("."))
        .map((e) => e.name)
    : [];

  const issues: string[] = [];
  if (names.length < LIMITS.screenshotCount.min || names.length > LIMITS.screenshotCount.max) {
    issues.push(`count ${names.length}`);
  }
  for (const name of names) {
    if (!PLAIN_NAME.test(name)) issues.push(name + " name");
    const buf = readFileSync(join(shotDir, name));
    if (buf.length > LIMITS.screenshotBytes) issues.push(`${name} ${buf.length} bytes`);
    const dim = pngSize(buf) || jpegSize(buf);
    if (!dim) {
      issues.push(name + " not png/jpeg");
    } else {
      const longest = Math.max(dim.w, dim.h);
      const shortest = Math.min(dim.w, dim.h);
      if (longest > LIMITS.screenshotLongest) issues.push(`${name} long ${longest}`);
      if (shortest < LIMITS.screenshotShortest) issues.push(`${name} short ${shortest}`);
    }
  }

  return issues.length === 0
    ? pass("screenshots", names.map((n) => `${n} ${statSync(join(shotDir, n)).size}`).join(", "))
    : fail("screenshots", issues.join("; "));
}

/**
 * Run checks 1-6 and leave check 7 pending. The caller resolves the dossier
 * once the vendor module is imported (it needs top-level await).
 */
export function validar(outDir: string, snapshotPath: string): Result[] {
  const dash = join(outDir, "dashboard");
  const results = [checkDashboard(dash)];

  const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
  const snapshotSlugs = new Set((snapshot.protocols as { slug: string }[]).map((p) => p.slug));
  const watchlist: string[] = snapshot.watchlist;

  const { rows, bytes } = loadBoard(outDir);
  results.push(checkBoard(rows, bytes, snapshotSlugs));
  results.push(checkSorted(rows));
  results.push(checkCoverage(rows, watchlist));
  results.push(checkFarmSteps(rows));
  results.push(checkScreenshots(join(outDir, "screenshots")));

  // Check 7 is completed after the vendor module loads; stash the bytes to compare.
  const dossierPath = join(outDir, "dossier.json");
  if (!existsSync(dossierPath)) {
    results.push(fail("dossier_matches", "dossier.json missing"));
  } else {
    results.push({ id: "dossier_matches", pass: false, detail: "pending vendor compare" });
    (globalThis as { __pendingDossier?: { actual: Buffer } }).__pendingDossier = {
      actual: readFileSync(dossierPath),
    };
  }
  return results;
}

/** Compare the written dossier with a fresh build from the vendor library. */
async function resolveDossier(results: Result[], outDir: string, vendorPath: string): Promise<void> {
  const pending = (globalThis as { __pendingDossier?: { actual: Buffer } }).__pendingDossier;
  if (!pending) return;

  const vendor = await import(pathToFileURL(vendorPath).href);
  const expected: Uint8Array = vendor.buildDossier(outDir, { text_max_bytes: 65536 });
  const same = pending.actual.length === expected.length && Buffer.from(expected).equals(pending.actual);
  const actualHash = createHash("sha256").update(pending.actual).digest("hex");
  const expectedHash = createHash("sha256").update(expected).digest("hex");

  const i = results.findIndex((r) => r.id === "dossier_matches");
  results[i] = same
    ? pass("dossier_matches", `byte-for-byte match, ${pending.actual.length} bytes, sha256 ${actualHash}`)
    : fail(
        "dossier_matches",
        `mismatch actual ${actualHash} expected ${expectedHash} sizes ${pending.actual.length}/${expected.length}`,
      );
}

// ---------------------------------------------------------------- CLI
const outDir = process.argv[2] || "out";
const snapshotPath = process.argv[3] || "input/snapshot.json";
const vendorPath = process.argv[4] || "vendor/makefun-board.ts";

const results = validar(outDir, snapshotPath);
await resolveDossier(results, outDir, vendorPath);

for (const r of results) {
  console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.id}  ${r.detail}`);
}
const passed = results.filter((r) => r.pass).length;
console.log(`GATE ${passed}/${results.length}`);
process.exit(passed === 7 ? 0 : 1);
