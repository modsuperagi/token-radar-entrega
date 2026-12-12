# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/modsuperagi/token-radar-entrega/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/modsuperagi/token-radar-entrega/reward.svg)](https://make.fun/bounty/token-radar-01)

A dashboard that reads a sealed snapshot of protocols tracked by DefiLlama, ranks the ones that still record no token, and attaches a text-only farm plan to each. Built for make.fun's "Build the best token launch radar" bounty.

> Implied value is this model's claim from the snapshot. It is not a market price, and it does not forecast whether or when a token will launch. Farm figures are illustrations, not advice.

## What it does

`main.ts` reads `/input/snapshot.json` (or a path given with `--input`) and selects every row in two passes:

1. **Watchlist first.** Every slug in the snapshot's watchlist is kept, in watchlist order.
2. **Eligible additions.** Every other protocol is kept when it records no token and is not a derivative of an existing one — wrapped/staked names, versioned product names, and exchange-branded names are excluded, as are CEX, bridge and liquid-staking categories.

On this snapshot that yields 198 rows with the full 40-slug watchlist covered. Protocols that already record a token are never board rows; they appear only as comparables.

## How the implied value is built

```
TVL
  × comparable mcap/TVL of already-tokenized snapshot peers
      CEX, bridge and liquid-staking categories are left out of the comps
      category median when there are ≥ 5 comps, else shrunk toward the family or global median
      when the peer set is deep enough, blended 50/50 with a TVL-proximity-weighted median
  × growth factor from the 7-day TVL change
  × duration factor from years with no recorded token
  × a modest chain-footprint factor
```

There is no hardcoded list of protocol names. The detail panel names the exact peers that entered the multiple and shows the factor product, so a reader can audit any row.

## Farm math (per row)

Each row's farm plan comes from the same snapshot fields plus a few stated assumptions (`lib/farm.ts`):

| Field | How it is derived |
| --- | --- |
| **Chain** | The cheapest listed chain by fee class (Ethereum L1, Bitcoin, Solana-class, other low-fee chains). Chain classes are a taxonomy, not a protocol list. |
| **Transactions** | By category family (e.g. lending: approve, supply, optional borrow, withdraw), plus one claim every four weeks of a 12-week window. |
| **Fees** | Transactions × the stated fee range of that chain class. |
| **Time** | Desk setup hours by family + 15 minutes a week of monitoring. |
| **Per $1k (illustrative)** | If 5% of the implied value went to users pro rata to TVL, what a $1,000 position would map to. |
| **Break-even size** | The position where midpoint fees equal that illustrative reward. |

The board exposes fees and net-per-$1k as sortable columns and a "max farm fees" filter; the detail view shows the whole calculation. None of it is a promise of an airdrop.

## Dashboard

The page is static and fully offline. It filters by text, category, chain, implied-value range, watchlist membership and maximum farm fee, and sorts by any column. Clicking a row opens its detail panel: why it ranks where it does, the farm math, and the plain-text farm plan.

`main.ts` copies `dashboard/` into the output and writes the full dataset to `zdata.js`, which the page reads as a plain script.

## Run it

Needs Node.js 22.18 or later.

```sh
# Repo layout
npm run radar      # node --experimental-strip-types main.ts --input input/snapshot.json

# Official kit layout
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Then open `out/dashboard/index.html` in a browser. No network access is required.

## Checks

```sh
npm test           # five model and farm-logic checks (node --test)
npm run gate       # local replay of the seven published gate checks
```

`npm run gate` runs `scripts/validar-gate.ts`, a non-networked recreation of the bounty's seven rules: dashboard files, board shape, sort order, watchlist coverage, farm steps, screenshots, and a byte-for-byte dossier match against the vendor library.

`vendor/makefun-board.ts` is an unchanged copy of the official kit library (sha256 `9ca51b6e5cd84fe46cb0efa61e2ea99365a1fb0e21f2b75e6007f977f0dc326e`). It builds `dossier.json` from `dashboard/` and `screenshots/`.

## Layout

```
main.ts                  entrypoint: read snapshot, build board, write output
lib/modelo.ts            implied-value model and board assembly
lib/farm.ts              per-row farm economics
dashboard/               static page (index.html, app.js, app.css)
scripts/validar-gate.ts  local recreation of the published gate checks
scripts/capturas.mjs     optional headless screenshots (dev tool, not graded)
test/radar.test.ts       model and farm-logic tests
vendor/makefun-board.ts  official dossier library, unchanged
```

## License

MIT. See `LICENSE`.
