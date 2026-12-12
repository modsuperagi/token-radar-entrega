// Why this file exists: this is the radar's single entrypoint. It resolves the
// sealed snapshot, validates its shape, hands it to the model, and writes the
// three things the bounty actually reads from an output directory:
//   - board.json: the compact ranked board,
//   - dashboard/: a static, offline copy of the page plus zdata.js, its data,
//   - dossier.json: built by the official vendor library from dashboard/ and
//     screenshots/, byte for byte what the scorer recomputes.
// Screenshots are copied through untouched. The console summary is the only
// thing printed on success, and it is JSON so a machine can read it too.
//
// Every number in the output traces back to the sealed snapshot; this file
// adds no ranking data of its own. It is deliberately boring: resolve, build,
// write, report.

import { readFileSync, mkdirSync, writeFileSync, cpSync, existsSync, readdirSync, copyFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { montarLinhas, type Snapshot } from "./lib/modelo.ts";

const RAIZ = dirname(fileURLToPath(import.meta.url));

/**
 * The one-paragraph model description stored in the output. It is carried in
 * both board.json and zdata.js so the dashboard can explain itself offline.
 * Kept verbatim: it is the contract a reader checks the numbers against.
 */
const MODELO_TEXTO =
  "implied = TVL * comparable_mcap/tvl * growth(change_7d) * duration(years without a recorded token) * chain_footprint. The comparable is the median mcap/TVL of already-tokenized snapshot peers, excluding CEX, bridge and liquid-staking categories. Category median when at least five peers qualify, otherwise shrunk toward the family or global median. When the peer set is deep enough, that median is blended 50/50 with a median weighted by TVL proximity. Farm math per row: cheapest listed chain's fee class times transactions for the category family, desk hours over a 12-week window, and an illustrative reward per $1,000 if 5% of the implied value went to users pro rata to TVL. No hardcoded protocol-name list. Implied value is the model's claim, not a price and not a launch forecast.";

/** Read the value of a `--flag value` pair, if present. */
function flag(nome: string): string | undefined {
  const i = process.argv.indexOf(nome);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return undefined;
}

/** Find the snapshot: an explicit --input wins, then the usual container and repo locations. */
function localizarSnapshot(): string {
  const informado = flag("--input");
  if (informado) return resolve(informado);
  const candidatos = [
    "/input/snapshot.json",
    resolve(RAIZ, "input/snapshot.json"),
    resolve(RAIZ, "../input/snapshot.json"),
  ];
  for (const c of candidatos) {
    if (existsSync(c)) return c;
  }
  throw new Error("No snapshot found. Pass --input <path>.");
}

const caminhoEntrada = localizarSnapshot();
const dirSaida = resolve(process.env.MAKEFUN_OUTPUT_DIR || join(RAIZ, "out"));

const bruto = JSON.parse(readFileSync(caminhoEntrada, "utf8")) as Snapshot;
if (!Array.isArray(bruto.protocols) || !Array.isArray(bruto.watchlist)) {
  throw new Error("Snapshot must have protocols[] and watchlist[].");
}

const linhas = montarLinhas(bruto);

// ---------------------------------------------------------------- board.json
// The compact board: only what a reader needs to see the ranking at a glance.
const board = {
  as_of: bruto.as_of,
  source: bruto.source,
  floor_usd: bruto.floor_usd,
  model: MODELO_TEXTO,
  rows: linhas.map((l) => ({
    slug: l.slug,
    name: l.name,
    rank: l.rank,
    implied_value_usd: l.implied_value_usd,
    farm_steps: l.farm_steps,
  })),
};

mkdirSync(dirSaida, { recursive: true });
writeFileSync(join(dirSaida, "board.json"), JSON.stringify(board, null, 2) + "\n");

// ---------------------------------------------------------------- dashboard
// Copy the static page, then drop in the full data as a plain script. zdata.js
// is readable source on purpose: the dossier ships it as text for the judge.
const paginaOrigem = join(RAIZ, "dashboard");
const paginaDestino = join(dirSaida, "dashboard");
cpSync(paginaOrigem, paginaDestino, { recursive: true });

const dadosPainel = {
  as_of: bruto.as_of,
  source: bruto.source,
  floor_usd: bruto.floor_usd,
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
writeFileSync(join(paginaDestino, "zdata.js"), "window.TOKEN_RADAR = " + JSON.stringify(dadosPainel) + ";\n");

// ---------------------------------------------------------------- screenshots
// Only image files travel; anything else in the folder is left behind.
const pastaCapturas = join(RAIZ, "screenshots");
const capturasSaida = join(dirSaida, "screenshots");
mkdirSync(capturasSaida, { recursive: true });
const ehImagem = (n: string): boolean => /\.(png|jpe?g)$/i.test(n);
if (existsSync(pastaCapturas)) {
  for (const n of readdirSync(pastaCapturas).filter(ehImagem)) {
    copyFileSync(join(pastaCapturas, n), join(capturasSaida, n));
  }
}

// ---------------------------------------------------------------- dossier.json
// The official library builds the dossier from what is already on disk. It is
// skipped (with a clear reason) when the inputs it requires are absent.
const bibliotecaVendor = join(RAIZ, "vendor/makefun-board.ts");
const temCaptura = readdirSync(capturasSaida).some(ehImagem);
if (existsSync(bibliotecaVendor) && temCaptura) {
  const mod = await import(pathToFileURL(bibliotecaVendor).href);
  const bytes: Uint8Array = mod.buildDossier(dirSaida, { text_max_bytes: 65536 });
  writeFileSync(join(dirSaida, "dossier.json"), bytes);
  console.error("dossier.json written (" + bytes.length + " bytes).");
} else {
  console.error("dossier.json skipped: need vendor/makefun-board.ts and at least one screenshot image.");
}

// ---------------------------------------------------------------- summary
// One JSON line block, so both a human and a script can read the run outcome.
const topo = linhas[0];
console.log(
  JSON.stringify(
    {
      input: caminhoEntrada,
      output: dirSaida,
      rows: linhas.length,
      watchlist: bruto.watchlist.length,
      watchlist_covered: bruto.watchlist.every((s) => linhas.some((l) => l.slug === s)),
      rank_1: topo && {
        slug: topo.slug,
        name: topo.name,
        implied_value_usd: topo.implied_value_usd,
        tvl_usd: topo.tvl_usd,
      },
    },
    null,
    2,
  ),
);
