# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/modsuperagi/token-radar-entrega/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/modsuperagi/token-radar-entrega/reward.svg)](https://make.fun/bounty/token-radar-01)

A dashboard that reads a sealed snapshot of protocols tracked by DefiLlama, ranks those that still record no token, and shows a text-only farm plan for each one. It was built for make.fun's "Build the best token launch radar" bounty.

Implied value is this model's claim from the snapshot. It is not a market price and it does not forecast whether or when a token will launch.

## What it does

`main.ts` reads `/input/snapshot.json` (or `--input`), keeps every watchlist protocol, and adds every other protocol that records no token and is not a wrapped, staked or bridge product of a token that already trades, using only the snapshot's own fields and the official exclusion rules. On this snapshot that is 198 rows, with the 40-slug watchlist fully covered.

The implied value is:

```
TVL
  × comparable mcap/TVL of already-tokenized product peers in the snapshot
    (CEX, bridge and liquid-staking categories are left out of the comps)
    (category median when there are at least five comps, otherwise shrunk toward the family or global median)
    (when that peer set is deep enough, the median is blended 50/50 with a median weighted by TVL proximity)
  × a factor from the 7-day TVL change
  × a factor from how long the protocol has run with no recorded token
  × a modest factor from how many chains it is listed on
```

There is no hardcoded list of protocol names. Protocols that already record a token are used only as comparables, never as board rows. The detail view names the peers that entered the multiple and shows the factor product.

## Farm math (per row)

Every row also carries a concrete farm plan with cost and time, derived from the same snapshot fields (`lib/farm.ts`):

- **Chain**: the cheapest chain the protocol lists, by fee class (Ethereum L1, Bitcoin, Solana-class, other low-fee chains). Chain classes are a taxonomy of chains, not of protocols.
- **Transactions**: by category family (for example lending: approve, supply, optional borrow, withdraw), plus one claim every four weeks of a 12-week window.
- **Fees**: transactions × the fee range of that chain class (stated assumption).
- **Time**: desk setup hours by family + 15 minutes a week of monitoring.
- **Per $1k (illustrative)**: if 5% of the implied value went to users pro rata to TVL, what a $1,000 position would map to; **break-even size** is the position where mid fees equal that amount.

The board shows fees and net per $1k as sortable columns, with a "max farm fees" filter; the detail view shows the full farm math. These are illustrations, not advice and not a promise of any airdrop.

## Tests

```sh
npm test
```

## Run it

Needs Node.js 22.18 or later.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node --experimental-strip-types main.ts --input input/snapshot.json
```

Then open `out/dashboard/index.html` in a browser (no network). The official kit layout is:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

The dashboard is static and offline. It sorts and filters by category, chain, watchlist, implied-value range, farm fees and text search, and shows why each value was produced.

To re-run the local recreation of the seven official gate checks:

```sh
node --experimental-strip-types scripts/validar-gate.ts out input/snapshot.json vendor/makefun-board.ts
```

`vendor/makefun-board.ts` is an unchanged copy of the official kit library (sha256 `9ca51b6e5cd84fe46cb0efa61e2ea99365a1fb0e21f2b75e6007f977f0dc326e`).

## License

MIT. See `LICENSE`.
