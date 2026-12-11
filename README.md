# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/StephenK3KKK/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/StephenK3KKK/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Launch Radar ranks the protocols in the sealed DefiLlama snapshot that record no token — and are not a wrapped, staked or bridged product of a token that already trades — by what their launch would be worth, and gives every one a six-step farm plan with amounts and times. The value model is derived from the snapshot itself: implied value = TVL × category multiple (median market-cap / TVL of the trading protocols in the same category) × growth factor (7-day TVL change) × no-token-age factor (how long the protocol has run with no token recorded). The board covers all 40 watchlist protocols plus 158 early pre-token protocols below the $50M floor and 11 versioned-name protocols (209 rows); protocols whose token already trades and pre-token CEX / bridge / liquid-staking products are set aside, never ranked. The dashboard is a static page with no network: sortable and filterable board, a detail view for every protocol, and the model shown for each row.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

Requires Node.js 22.18 or later, standard library only. The run writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`, and is byte-for-byte deterministic: running it twice writes the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=fsg0zfgt&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
