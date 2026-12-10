// Token Launch Radar entrypoint (Node 22+). Writes /output for the official
// gate. This file was written in this session; it is not the kit starter.

import { readFileSync, mkdirSync, writeFileSync, cpSync, existsSync, readdirSync, copyFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { montarLinhas, type Snapshot } from "./lib/modelo.ts";

const aqui = dirname(fileURLToPath(import.meta.url));

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return undefined;
}

function acharInput(): string {
  const flagged = arg("--input");
  if (flagged) return resolve(flagged);
  const candidatos = [
    "/input/snapshot.json",
    resolve(aqui, "input/snapshot.json"),
    resolve(aqui, "../input/snapshot.json"),
  ];
  for (const c of candidatos) {
    if (existsSync(c)) return c;
  }
  throw new Error("No snapshot found. Pass --input <path>.");
}

const inputPath = acharInput();
const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || join(aqui, "out"));

const snapshot = JSON.parse(readFileSync(inputPath, "utf8")) as Snapshot;
if (!Array.isArray(snapshot.protocols) || !Array.isArray(snapshot.watchlist)) {
  throw new Error("Snapshot must have protocols[] and watchlist[].");
}

const linhas = montarLinhas(snapshot);

const board = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  model:
    "implied = TVL * comparable_mcap/tvl * growth(change_7d) * duration(years without a recorded token) * chain_footprint. The comparable is the median mcap/TVL of already-tokenized snapshot peers, excluding CEX, bridge and liquid-staking categories. Category median when at least five peers qualify, otherwise shrunk toward the family or global median. When the peer set is deep enough, that median is blended 50/50 with a median weighted by TVL proximity. Farm math per row: cheapest listed chain's fee class times transactions for the category family, desk hours over a 12-week window, and an illustrative reward per $1,000 if 5% of the implied value went to users pro rata to TVL. No hardcoded protocol-name list. Implied value is the model's claim, not a price and not a launch forecast.",
  rows: linhas.map((l) => ({
    slug: l.slug,
    name: l.name,
    rank: l.rank,
    implied_value_usd: l.implied_value_usd,
    farm_steps: l.farm_steps,
  })),
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "board.json"), JSON.stringify(board, null, 2) + "\n");

const painelOrigem = join(aqui, "dashboard");
const painelDestino = join(outDir, "dashboard");
cpSync(painelOrigem, painelDestino, { recursive: true });

const data = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  model: board.model,
  rows: linhas.map((l) => ({
    slug: l.slug,
    name: l.name,
    rank: l.rank,
    implied_value_usd: l.implied_value_usd,
    farm_steps: l.farm_steps,
    category: l.category,
    chains: l.chains,
    tvl_usd: l.tvl_usd,
    change_7d: l.change_7d,
    listed_at: l.listed_at,
    on_watchlist: l.on_watchlist,
    factors: l.factors,
    farm: l.farm,
    why: l.why,
  })),
};
writeFileSync(join(painelDestino, "zdata.js"), "window.TOKEN_RADAR = " + JSON.stringify(data) + ";\n");

const shots = join(aqui, "screenshots");
const shotOut = join(outDir, "screenshots");
mkdirSync(shotOut, { recursive: true });
if (existsSync(shots)) {
  const imagens = readdirSync(shots).filter((n) => /\.(png|jpe?g)$/i.test(n));
  for (const n of imagens) copyFileSync(join(shots, n), join(shotOut, n));
}

const vendorPath = join(aqui, "vendor/makefun-board.ts");
if (existsSync(vendorPath) && readdirSync(shotOut).some((n) => /\.(png|jpe?g)$/i.test(n))) {
  const mod = await import(pathToFileURL(vendorPath).href);
  const bytes: Uint8Array = mod.buildDossier(outDir, { text_max_bytes: 65536 });
  writeFileSync(join(outDir, "dossier.json"), bytes);
  console.error("dossier.json written (" + bytes.length + " bytes).");
} else {
  console.error("dossier.json skipped: need vendor/makefun-board.ts and at least one screenshot image.");
}

console.log(
  JSON.stringify(
    {
      input: inputPath,
      output: outDir,
      rows: linhas.length,
      watchlist: snapshot.watchlist.length,
      watchlist_covered: snapshot.watchlist.every((s) => linhas.some((l) => l.slug === s)),
      rank_1: linhas[0] && {
        slug: linhas[0].slug,
        name: linhas[0].name,
        implied_value_usd: linhas[0].implied_value_usd,
        tvl_usd: linhas[0].tvl_usd,
      },
    },
    null,
    2,
  ),
);
