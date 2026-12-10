// Local recreation of the seven official gate checks, from the bounty rules.
// This is not the sealed scorer. It does not talk to the network.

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

function fail(id: string, detail: string): Result {
  return { id, pass: false, detail };
}
function ok(id: string, detail: string): Result {
  return { id, pass: true, detail };
}

function walk(dir: string, acc: string[] = [], rel = ""): string[] {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const r = rel ? rel + "/" + e.name : e.name;
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith(".")) throw new Error("dot directory: " + r);
      walk(p, acc, r);
    } else if (e.isFile()) acc.push(r);
  }
  return acc;
}

function pngSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length < 24) return null;
  if (buf.subarray(0, 8).toString("binary") !== "\x89PNG\r\n\x1a\n") return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

function jpegSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xd8 || m === 0xd9 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const HTTP_ATTR = /(?:src|href|srcset|poster|action|data|cite|formaction|ping|background|codebase|manifest|profile|icon|archive)\s*=\s*(['"])\s*https?:\/\//i;
const HTTP_CSS = /https?:\/\//i;
const HTTP_IMPORT = /(?:\bimport\b|\bexport\b[\s\S]*?\bfrom\b|\brequire\s*\(|\bimport\s*\()\s*(?:[^'";]*?)(['"`])https?:\/\//i;

export function validar(outDir: string, snapshotPath: string): Result[] {
  const results: Result[] = [];
  const dash = join(outDir, "dashboard");
  const files = walk(dash);
  let bytes = 0;
  const namesOk = files.every((f) => {
    const p = join(dash, f);
    bytes += statSync(p).size;
    return f.split("/").every((part) => NAME.test(part));
  });
  const hasHtml = files.some((f) => f === "index.html" || f.endsWith("/index.html"));
  const hasCss = files.some((f) => f.endsWith(".css"));
  const hasJs = files.some((f) => f.endsWith(".js"));
  let netHit = "";
  for (const f of files) {
    const ext = extname(f).toLowerCase();
    if (![".html", ".css", ".js", ".mjs"].includes(ext)) continue;
    const text = readFileSync(join(dash, f), "utf8");
    if (ext === ".html" && HTTP_ATTR.test(text)) { netHit = f + " html attribute"; break; }
    if (ext === ".css" && HTTP_CSS.test(text)) { netHit = f + " css"; break; }
    if ((ext === ".js" || ext === ".mjs") && HTTP_IMPORT.test(text)) { netHit = f + " js import"; break; }
    if (ext === ".css" && HTTP_CSS.test(text)) { netHit = f; break; }
  }
  const dashOk =
    hasHtml && hasCss && hasJs && files.length <= 400 && bytes <= 4 * 1024 * 1024 && namesOk && !netHit;
  results.push(
    dashOk
      ? ok("dashboard_files", `${files.length} files, ${bytes} bytes, no network refs`)
      : fail(
          "dashboard_files",
          `html=${hasHtml} css=${hasCss} js=${hasJs} n=${files.length} bytes=${bytes} namesOk=${namesOk} net=${netHit || "none"}`,
        ),
  );

  const snap = JSON.parse(readFileSync(snapshotPath, "utf8"));
  const slugs = new Set((snap.protocols as { slug: string }[]).map((p) => p.slug));
  const watch: string[] = snap.watchlist;
  const boardRaw = JSON.parse(readFileSync(join(outDir, "board.json"), "utf8"));
  const rows: Row[] = Array.isArray(boardRaw) ? boardRaw : boardRaw.rows;
  const boardBytes = statSync(join(outDir, "board.json")).size;
  const invented: string[] = [];
  let shapeOk = Array.isArray(rows) && rows.length >= 100 && rows.length <= 4000 && boardBytes <= 8 * 1024 * 1024;
  for (const r of rows || []) {
    if (!r || typeof r.slug !== "string" || /\s/.test(r.slug) || r.slug.length < 1 || r.slug.length > 128) shapeOk = false;
    else if (!slugs.has(r.slug)) invented.push(r.slug);
    if (typeof r.name !== "string" || r.name.length < 1) shapeOk = false;
    if (!Number.isInteger(r.rank) || r.rank <= 0) shapeOk = false;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) shapeOk = false;
    if (!Array.isArray(r.farm_steps)) shapeOk = false;
  }
  const uniqueSlugs = new Set((rows || []).map((r) => r.slug)).size === (rows || []).length;
  const allSame = rows && rows.length >= 2 && rows.every((r) => r.implied_value_usd === rows[0].implied_value_usd);
  const boardOk = shapeOk && invented.length === 0 && uniqueSlugs && !allSame;
  results.push(
    boardOk
      ? ok("board_file", `${rows.length} rows, ${boardBytes} bytes`)
      : fail("board_file", `shape=${shapeOk} invented=${invented.slice(0, 5)} unique=${uniqueSlugs} flat=${allSame}`),
  );

  const ranks = (rows || []).map((r) => r.rank).sort((a, b) => a - b);
  const ranksExact = ranks.length > 0 && ranks.every((v, i) => v === i + 1);
  const byRank = [...(rows || [])].sort((a, b) => a.rank - b.rank);
  const notRising = byRank.every((r, i) => i === 0 || r.implied_value_usd <= byRank[i - 1].implied_value_usd);
  results.push(
    ranksExact && notRising && !allSame
      ? ok("sorted_by_value", `ranks 1..${rows.length}, values non-increasing`)
      : fail("sorted_by_value", `ranksExact=${ranksExact} notRising=${notRising} flat=${allSame}`),
  );

  const boardSlugs = new Set((rows || []).map((r) => r.slug));
  const missing = watch.filter((s) => !boardSlugs.has(s));
  results.push(
    missing.length === 0
      ? ok("coverage", `watchlist ${watch.length}/${watch.length}`)
      : fail("coverage", `missing ${missing.join(", ")}`),
  );

  let farmOk = true;
  let farmDetail = "";
  for (const r of rows || []) {
    const fs = r.farm_steps;
    if (!Array.isArray(fs) || fs.length < 3 || fs.length > 12) {
      farmOk = false;
      farmDetail = `${r.slug} steps ${Array.isArray(fs) ? fs.length : typeof fs}`;
      break;
    }
    for (const s of fs) {
      if (typeof s !== "string" || s.trim().length < 20 || s.trim().length > 600) {
        farmOk = false;
        farmDetail = `${r.slug} step length ${typeof s === "string" ? s.trim().length : typeof s}`;
        break;
      }
    }
    if (!farmOk) break;
  }
  results.push(farmOk ? ok("farm_steps", "every row has 3-12 steps of 20-600 chars") : fail("farm_steps", farmDetail));

  const shotDir = join(outDir, "screenshots");
  const shotNames = existsSync(shotDir)
    ? readdirSync(shotDir, { withFileTypes: true })
        .filter((e) => e.isFile() && !e.name.startsWith("."))
        .map((e) => e.name)
    : [];
  const shotIssues: string[] = [];
  if (shotNames.length < 3 || shotNames.length > 4) shotIssues.push(`count ${shotNames.length}`);
  for (const n of shotNames) {
    if (!NAME.test(n)) shotIssues.push(n + " name");
    const buf = readFileSync(join(shotDir, n));
    if (buf.length > 512 * 1024) shotIssues.push(`${n} ${buf.length} bytes`);
    const dim = pngSize(buf) || jpegSize(buf);
    if (!dim) shotIssues.push(n + " not png/jpeg");
    else {
      const long = Math.max(dim.w, dim.h);
      const short = Math.min(dim.w, dim.h);
      if (long > 1440) shotIssues.push(`${n} long ${long}`);
      if (short < 800) shotIssues.push(`${n} short ${short}`);
    }
  }
  results.push(
    shotIssues.length === 0
      ? ok("screenshots", shotNames.map((n) => `${n} ${statSync(join(shotDir, n)).size}`).join(", "))
      : fail("screenshots", shotIssues.join("; ")),
  );

  const dossierPath = join(outDir, "dossier.json");
  if (!existsSync(dossierPath)) {
    results.push(fail("dossier_matches", "dossier.json missing"));
  } else {
    const actual = readFileSync(dossierPath);
    // Compare against vendor buildDossier if present; otherwise hash-only presence check fails closed.
    results.push({ id: "dossier_matches", pass: false, detail: "pending vendor compare" });
    (globalThis as { __dossierPending?: { actual: Buffer; path: string } }).__dossierPending = {
      actual,
      path: dossierPath,
    };
  }

  return results;
}

const outDir = process.argv[2] || "out";
const snapshot = process.argv[3] || "input/snapshot.json";
const results = validar(outDir, snapshot);

const pending = (globalThis as { __dossierPending?: { actual: Buffer; path: string } }).__dossierPending;
if (pending) {
  const vendor = process.argv[4] || "vendor/makefun-board.ts";
  const mod = await import(pathToFileURL(vendor).href);
  const expected: Uint8Array = mod.buildDossier(outDir, { text_max_bytes: 65536 });
  const same =
    pending.actual.length === expected.length &&
    Buffer.from(expected).equals(pending.actual);
  const idx = results.findIndex((r) => r.id === "dossier_matches");
  const aHash = createHash("sha256").update(pending.actual).digest("hex");
  const eHash = createHash("sha256").update(expected).digest("hex");
  results[idx] = same
    ? ok("dossier_matches", `byte-for-byte match, ${pending.actual.length} bytes, sha256 ${aHash}`)
    : fail("dossier_matches", `mismatch actual ${aHash} expected ${eHash} sizes ${pending.actual.length}/${expected.length}`);
}

for (const r of results) {
  console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.id}  ${r.detail}`);
}
const passed = results.filter((r) => r.pass).length;
console.log(`GATE ${passed}/${results.length}`);
process.exit(passed === 7 ? 0 : 1);
