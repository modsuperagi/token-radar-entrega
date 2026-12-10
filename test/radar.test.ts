// Local tests (node --test). Not part of the graded entry.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { montarLinhas, CATEGORIAS_EXCLUIDAS, type Snapshot } from "../lib/modelo.ts";
import { planoFarm, tierDe, GAS_USD } from "../lib/farm.ts";

const snap = JSON.parse(readFileSync(new URL("../input/snapshot.json", import.meta.url), "utf8")) as Snapshot;
const linhas = montarLinhas(snap);

test("board covers the watchlist with at least 100 ranked rows", () => {
  assert.ok(linhas.length >= 100);
  const slugs = new Set(linhas.map((l) => l.slug));
  for (const w of snap.watchlist) assert.ok(slugs.has(w), w);
  linhas.forEach((l, i) => {
    assert.equal(l.rank, i + 1);
    if (i) assert.ok(l.implied_value_usd <= linhas[i - 1].implied_value_usd);
  });
});

test("farm steps stay within 3-12 steps of 20-600 chars and carry the farm math", () => {
  for (const l of linhas) {
    assert.ok(l.farm_steps.length >= 3 && l.farm_steps.length <= 12, l.slug);
    for (const s of l.farm_steps) assert.ok(s.trim().length >= 20 && s.trim().length <= 600, l.slug);
    assert.ok(l.farm_steps.some((s) => s.startsWith("Farm math for ")), l.slug);
  }
});

test("farm plan picks the cheapest listed chain and has consistent numbers", () => {
  const f = planoFarm({ chains: ["Ethereum", "Base"], tvl_usd: 100_000_000 }, "credit", 40_000_000);
  assert.equal(f.chain, "Base");
  assert.equal(f.gas_tier, "low-fee");
  assert.ok(f.gas_low_usd <= f.gas_high_usd);
  assert.ok(f.hours_low <= f.hours_high);
  assert.ok(f.reward_per_1k_usd > 0);
  const eth = planoFarm({ chains: ["Ethereum"], tvl_usd: 100_000_000 }, "credit", 40_000_000);
  assert.ok(eth.gas_high_usd > f.gas_high_usd);
  assert.ok((eth.breakeven_deposit_usd ?? 0) > (f.breakeven_deposit_usd ?? 0));
  assert.equal(tierDe("Ethereum"), "ethereum-l1");
  assert.ok(GAS_USD["solana-class"][1] < GAS_USD["ethereum-l1"][0]);
});

test("implied value is the factor product, and cited peers are real snapshot protocols", () => {
  const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
  for (const l of linhas) {
    const product = Math.max(
      1,
      Math.round(
        Math.trunc(l.tvl_usd) *
          l.factors.comparable *
          l.factors.growth *
          l.factors.duration *
          l.factors.footprint,
      ),
    );
    assert.equal(l.implied_value_usd, product, l.slug);
    assert.ok(l.why.some((w) => w.includes("×")), l.slug);
    assert.ok(l.factors.cited.length > 0, l.slug);
    for (const c of l.factors.cited) {
      const p = bySlug.get(c.slug);
      assert.ok(p, c.slug);
      assert.equal(p.name, c.name);
      assert.ok(p.category == null || !CATEGORIAS_EXCLUIDAS.has(p.category), c.slug);
    }
  }
});

test("model has no hardcoded protocol names from the snapshot", () => {
  const src = readFileSync(new URL("../lib/modelo.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/farm.ts", import.meta.url), "utf8");
  const hits = snap.protocols.filter((p) => p.name.length > 5 && src.includes(`"${p.name}"`)).map((p) => p.name);
  // Chain names and exchange prefixes are a taxonomy; protocol names must not appear.
  const chains = new Set(snap.protocols.flatMap((p) => p.chains));
  const bad = hits.filter((n) => !chains.has(n) && !/^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/.test(n));
  assert.deepEqual(bad, []);
});
