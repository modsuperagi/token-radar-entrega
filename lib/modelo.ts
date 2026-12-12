// Why this file exists: the board's one job is to answer "what might this
// pre-token protocol be worth if it were priced like its already-token peers?"
// using nothing but the sealed snapshot. There is no hand-maintained list of
// protocol names anywhere in it. A protocol qualifies as a row because the
// snapshot shows no token for it; protocols that do record a token are read
// only as comparables. For each row the model computes an implied value from
// TVL times a comparable mcap/TVL multiple, then adjusts for 7-day growth,
// time spent without a token, and chain footprint. The detail text names the
// exact peers that entered the multiple, so a reader can audit the claim.
//
// The implied value is this model's estimate. It is not a market price and it
// is not a prediction that a token will launch.

import { planoFarm, passoEconomia, type FarmPlan } from "./farm.ts";

/** One protocol row exactly as the sealed snapshot provides it. */
export type Protocolo = {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
};

/** The sealed input file. */
export type Snapshot = {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocolo[];
  watchlist: string[];
};

/** One peer named in the worked explanation. */
export type Citado = {
  name: string;
  slug: string;
  ratio: number;
  tvl: number;
  weight: number;
};

/** Every multiplicative input behind one row's implied value, plus its provenance. */
export type Fatores = {
  comparable: number;
  growth: number;
  duration: number;
  footprint: number;
  comps_used: number;
  comps_scope: "category" | "family" | "global" | "blend";
  years_without_token: number | null;
  /** Unweighted median of the primary peer set, before the TVL-size blend. */
  base_multiple: number;
  /** TVL-distance weighted median of the wider set, when that set is deep enough. */
  size_multiple: number | null;
  size_effective_n: number | null;
  /** Wider multiple a thin category was shrunk toward; null unless scope is "blend". */
  prior_multiple: number | null;
  cited: Citado[];
};

/** A fully built board row. */
export type Linha = {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  on_watchlist: boolean;
  records_a_token: boolean;
  factors: Fatores;
  farm: FarmPlan;
  why: string[];
};

/**
 * Categories whose mcap/TVL is not a like-for-like multiple: a CEX's "TVL" is
 * customer balances, a bridge's is assets in transit, and a liquid-staking
 * protocol's is the underlying asset. They are kept out of the peer set.
 */
export const CATEGORIAS_EXCLUIDAS = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);

/** Exchange-branded names, which are never pre-token candidates. */
const EXCHANGE_PREFIXES = [
  "Binance",
  "Coinbase",
  "Bybit",
  "Kraken",
  "Bitget",
  "OKX",
  "Bitfinex",
  "Gemini",
];

/** A versioned product name, e.g. "Example V2" or "Sample 2.0". */
const VERSION_SUFFIX = / (V\d+|v\d+|\d+\.\d+)\s*$/;

/**
 * Category families. These group categories into comparable economics; the
 * keys are categories, the values are families. This is a taxonomy, not a
 * list of protocol names.
 */
const FAMILIA: Record<string, string> = {
  Dexs: "trading",
  Derivatives: "trading",
  "Prediction Market": "trading",
  "OTC Marketplace": "trading",
  "Leveraged Farming": "trading",
  "Interest Rate Derivatives": "trading",
  Lending: "credit",
  "Uncollateralized Lending": "credit",
  CDP: "credit",
  "CDP Manager": "credit",
  "Collateral Markets": "credit",
  Yield: "yield",
  "Yield Aggregator": "yield",
  "Onchain Capital Allocator": "yield",
  "Risk Curators": "yield",
  "Basis Trading": "yield",
  Farm: "yield",
  "Liquidity Manager": "yield",
  "Staking Pool": "yield",
  RWA: "real-world",
  Insurance: "real-world",
  Payments: "real-world",
  "Crypto Card Issuer": "real-world",
  CeDeFi: "real-world",
  Chain: "infra",
  Restaking: "infra",
  "Anchor BTC": "bitcoin",
  "Decentralized BTC": "bitcoin",
  Indexes: "products",
  "Stablecoin Wrapper": "products",
  "Dual-Token Stablecoin": "products",
  "Governance Incentives": "products",
  "Cross Chain Bridge": "bridge-other",
};

/** True when the snapshot shows a token for this protocol. */
export function recordsAToken(p: Protocolo): boolean {
  return p.gecko_id != null || p.symbol != null;
}

/** True for names that are a derivative of an existing token (wrapped, staked, versioned, exchange-branded). */
export function nomeExcluido(nome: string): boolean {
  if (VERSION_SUFFIX.test(nome)) return true;
  const low = nome.toLowerCase();
  if (/\bwrapped\b/.test(low) || /\bstaked\b/.test(low) || /\bstaking\b/.test(low)) {
    return true;
  }
  return EXCHANGE_PREFIXES.some((pre) => nome === pre || nome.startsWith(pre + " ") || nome.startsWith(pre));
}

/** A protocol is a board candidate only if it has no token and is not a derivative or an exchange. */
export function candidatoPreToken(p: Protocolo): boolean {
  if (recordsAToken(p)) return false;
  if (p.category != null && CATEGORIAS_EXCLUIDAS.has(p.category)) return false;
  if (nomeExcluido(p.name)) return false;
  return true;
}

/** Limit a number to a closed range. */
function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Median of a numeric list (mean of the middle pair when even). */
function median(xs: number[]): number {
  const a = [...xs].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

/** Years between the listing date and the snapshot date (0 when listing is not in the past, null when unknown). */
export function anosSemToken(listedAt: string | null, asOf: string): number | null {
  if (!listedAt) return null;
  const a = Date.parse(listedAt + "T00:00:00Z");
  const b = Date.parse(asOf + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return (b - a) / (365.25 * 24 * 3600 * 1000);
}

/** The category family a protocol belongs to, "global" when the category is unknown or unmapped. */
export function familiaDe(category: string | null): string {
  if (!category) return "global";
  return FAMILIA[category] ?? "global";
}

export type Peer = { name: string; slug: string; tvl: number; ratio: number };

/** Already-tokenized peers, indexed globally, by category, and by family. */
export type CompTable = {
  global: Peer[];
  byCategory: Map<string, Peer[]>;
  byFamily: Map<string, Peer[]>;
};

/** Section-safe push: get-or-create the array, then append. */
function pushPeer(index: Map<string, Peer[]>, key: string, peer: Peer): void {
  const list = index.get(key);
  if (list) list.push(peer);
  else index.set(key, [peer]);
}

/**
 * Build the peer table from the snapshot. Only protocols that already record a
 * token qualify, and only when their mcap/TVL is plausible (0.02× to 20×).
 * Excluded categories and derivative names are dropped for the same reason
 * the board drops them.
 */
export function montarComparaveis(snapshot: Snapshot): CompTable {
  const byCategory = new Map<string, Peer[]>();
  const byFamily = new Map<string, Peer[]>();
  const global: Peer[] = [];
  for (const p of snapshot.protocols) {
    if (!recordsAToken(p)) continue;
    if (p.category != null && CATEGORIAS_EXCLUIDAS.has(p.category)) continue;
    if (nomeExcluido(p.name)) continue;
    const tvl = p.tvl_usd;
    const mcap = p.mcap_usd;
    if (!tvl || tvl <= 0 || mcap == null || mcap <= 0) continue;
    const ratio = mcap / tvl;
    if (ratio < 0.02 || ratio > 20) continue;
    const peer: Peer = { name: p.name, slug: p.slug, tvl, ratio };
    global.push(peer);
    pushPeer(byCategory, p.category ?? "(none)", peer);
    pushPeer(byFamily, familiaDe(p.category), peer);
  }
  return { global, byCategory, byFamily };
}

/** Unweighted median of a peer set's mcap/TVL ratios. */
function medianRatios(xs: Peer[]): number {
  return median(xs.map((p) => p.ratio));
}

/**
 * Proximity weight: halves each time a peer's TVL is 8× away from the target.
 * A giant is therefore not priced off a crowd of tiny peers, and a thin band
 * of near-sized peers cannot erase the wider median.
 */
function pesoTvl(peerTvl: number, targetTvl: number): number {
  if (!(peerTvl > 0) || !(targetTvl > 0)) return 0;
  return Math.exp(-Math.abs(Math.log(peerTvl / targetTvl)) / Math.log(8));
}

/** Dedupe by slug, then rank by proximity weight (ties by larger TVL). */
function citar(peers: Peer[], targetTvl: number, limit: number): Citado[] {
  const seen = new Set<string>();
  const rows: Citado[] = [];
  for (const p of peers) {
    if (seen.has(p.slug)) continue;
    seen.add(p.slug);
    rows.push({
      name: p.name,
      slug: p.slug,
      ratio: p.ratio,
      tvl: p.tvl,
      weight: Math.round(pesoTvl(p.tvl, targetTvl) * 100) / 100,
    });
  }
  return rows.sort((a, b) => b.weight - a.weight || b.tvl - a.tvl).slice(0, limit);
}

/** Cite the category's own peers first, then fill remaining slots from the wider anchor set. */
function citarMistura(must: Peer[], extra: Peer[], targetTvl: number, limit: number): Citado[] {
  const primary = citar(must, targetTvl, limit);
  if (primary.length >= limit) return primary;
  const seen = new Set(primary.map((c) => c.slug));
  const fill = citar(
    extra.filter((p) => !seen.has(p.slug)),
    targetTvl,
    limit - primary.length,
  );
  return primary.concat(fill);
}

/**
 * TVL-proximity weighted median. `effectiveN` is Kish's effective sample size
 * (Σw)²/Σw², which measures how concentrated the weights really are.
 */
function medianaPonderada(peers: Peer[], targetTvl: number): { median: number; effectiveN: number } | null {
  if (peers.length === 0 || !(targetTvl > 0)) return null;
  const rows = peers.map((p) => ({ ratio: p.ratio, w: pesoTvl(p.tvl, targetTvl) }));
  const sw = rows.reduce((s, p) => s + p.w, 0);
  const sumsq = rows.reduce((s, p) => s + p.w * p.w, 0);
  if (!(sw > 0) || !(sumsq > 0)) return null;
  const sorted = [...rows].sort((a, b) => a.ratio - b.ratio);
  let acc = 0;
  let med = sorted[sorted.length - 1].ratio;
  for (const p of sorted) {
    acc += p.w;
    if (acc >= sw / 2) {
      med = p.ratio;
      break;
    }
  }
  return { median: med, effectiveN: (sw * sw) / sumsq };
}

/**
 * The multiple for one peer set: the plain median, plus — when the set holds
 * at least five peers and at least five effective observations — a 50/50 blend
 * with the size-weighted median. Falls back to `fallback` when the set is empty.
 */
function multiploComTamanho(peers: Peer[], targetTvl: number, fallback: number): {
  plain: number;
  applied: number;
  size: number | null;
  sizeN: number | null;
} {
  if (peers.length === 0) {
    return { plain: fallback, applied: fallback, size: null, sizeN: null };
  }
  const plain = medianRatios(peers);
  const sized = medianaPonderada(peers, targetTvl);
  if (sized && sized.effectiveN >= 5 && peers.length >= 5) {
    return {
      plain,
      applied: (plain + sized.median) / 2,
      size: sized.median,
      sizeN: sized.effectiveN,
    };
  }
  return { plain, applied: plain, size: null, sizeN: null };
}

/**
 * Choose the comparable multiple, widest evidence first:
 *   - 5+ category peers  → category median (with size blend when deep)
 *   - 2-4 category peers → shrink that median toward the family/global median
 *   - else a deep family → family median
 *   - else               → global median
 * Everything is clamped to a sane 0.05×-6× band.
 */
export function comparavel(
  category: string | null,
  tvl: number,
  comps: CompTable,
): {
  value: number;
  n: number;
  scope: Fatores["comps_scope"];
  base: number;
  size: number | null;
  sizeN: number | null;
  prior: number | null;
  cited: Citado[];
} {
  const globalStat = multiploComTamanho(comps.global, tvl, 0.25);
  const globalMed = globalStat.applied;
  const catKey = category ?? "(none)";
  const cat = comps.byCategory.get(catKey) ?? [];
  const fam = comps.byFamily.get(familiaDe(category)) ?? [];
  const famStat = fam.length >= 5 ? multiploComTamanho(fam, tvl, globalMed) : null;
  const famMed = famStat ? famStat.applied : globalMed;

  if (cat.length >= 5) {
    const stat = multiploComTamanho(cat, tvl, globalMed);
    return {
      value: clamp(stat.applied, 0.05, 6),
      n: cat.length,
      scope: "category",
      base: stat.plain,
      size: stat.size,
      sizeN: stat.sizeN,
      prior: null,
      cited: citar(cat, tvl, 4),
    };
  }

  if (cat.length >= 2) {
    const cMed = medianRatios(cat);
    // Bayesian-style shrink: a thin category counts for its own size, the
    // wider anchor for a fixed five observations.
    const blended = (cat.length * cMed + 5 * famMed) / (cat.length + 5);
    const anchorPool = fam.length >= 5 ? fam : comps.global;
    return {
      value: clamp(blended, 0.05, 6),
      n: cat.length,
      scope: "blend",
      base: cMed,
      size: famStat?.size ?? globalStat.size,
      sizeN: famStat?.sizeN ?? globalStat.sizeN,
      prior: famMed,
      cited: citarMistura(cat, anchorPool, tvl, 5),
    };
  }

  if (famStat) {
    return {
      value: clamp(famStat.applied, 0.05, 6),
      n: fam.length,
      scope: "family",
      base: famStat.plain,
      size: famStat.size,
      sizeN: famStat.sizeN,
      prior: null,
      cited: citar(fam, tvl, 4),
    };
  }

  return {
    value: clamp(globalStat.applied, 0.05, 6),
    n: comps.global.length,
    scope: "global",
    base: globalStat.plain,
    size: globalStat.size,
    sizeN: globalStat.sizeN,
    prior: null,
    cited: citar(comps.global, tvl, 4),
  };
}

/** Assemble every multiplicative factor (and their provenance) for one protocol. */
export function fatoresDe(p: Protocolo, asOf: string, comps: CompTable): Fatores {
  const cmp = comparavel(p.category, p.tvl_usd, comps);

  // 7-day change is clamped to ±50/200% and given a 0.4 weight.
  const growthRaw = p.change_7d == null ? 0 : clamp(p.change_7d, -50, 200);
  const growth = 1 + (growthRaw / 100) * 0.4;

  // 0.16 per token-less year, capped at seven years.
  const years = anosSemToken(p.listed_at, asOf);
  const duration = 1 + 0.16 * Math.min(years ?? 0, 7);

  // A modest chain-count factor on a log scale, capped at 25 chains.
  const nChains = Math.min((p.chains ?? []).length, 25);
  const footprint = 1 + 0.03 * Math.log1p(Math.max(0, nChains));

  return {
    comparable: cmp.value,
    growth,
    duration,
    footprint,
    comps_used: cmp.n,
    comps_scope: cmp.scope,
    years_without_token: years,
    base_multiple: cmp.base,
    size_multiple: cmp.size,
    size_effective_n: cmp.sizeN,
    prior_multiple: cmp.prior,
    cited: cmp.cited,
  };
}

/** TVL × comparable × growth × duration × footprint, floored at $1 and rounded to whole dollars. */
export function valorImplicitoUsd(p: Protocolo, fatores: Fatores): number {
  const tvl = Math.max(0, Math.trunc(p.tvl_usd));
  const bruto = tvl * fatores.comparable * fatores.growth * fatores.duration * fatores.footprint;
  return Math.max(1, Math.round(bruto));
}

/** A plain-language gas sentence for the row's chain mix. */
function gasHint(chains: string[]): string {
  const set = new Set(chains);
  if (set.has("Ethereum") && chains.length === 1) {
    return "On Ethereum, a single on-chain transaction often costs about $2 to $40 in gas, depending on congestion";
  }
  if (set.has("Ethereum") && chains.length > 1) {
    return "On Ethereum gas often runs $2 to $40 per transaction; on listed L2s or side chains it is often under $1";
  }
  if (set.has("Bitcoin")) {
    return "On Bitcoin, fees vary with mempool pressure and are often a few dollars for a simple transfer; other listed chains usually cost less";
  }
  if (set.has("Solana")) {
    return "On Solana, a simple transaction is often a fraction of a cent to a few cents";
  }
  return "On the listed chains, a simple transaction is often well under $5, except during congestion";
}

/**
 * The text-only farm plan shown for a row: read the docs, treat the implied
 * value as a model output, budget gas, then a family-specific study step, then
 * four weeks of rechecking. Lengths are bounded so the plan stays readable.
 */
export function passosFarm(p: Protocolo, asOf: string, fatores: Fatores, implied: number, farm?: FarmPlan): string[] {
  const chains = (p.chains ?? []).filter(Boolean);
  const primary = chains[0] ?? "the snapshot's first listed chain, if any later appears";
  const chainList = chains.length
    ? chains.slice(0, 6).join(", ") + (chains.length > 6 ? `, plus ${chains.length - 6} more` : "")
    : "no chain named in the snapshot";
  const cat = p.category ?? "uncategorised";
  const tvl = Math.trunc(p.tvl_usd).toLocaleString("en-US");
  const chg = p.change_7d == null ? "not reported" : `${p.change_7d.toFixed(2)}%`;
  const years = fatores.years_without_token;
  const age =
    years == null
      ? "listing date unknown, so duration is treated as neutral"
      : `${years.toFixed(2)} years on the record as of ${asOf}`;
  const gas = gasHint(chains);
  const impl = implied.toLocaleString("en-US");

  const steps: string[] = [
    `Read ${p.name}'s official documentation and any published audits for ${chainList} before considering a position. Time: 45 to 90 minutes. Cost: $0. This is desk work, not a trade.`,
    `Treat the implied value of $${impl} as a snapshot-only model output (TVL $${tvl} times a comparable mcap/TVL, 7-day change ${chg}, and ${age}). It is not a price and it does not forecast a token launch.`,
    `${gas}. If you later test a tiny transaction on ${primary}, budget that fee plus 30 to 45 minutes for a first wallet interaction you already know how to do. This skeleton never connects a wallet for you.`,
  ];
  if (farm) steps.push(passoEconomia(p.name, farm));

  const family = familiaDe(p.category);
  if (family === "credit" || cat === "Lending" || cat === "CDP") {
    steps.push(
      `If you later study a lending or CDP position, map deposit, borrow and withdrawal paths on ${primary} and note any lockup or liquidation rule in the docs. Time: 40 to 60 minutes. Cost: $0 until you actually transact.`,
    );
  } else if (family === "trading" || cat === "Dexs" || cat === "Derivatives") {
    steps.push(
      `If you later study a trading or liquidity role, measure current pool depth against this snapshot's TVL of $${tvl} and write down entry, exit and fee tiers from the official docs. Time: 40 to 60 minutes. Cost: $0 until you transact.`,
    );
  } else if (family === "yield" || cat === "Risk Curators") {
    steps.push(
      `If you later study a curated vault or yield path, record the asset, the curator or strategy name, and any withdrawal delay stated in the official docs. Time: 40 to 60 minutes. Cost: $0 until you transact.`,
    );
  } else if (family === "real-world" || cat === "RWA") {
    steps.push(
      `If you later study an RWA-style product, budget extra time for any KYC or accreditation the issuer itself requires; that paperwork often takes one to five business days and may involve identity checks. Cost: usually $0 in protocol fees, plus your own time.`,
    );
  } else if (family === "bitcoin") {
    steps.push(
      `If you later study a Bitcoin-linked product, confirm whether you would hold a receipt token or a claim on BTC and how redemption works, using only the protocol's own docs. Time: 40 to 60 minutes. Cost: $0 until you transact.`,
    );
  } else {
    steps.push(
      `If you later study a first position in category ${cat}, copy the official deposit and withdrawal steps into your own notes and mark any lockup in days. Time: 30 to 50 minutes. Cost: $0 until you transact.`,
    );
  }

  steps.push(
    `Recheck TVL and the 7-day change (now ${chg}) once a week for four weeks against public data, and only then decide whether a test size still makes sense. Time: 15 minutes per week. Cost: $0. Do not size up on this board alone.`,
  );
  steps.push(
    `Watch only the protocol's own channels for points, seasons or receipt-token news. Do not read this board as an airdrop calendar or as proof that a token will exist. Time: 10 minutes per check. Cost: $0.`,
  );

  for (const s of steps) {
    const n = s.trim().length;
    if (n < 20 || n > 600) throw new Error(`farm step length ${n}: ${s.slice(0, 80)}`);
  }
  if (steps.length < 3 || steps.length > 12) throw new Error(`farm step count ${steps.length}`);
  return steps;
}

/** One line listing the named peers with their multiple, TVL and proximity. */
function nomesCitados(cited: Citado[]): string {
  if (!cited.length) return "no peer cleared the comparable filters";
  return cited
    .map((c) => `${c.name} at ${c.ratio.toFixed(2)}× on $${Math.trunc(c.tvl).toLocaleString("en-US")} TVL (proximity ${c.weight.toFixed(2)})`)
    .join("; ");
}

/** The "why this value" explanation: provenance of every factor and the worked product. */
export function porques(p: Protocolo, fatores: Fatores, implied: number): string[] {
  const chg = p.change_7d == null ? "not reported (factor 1.00)" : `${p.change_7d.toFixed(2)}%`;
  const years =
    fatores.years_without_token == null
      ? "unknown listing date (duration factor uses 0 years)"
      : `${fatores.years_without_token.toFixed(2)} years without a recorded token`;
  const tvl = Math.trunc(p.tvl_usd).toLocaleString("en-US");

  let multiple: string;
  if (fatores.comps_scope === "blend" && fatores.prior_multiple != null) {
    multiple =
      `Only ${fatores.comps_used} already-tokenized peers share this category (unweighted median ${fatores.base_multiple.toFixed(3)}). ` +
      `That median is shrunk toward ${fatores.prior_multiple.toFixed(3)}, the size-aware family or global multiple. Applied comparable: ${fatores.comparable.toFixed(3)}.`;
  } else if (fatores.size_multiple != null) {
    multiple =
      `Unweighted ${fatores.comps_scope} median ${fatores.base_multiple.toFixed(3)} from ${fatores.comps_used} peers, ` +
      `blended 50/50 with a TVL-distance weighted median of ${fatores.size_multiple.toFixed(3)} ` +
      `(${fatores.size_effective_n!.toFixed(1)} effective peers). Applied comparable: ${fatores.comparable.toFixed(3)}.`;
  } else {
    multiple =
      `Comparable ${fatores.comparable.toFixed(3)} is the unweighted ${fatores.comps_scope} median of ${fatores.comps_used} peers. ` +
      `Size weighting was not applied because that peer set is thinner than 5 effective observations.`;
  }

  const product =
    `$${tvl} × ${fatores.comparable.toFixed(3)} × ${fatores.growth.toFixed(3)} × ${fatores.duration.toFixed(3)} × ${fatores.footprint.toFixed(3)} ` +
    `= $${implied.toLocaleString("en-US")}.`;

  return [
    `Start from TVL $${tvl} as of the sealed snapshot. Comparables are other snapshot protocols that already record a token, excluding CEX, bridge and liquid-staking categories.`,
    multiple,
    `Peers used, closest in TVL first: ${nomesCitados(fatores.cited)}.`,
    `Adjust for 7-day TVL change ${chg} with factor ${fatores.growth.toFixed(3)} (clamped change, 0.4 weight).`,
    `Adjust for how long the protocol has run with no recorded token: ${years}, factor ${fatores.duration.toFixed(3)} (0.16 per year, capped at 7).`,
    `Apply a modest chain-footprint factor ${fatores.footprint.toFixed(3)} from ${p.chains.length} listed chain(s).`,
    `Worked product: ${product} This is the model's claim, not a market price and not a prediction that a token will launch.`,
  ];
}

/**
 * Build the whole board: watchlist first (in watchlist order), then every other
 * eligible pre-token protocol (in snapshot order). Requires at least 100 rows,
 * ranks 1..N by descending implied value, and refuses a flat board.
 */
export function montarLinhas(snapshot: Snapshot): Linha[] {
  const porSlug = new Map<string, Protocolo>();
  for (const p of snapshot.protocols) porSlug.set(p.slug, p);

  const escolhidos = new Map<string, Protocolo>();
  const faltando: string[] = [];
  for (const slug of snapshot.watchlist) {
    const p = porSlug.get(slug);
    if (!p) {
      faltando.push(slug);
      continue;
    }
    escolhidos.set(slug, p);
  }
  if (faltando.length) {
    throw new Error(`Watchlist slugs missing from snapshot: ${faltando.join(", ")}`);
  }

  for (const p of snapshot.protocols) {
    if (!escolhidos.has(p.slug) && candidatoPreToken(p)) escolhidos.set(p.slug, p);
  }

  if (escolhidos.size < 100) {
    throw new Error(`Only ${escolhidos.size} eligible rows; the gate needs at least 100.`);
  }

  const comps = montarComparaveis(snapshot);
  const watch = new Set(snapshot.watchlist);
  const asOf = snapshot.as_of;

  const base: Linha[] = [...escolhidos.values()].map((p) => {
    const factors = fatoresDe(p, asOf, comps);
    const implied = valorImplicitoUsd(p, factors);
    const farm = planoFarm(p, familiaDe(p.category), implied);
    return {
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: implied,
      farm_steps: passosFarm(p, asOf, factors, implied, farm),
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      on_watchlist: watch.has(p.slug),
      records_a_token: recordsAToken(p),
      factors,
      farm,
      why: porques(p, factors, implied),
    };
  });

  // Order: value first, then TVL, then slug. The slug tie-break compares code
  // units rather than using localeCompare, so row order is identical on every
  // machine and locale — two runs can never disagree on a tie.
  base.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });

  // Ranks 1..N. Values must never rise as rank ascends; if rounding ever
  // inverted a pair, trim the later value down to the earlier one.
  for (let i = 0; i < base.length; i++) {
    if (i > 0 && base[i].implied_value_usd > base[i - 1].implied_value_usd) {
      base[i].implied_value_usd = base[i - 1].implied_value_usd;
    }
    base[i].rank = i + 1;
  }

  const valores = new Set(base.map((r) => r.implied_value_usd));
  if (base.length >= 2 && valores.size === 1) {
    throw new Error("Board would be flat: every row has the same implied value.");
  }
  return base;
}
