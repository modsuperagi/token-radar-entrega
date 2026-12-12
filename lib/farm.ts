// Why this file exists: a ranked value alone does not tell a reader what the
// first hands-on step would actually cost. This module takes the snapshot's
// own fields (listed chains, TVL) plus the model's implied value and turns
// them into a plain, text-only estimate: the cheapest chain to try, how many
// transactions a category-typical flow needs, the fee range those transactions
// fall in, the desk time involved, and what an illustrative user share would
// look like on a $1,000 position. Chain fee classes and category families are
// taxonomies, never lists of protocol names, so this stays honest when the
// snapshot changes. Every number produced here is an illustration; it is not
// investment advice and it is not a promise that any token will launch.

/** The four fee classes a listed chain can fall into (a taxonomy of chains). */
export type FeeTier = "ethereum-l1" | "bitcoin" | "solana-class" | "low-fee";

/**
 * Typical per-transaction fee ranges in USD for each chain class. These are
 * stated assumptions, surfaced as such on the dashboard — not measured quotes.
 */
export const GAS_USD: Record<FeeTier, [number, number]> = {
  "ethereum-l1": [2, 40],
  bitcoin: [1, 10],
  "solana-class": [0.001, 0.05],
  "low-fee": [0.01, 0.5],
};

/** Chains whose transactions are routinely a fraction of a cent. */
const CHEAP_FAST_CHAINS = new Set([
  "Solana",
  "Sui",
  "Aptos",
  "Stellar",
  "Algorand",
  "Ripple",
  "Tron",
  "Hyperliquid L1",
]);

/** Map one chain name from the snapshot onto its fee class. */
export function tierDe(chain: string): FeeTier {
  if (chain === "Ethereum") return "ethereum-l1";
  if (chain === "Bitcoin") return "bitcoin";
  if (CHEAP_FAST_CHAINS.has(chain)) return "solana-class";
  return "low-fee";
}

// Stated assumptions behind the farm illustration, shown on the dashboard.
/** Share of the implied value assumed to reach users who farm before launch. */
export const USER_SHARE = 0.05;
/** Judgement window over which the reader would track and act. */
export const WINDOW_WEEKS = 12;
/** Weekly monitoring, in hours, folded into the time estimate. */
export const CHECK_HOURS_PER_WEEK = 0.25;
/** Reference position used for the per-$1k illustration. */
export const EXAMPLE_DEPOSIT_USD = 1000;

/** A category-typical transaction flow: count, description, setup hours. */
type CategoryFlow = {
  txs: number;
  actions: string;
  setup: [number, number];
};

// Transaction count and desk time by category family. Families group whole
// categories ("Lending" and "CDP" share "credit"); they are not protocol names.
const FLOWS: Record<string, CategoryFlow> = {
  credit: { txs: 4, actions: "approve, supply, (optional borrow), withdraw", setup: [2, 3.5] },
  trading: { txs: 4, actions: "approve two assets, add liquidity, remove liquidity", setup: [2, 3.5] },
  yield: { txs: 3, actions: "approve, deposit into the vault, withdraw", setup: [1.75, 3] },
  "real-world": { txs: 3, actions: "approve, subscribe, redeem (after the issuer's own KYC)", setup: [3, 8] },
  bitcoin: { txs: 3, actions: "bridge or deposit BTC, hold the receipt, redeem", setup: [2, 3.5] },
  infra: { txs: 3, actions: "bridge in, make a first deposit or stake, bridge out", setup: [2, 3.5] },
  products: { txs: 3, actions: "approve, mint or deposit, redeem", setup: [1.75, 3] },
  "bridge-other": { txs: 3, actions: "approve, bridge out, bridge back", setup: [1.5, 2.5] },
  global: { txs: 3, actions: "approve, deposit, withdraw", setup: [1.75, 3] },
};

/** The full, text-only farm estimate attached to one board row. */
export type FarmPlan = {
  chain: string;
  gas_tier: FeeTier;
  txs: number;
  actions: string;
  gas_low_usd: number;
  gas_high_usd: number;
  hours_low: number;
  hours_high: number;
  window_weeks: number;
  /** Illustrative user share for a $1,000 position (not a quotation). */
  reward_per_1k_usd: number;
  /** reward_per_1k_usd minus the midpoint of the whole plan's fee range. */
  net_per_1k_usd: number;
  /** Position size where the illustrative reward equals mid plan fees. */
  breakeven_deposit_usd: number | null;
};

/** Round to cents, matching how every figure is displayed. */
function cents(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Pick the listed chain with the lowest midpoint fee (snapshot order breaks
 * ties), then price a category-typical flow on it. All inputs come from the
 * snapshot and the model; nothing here reads a protocol's name.
 */
export function planoFarm(
  p: { chains: string[]; tvl_usd: number },
  family: string,
  implied: number,
): FarmPlan {
  const chains = (p.chains ?? []).filter(Boolean);

  let chain = chains[0] ?? "unknown";
  let tier: FeeTier = chains.length ? tierDe(chain) : "low-fee";
  let cheapest = Infinity;
  for (const c of chains) {
    const t = tierDe(c);
    const mid = (GAS_USD[t][0] + GAS_USD[t][1]) / 2;
    if (mid < cheapest) {
      cheapest = mid;
      chain = c;
      tier = t;
    }
  }

  const flow = FLOWS[family] ?? FLOWS.global;
  // Recurring claim/compound every fourth week of the window.
  const txs = flow.txs + Math.floor(WINDOW_WEEKS / 4);

  const [feeLow, feeHigh] = GAS_USD[tier];
  const gasLow = cents(txs * feeLow);
  const gasHigh = cents(txs * feeHigh);

  const monitorHours = WINDOW_WEEKS * CHECK_HOURS_PER_WEEK;
  const tvl = Math.max(1, p.tvl_usd);
  const rewardPerDollar = (implied * USER_SHARE) / (tvl + EXAMPLE_DEPOSIT_USD);
  const reward1k = cents(rewardPerDollar * EXAMPLE_DEPOSIT_USD);
  const gasMid = (gasLow + gasHigh) / 2;
  const breakeven = rewardPerDollar > 0 ? Math.ceil(gasMid / rewardPerDollar) : null;

  return {
    chain,
    gas_tier: tier,
    txs,
    actions: flow.actions,
    gas_low_usd: gasLow,
    gas_high_usd: gasHigh,
    hours_low: cents(flow.setup[0] + monitorHours),
    hours_high: cents(flow.setup[1] + monitorHours),
    window_weeks: WINDOW_WEEKS,
    reward_per_1k_usd: reward1k,
    net_per_1k_usd: cents(reward1k - gasMid),
    breakeven_deposit_usd: breakeven,
  };
}

/** Format a dollar amount for the step text: cents below $1, whole dollars above. */
function dollars(n: number): string {
  if (n < 1) return "$" + n.toFixed(2);
  return "$" + Math.round(n).toLocaleString("en-US");
}

/** The "Farm math for …" step appended to a row's plan. */
export function passoEconomia(name: string, f: FarmPlan): string {
  const be = f.breakeven_deposit_usd == null ? "n/a" : dollars(f.breakeven_deposit_usd);
  return (
    `Farm math for ${name}: use ${f.chain} (cheapest listed chain), about ${f.txs} transactions (${f.actions}, plus a claim every four weeks), ` +
    `fees ${dollars(f.gas_low_usd)} to ${dollars(f.gas_high_usd)} in total, ${f.hours_low} to ${f.hours_high} hours over ${f.window_weeks} weeks. ` +
    `If ${Math.round(USER_SHARE * 100)}% of the implied value went to users pro rata to TVL, a $1,000 position would map to about ${dollars(f.reward_per_1k_usd)}; mid fees break even at a ${be} position. Illustration, not a promise.`
  );
}
