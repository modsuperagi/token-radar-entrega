// Implied-value model for the token-radar board.
// Every input is a field on the sealed snapshot. There is no hardcoded
// list of protocol names. Implied value is this model's claim, never a
// price and never a forecast that a token will launch.

import { planoFarm, passoEconomia, type Farm } from "./farm.ts";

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

export type Snapshot = {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocolo[];
  watchlist: string[];
};

export type Fatores = {
  comparable: number;
  growth: number;
  duration: number;
  footprint: number;
  comps_used: number;
  comps_scope: "category" | "family" | "global" | "blend";
  years_without_token: number | null;
};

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
  farm: Farm;
  why: string[];
};

export const CATEGORIAS_EXCLUIDAS = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);

const PREFIXOS_EXCHANGE = [
  "Binance",
  "Coinbase",
  "Bybit",
  "Kraken",
  "Bitget",
  "OKX",
  "Bitfinex",
  "Gemini",
];

const MARCA_VERSAO = / (V\d+|v\d+|\d+\.\d+)\s*$/;

// Category families are a taxonomy, not a list of protocol names.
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

export function recordsAToken(p: Protocolo): boolean {
  return p.gecko_id != null || p.symbol != null;
}

export function nomeExcluido(nome: string): boolean {
  if (MARCA_VERSAO.test(nome)) return true;
  const low = nome.toLowerCase();
  if (/\bwrapped\b/.test(low) || /\bstaked\b/.test(low) || /\bstaking\b/.test(low)) {
    return true;
  }
  return PREFIXOS_EXCHANGE.some((pre) => nome === pre || nome.startsWith(pre + " ") || nome.startsWith(pre));
}

export function candidatoPreToken(p: Protocolo): boolean {
  if (recordsAToken(p)) return false;
  if (p.category != null && CATEGORIAS_EXCLUIDAS.has(p.category)) return false;
  if (nomeExcluido(p.name)) return false;
  return true;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function median(xs: number[]): number {
  const a = [...xs].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

export function anosSemToken(listedAt: string | null, asOf: string): number | null {
  if (!listedAt) return null;
  const a = Date.parse(listedAt + "T00:00:00Z");
  const b = Date.parse(asOf + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return (b - a) / (365.25 * 24 * 3600 * 1000);
}

export function familiaDe(category: string | null): string {
  if (!category) return "global";
  return FAMILIA[category] ?? "global";
}

export type CompTable = {
  global: number[];
  byCategory: Map<string, number[]>;
  byFamily: Map<string, number[]>;
};

export function montarComparaveis(snapshot: Snapshot): CompTable {
  const byCategory = new Map<string, number[]>();
  const byFamily = new Map<string, number[]>();
  const global: number[] = [];
  for (const p of snapshot.protocols) {
    if (!recordsAToken(p)) continue;
    const tvl = p.tvl_usd;
    const mcap = p.mcap_usd;
    if (!tvl || tvl <= 0 || mcap == null || mcap <= 0) continue;
    const r = mcap / tvl;
    if (r < 0.02 || r > 20) continue;
    const cat = p.category ?? "(none)";
    const fam = familiaDe(p.category);
    global.push(r);
    (byCategory.get(cat) ?? (byCategory.set(cat, []), byCategory.get(cat)!)).push(r);
    (byFamily.get(fam) ?? (byFamily.set(fam, []), byFamily.get(fam)!)).push(r);
  }
  return { global, byCategory, byFamily };
}

export function comparavel(
  category: string | null,
  comps: CompTable,
): { value: number; n: number; scope: Fatores["comps_scope"] } {
  const globalMed = comps.global.length ? median(comps.global) : 0.25;
  const catKey = category ?? "(none)";
  const cat = comps.byCategory.get(catKey) ?? [];
  const fam = comps.byFamily.get(familiaDe(category)) ?? [];
  const famMed = fam.length >= 5 ? median(fam) : globalMed;
  if (cat.length >= 5) {
    return { value: clamp(median(cat), 0.05, 6), n: cat.length, scope: "category" };
  }
  if (cat.length >= 2) {
    const cMed = median(cat);
    const blended = (cat.length * cMed + 5 * famMed) / (cat.length + 5);
    return { value: clamp(blended, 0.05, 6), n: cat.length, scope: "blend" };
  }
  if (fam.length >= 5) {
    return { value: clamp(famMed, 0.05, 6), n: fam.length, scope: "family" };
  }
  return { value: clamp(globalMed, 0.05, 6), n: comps.global.length, scope: "global" };
}

export function fatoresDe(p: Protocolo, asOf: string, comps: CompTable): Fatores {
  const cmp = comparavel(p.category, comps);
  const growthRaw = p.change_7d == null ? 0 : clamp(p.change_7d, -50, 200);
  const growth = 1 + (growthRaw / 100) * 0.4;
  const years = anosSemToken(p.listed_at, asOf);
  const duration = 1 + 0.16 * Math.min(years ?? 0, 7);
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
  };
}

export function valorImplicitoUsd(p: Protocolo, fatores: Fatores): number {
  const tvl = Math.max(0, Math.trunc(p.tvl_usd));
  const bruto = tvl * fatores.comparable * fatores.growth * fatores.duration * fatores.footprint;
  return Math.max(1, Math.round(bruto));
}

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

export function passosFarm(p: Protocolo, asOf: string, fatores: Fatores, implied: number, farm?: Farm): string[] {
  const chains = (p.chains ?? []).filter(Boolean);
  const primary = chains[0] ?? "the snapshot's first listed chain, if any later appears";
  const chainList = chains.length ? chains.slice(0, 6).join(", ") + (chains.length > 6 ? `, plus ${chains.length - 6} more` : "") : "no chain named in the snapshot";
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

export function porques(p: Protocolo, fatores: Fatores, implied: number): string[] {
  const chg = p.change_7d == null ? "not reported (factor 1.00)" : `${p.change_7d.toFixed(2)}%`;
  const years =
    fatores.years_without_token == null
      ? "unknown listing date (duration factor uses 0 years)"
      : `${fatores.years_without_token.toFixed(2)} years without a recorded token`;
  return [
    `Start from TVL $${Math.trunc(p.tvl_usd).toLocaleString("en-US")} as of the sealed snapshot.`,
    `Apply a comparable mcap/TVL multiple of ${fatores.comparable.toFixed(3)} from ${fatores.comps_used} already-tokenized snapshot peers (${fatores.comps_scope} scope), shrunk toward the family or global median when a category has few comps.`,
    `Adjust for 7-day TVL change ${chg} with factor ${fatores.growth.toFixed(3)} (clamped change, 0.4 weight).`,
    `Adjust for how long the protocol has run with no recorded token: ${years}, factor ${fatores.duration.toFixed(3)} (0.16 per year, capped at 7).`,
    `Apply a modest chain-footprint factor ${fatores.footprint.toFixed(3)} from ${p.chains.length} listed chain(s).`,
    `Resulting implied value: $${implied.toLocaleString("en-US")}. This is the model's claim, not a market price and not a prediction that a token will launch.`,
  ];
}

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

  base.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
    return a.slug.localeCompare(b.slug);
  });

  // Ranks 1..N. Values must not rise as rank ascends. If rounding ever inverted a pair, trim.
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
