// Farm economics for each board row, derived only from snapshot fields
// (TVL, chains, category, implied value) plus a few stated assumptions.
// No protocol-name list. Every number here is an illustration, never advice.

export type GasTier = "ethereum-l1" | "bitcoin" | "solana-class" | "low-fee";

// Per-transaction fee ranges in USD, by chain class. These are assumptions,
// stated on the dashboard. Chain classes are a taxonomy of chains, not protocols.
export const GAS_USD: Record<GasTier, [number, number]> = {
  "ethereum-l1": [2, 40],
  bitcoin: [1, 10],
  "solana-class": [0.001, 0.05],
  "low-fee": [0.01, 0.5],
};

const SOLANA_CLASS = new Set(["Solana", "Sui", "Aptos", "Stellar", "Algorand", "Ripple", "Tron", "Hyperliquid L1"]);

export function tierDe(chain: string): GasTier {
  if (chain === "Ethereum") return "ethereum-l1";
  if (chain === "Bitcoin") return "bitcoin";
  if (SOLANA_CLASS.has(chain)) return "solana-class";
  return "low-fee";
}

// Share of the implied value assumed to go to users who farm before launch.
export const USER_SHARE = 0.05;
// Illustrative window and weekly check.
export const WINDOW_WEEKS = 12;
export const CHECK_HOURS_PER_WEEK = 0.25;
export const EXAMPLE_DEPOSIT_USD = 1000;

type Receita = { txs: number; actions: string; setup: [number, number] };

// Transactions and desk time by category family (a taxonomy, not names).
const RECEITA: Record<string, Receita> = {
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

export type Farm = {
  chain: string;
  gas_tier: GasTier;
  txs: number;
  actions: string;
  gas_low_usd: number;
  gas_high_usd: number;
  hours_low: number;
  hours_high: number;
  window_weeks: number;
  reward_per_1k_usd: number; // illustrative user share for a $1,000 position
  net_per_1k_usd: number; // reward_per_1k minus mid gas
  breakeven_deposit_usd: number | null; // deposit where mid gas equals the illustrative reward
};

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function planoFarm(
  p: { chains: string[]; tvl_usd: number },
  family: string,
  implied: number,
): Farm {
  const chains = (p.chains ?? []).filter(Boolean);
  // Cheapest listed chain by the mid of its fee range; ties keep snapshot order.
  let chain = chains[0] ?? "unknown";
  let tier: GasTier = chains.length ? tierDe(chain) : "low-fee";
  let best = Infinity;
  for (const c of chains) {
    const t = tierDe(c);
    const mid = (GAS_USD[t][0] + GAS_USD[t][1]) / 2;
    if (mid < best) {
      best = mid;
      chain = c;
      tier = t;
    }
  }
  const rec = RECEITA[family] ?? RECEITA.global;
  // One extra claim/compound transaction per four weeks of the window.
  const txs = rec.txs + Math.floor(WINDOW_WEEKS / 4);
  const [gl, gh] = GAS_USD[tier];
  const gasLow = r2(txs * gl);
  const gasHigh = r2(txs * gh);
  const monitor = WINDOW_WEEKS * CHECK_HOURS_PER_WEEK;
  const tvl = Math.max(1, p.tvl_usd);
  const rewardPerDollar = (implied * USER_SHARE) / (tvl + EXAMPLE_DEPOSIT_USD);
  const reward1k = r2(rewardPerDollar * EXAMPLE_DEPOSIT_USD);
  const gasMid = (gasLow + gasHigh) / 2;
  const breakeven = rewardPerDollar > 0 ? Math.ceil(gasMid / rewardPerDollar) : null;
  return {
    chain,
    gas_tier: tier,
    txs,
    actions: rec.actions,
    gas_low_usd: gasLow,
    gas_high_usd: gasHigh,
    hours_low: r2(rec.setup[0] + monitor),
    hours_high: r2(rec.setup[1] + monitor),
    window_weeks: WINDOW_WEEKS,
    reward_per_1k_usd: reward1k,
    net_per_1k_usd: r2(reward1k - gasMid),
    breakeven_deposit_usd: breakeven,
  };
}

function usd(n: number): string {
  if (n < 1) return "$" + n.toFixed(2);
  return "$" + Math.round(n).toLocaleString("en-US");
}

export function passoEconomia(name: string, f: Farm): string {
  const be = f.breakeven_deposit_usd == null ? "n/a" : usd(f.breakeven_deposit_usd);
  return (
    `Farm math for ${name}: use ${f.chain} (cheapest listed chain), about ${f.txs} transactions (${f.actions}, plus a claim every four weeks), ` +
    `fees ${usd(f.gas_low_usd)} to ${usd(f.gas_high_usd)} in total, ${f.hours_low} to ${f.hours_high} hours over ${f.window_weeks} weeks. ` +
    `If ${Math.round(USER_SHARE * 100)}% of the implied value went to users pro rata to TVL, a $1,000 position would map to about ${usd(f.reward_per_1k_usd)}; mid fees break even at a ${be} position. Illustration, not a promise.`
  );
}
