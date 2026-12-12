// Why this file exists: the board's numbers are only worth publishing if a
// stranger can re-derive them. These five checks are that proof, run locally
// with `node --test` (they are not part of the graded entry). Each check pins
// one promise the README makes:
//
//   1. the board is big enough, ranks are contiguous, and values never rise;
//   2. every farm plan stays readable and carries its own cost math;
//   3. the cheapest-chain and fee-tier logic behaves as documented;
//   4. each implied value is literally the product of its printed factors,
//      and every cited peer is a real snapshot protocol;
//   5. no protocol name is hardcoded into the model source.
//
// The last one is a guard against the model quietly becoming a curated list.
// Together they mean a change in outputs is a change in the snapshot, not in
// a hidden constant.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { montarLinhas, CATEGORIAS_EXCLUIDAS, type Snapshot } from "../lib/modelo.ts";
import { planoFarm, tierDe, GAS_USD } from "../lib/farm.ts";

// Load and build once; every test reads the same immutable board.
const snapshot = JSON.parse(
  readFileSync(new URL("../input/snapshot.json", import.meta.url), "utf8"),
) as Snapshot;
const linhas = montarLinhas(snapshot);

/** Read a source file relative to this test file. */
function fonte(nome: string): string {
  return readFileSync(new URL(nome, import.meta.url), "utf8");
}

test("board covers the watchlist with at least 100 ranked rows", () => {
  assert.ok(linhas.length >= 100, `only ${linhas.length} rows`);

  const noBoard = new Set(linhas.map((l) => l.slug));
  for (const slug of snapshot.watchlist) {
    assert.ok(noBoard.has(slug), `watchlist slug missing from board: ${slug}`);
  }

  linhas.forEach((linha, i) => {
    assert.equal(linha.rank, i + 1, `rank ${linha.rank} at index ${i} (${linha.slug})`);
    if (i > 0) {
      assert.ok(
        linha.implied_value_usd <= linhas[i - 1].implied_value_usd,
        `value rose from ${linhas[i - 1].slug} to ${linha.slug}`,
      );
    }
  });
});

test("farm steps stay within 3-12 steps of 20-600 chars and carry the farm math", () => {
  for (const l of linhas) {
    assert.ok(l.farm_steps.length >= 3 && l.farm_steps.length <= 12, `${l.slug}: ${l.farm_steps.length} steps`);
    for (const passo of l.farm_steps) {
      const n = passo.trim().length;
      assert.ok(n >= 20 && n <= 600, `${l.slug}: step is ${n} chars`);
    }
    assert.ok(
      l.farm_steps.some((s) => s.startsWith("Farm math for ")),
      `${l.slug}: no "Farm math for" step`,
    );
  }
});

test("farm plan picks the cheapest listed chain and has consistent numbers", () => {
  const cheap = planoFarm({ chains: ["Ethereum", "Base"], tvl_usd: 100_000_000 }, "credit", 40_000_000);
  assert.equal(cheap.chain, "Base");
  assert.equal(cheap.gas_tier, "low-fee");
  assert.ok(cheap.gas_low_usd <= cheap.gas_high_usd);
  assert.ok(cheap.hours_low <= cheap.hours_high);
  assert.ok(cheap.reward_per_1k_usd > 0);

  // Ethereum-only should cost more and need a larger position to break even.
  const ethOnly = planoFarm({ chains: ["Ethereum"], tvl_usd: 100_000_000 }, "credit", 40_000_000);
  assert.ok(ethOnly.gas_high_usd > cheap.gas_high_usd);
  assert.ok((ethOnly.breakeven_deposit_usd ?? 0) > (cheap.breakeven_deposit_usd ?? 0));

  assert.equal(tierDe("Ethereum"), "ethereum-l1");
  assert.ok(
    GAS_USD["solana-class"][1] < GAS_USD["ethereum-l1"][0],
    "solana-class top fee should sit below the ethereum-l1 floor",
  );
});

test("implied value is the factor product, and cited peers are real snapshot protocols", () => {
  const porSlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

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
    assert.equal(l.implied_value_usd, product, `${l.slug}: product mismatch`);
    assert.ok(l.why.some((w) => w.includes("×")), `${l.slug}: no worked product line`);
    assert.ok(l.factors.cited.length > 0, `${l.slug}: no cited peers`);

    for (const citado of l.factors.cited) {
      const peer = porSlug.get(citado.slug);
      assert.ok(peer, `${l.slug}: cited ${citado.slug} is not in the snapshot`);
      assert.equal(peer.name, citado.name, `${l.slug}: cited name drift for ${citado.slug}`);
      assert.ok(
        peer.category == null || !CATEGORIAS_EXCLUIDAS.has(peer.category),
        `${l.slug}: cited ${citado.slug} from an excluded category`,
      );
    }
  }
});

test("model has no hardcoded protocol names from the snapshot", () => {
  const source = fonte("../lib/modelo.ts") + fonte("../lib/farm.ts");

  // Chain names and exchange prefixes are still a taxonomy, so allow those.
  const chains = new Set(snapshot.protocols.flatMap((p) => p.chains));
  const allowedPrefix = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;

  const found = snapshot.protocols
    .filter((p) => p.name.length > 5 && source.includes(`"${p.name}"`))
    .map((p) => p.name)
    .filter((name) => !chains.has(name) && !allowedPrefix.test(name));

  assert.deepEqual(found, [], `protocol names leaked into the model: ${found.join(", ")}`);
});
