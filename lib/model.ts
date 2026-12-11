// Token Launch Radar — value model and farm-plan generator.
//
// Reads the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist) and
// derives, from the snapshot's own figures only, a ranked board of the protocols
// that record no token and are not a wrapped, staked or bridged product of a
// token that already trades. No protocol name is hardcoded anywhere in this
// file: every rank comes out of the numbers below.
//
// The model, in one line per protocol:
//
//   implied = TVL x category multiple x growth factor x no-token-age factor
//
//   category multiple — the median market-cap / TVL ratio of the protocols
//     in the same DefiLlama category whose token already trades (overall
//     median when a category has fewer than 3 trading comparables), clamped
//     to [0.02, 3.00]. A launch is priced the way the market already prices
//     live tokens of the same kind of business.
//   growth factor — from the protocol's own 7-day TVL change, clamped to
//     [-30%, +100%]: 1 + change / 200, so a fast grower earns up to 1.50x
//     and a sharp shrinker pays down to 0.85x. Missing change counts as 1.00.
//   no-token-age factor — from listed_at to the snapshot's as_of date:
//     1 + 0.25 x min(days, 1460) / 1460, so a protocol that has run up to
//     four years with no token recorded earns up to 1.25x. Missing
//     listed_at counts as 1.00.
//
// The board separates the two populations cleanly: protocols whose token
// already trades (416 of them) and the pre-token protocols that are a CEX,
// a bridge, a liquid-staking product or an exchange/wrapped product (133)
// are set aside and never ranked. What is ranked is the 209-protocol
// eligible universe: the 40 watchlist protocols, 158 early pre-token
// protocols below the $50M floor, and 11 versioned-name protocols, which
// are ranked but flagged "versioned" so a reader can see the house left
// them off its watchlist.

export interface Protocol {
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
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export type Tier = 'watchlist' | 'early' | 'versioned';

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  days_no_token: number | null;
  tier: Tier;
  multiple: number;
  growth_factor: number;
  age_factor: number;
}

export interface RadarMeta {
  as_of: string;
  floor_usd: number;
  protocols_total: number;
  watchlist_total: number;
  board_rows: number;
  watchlist_rows: number;
  early_rows: number;
  versioned_rows: number;
  set_aside_pretoken: number;
  set_aside_trading: number;
  overall_multiple: number;
  total_implied_usd: number;
  top_implied_usd: number;
}

export interface Radar {
  meta: RadarMeta;
  rows: BoardRow[];
}

/** Parse the snapshot file. Throws on malformed JSON or a missing shape. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!raw || typeof raw !== 'object') throw new Error('snapshot is not an object');
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot is missing protocols[] or watchlist[]');
  }
  if (typeof raw.as_of !== 'string' || typeof raw.floor_usd !== 'number') {
    throw new Error('snapshot is missing as_of or floor_usd');
  }
  return raw;
}

/** Median of a non-empty list of numbers. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Clamp a number into [lo, hi]. */
export function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

const DAY_MS = 86_400_000;

/** Whole days between two YYYY-MM-DD dates (b minus a). Null when either is missing. */
export function daysBetween(a: string | null, b: string): number | null {
  if (a === null) return null;
  const start = Date.parse(`${a}T00:00:00Z`);
  const end = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

// ---------------------------------------------------------------- eligibility

/** Categories the house rule treats as a wrapped / staked / bridged product. */
export const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIXES = [
  'Binance',
  'Coinbase',
  'Bybit',
  'Kraken',
  'Bitget',
  'OKX',
  'Bitfinex',
  'Gemini',
];

const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A protocol records no token when both the CoinGecko id and the ticker are null. */
export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/**
 * True when a pre-token protocol is a plausible launch of its own: not a CEX,
 * bridge or liquid-staking product, not a wrapped/staked product by name, and
 * not named after an exchange. Versioned names pass here and are flagged
 * separately, because a "V2" is still a protocol of its own.
 */
export function isEligible(p: Protocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix))) return false;
  return true;
}

export function tierOf(p: Protocol, watchlist: ReadonlySet<string>): Tier {
  if (watchlist.has(p.slug)) return 'watchlist';
  if (VERSION_SUFFIX.test(p.name)) return 'versioned';
  return 'early';
}

// ---------------------------------------------------------------- value model

export interface Multiples {
  byCategory: Map<string, number>;
  overall: number;
}

/**
 * Comparable multiples from the snapshot itself: for every category, the
 * median market-cap / TVL ratio of the protocols in it whose token already
 * trades. Categories with fewer than 3 trading comparables fall back to the
 * overall median. Every multiple is clamped to [0.02, 3.00].
 */
export function computeMultiples(protocols: Protocol[]): Multiples {
  const trading = protocols.filter((p) => p.mcap_usd !== null && p.tvl_usd > 0);
  const overall = median(trading.map((p) => p.mcap_usd! / p.tvl_usd));
  const byCategory = new Map<string, number>();
  const cats = new Set(trading.map((p) => p.category ?? 'Uncategorized'));
  for (const cat of cats) {
    const ratios = trading
      .filter((p) => (p.category ?? 'Uncategorized') === cat)
      .map((p) => p.mcap_usd! / p.tvl_usd);
    const value = ratios.length >= 3 ? median(ratios) : overall;
    byCategory.set(cat, clamp(value, 0.02, 3.0));
  }
  return { byCategory, overall: clamp(overall, 0.02, 3.0) };
}

export function multipleFor(p: Protocol, multiples: Multiples): number {
  return multiples.byCategory.get(p.category ?? 'Uncategorized') ?? multiples.overall;
}

/** Growth factor from the protocol's own 7-day TVL change. */
export function growthFactor(p: Protocol): number {
  if (p.change_7d === null) return 1;
  return 1 + clamp(p.change_7d, -30, 100) / 200;
}

/** No-token-age factor from listed_at to the snapshot date. */
export function ageFactor(days: number | null): number {
  if (days === null) return 1;
  return 1 + 0.25 * (Math.min(days, 1460) / 1460);
}

/** The implied value of a launch, in whole dollars, from the snapshot's figures. */
export function impliedValue(
  p: Protocol,
  multiples: Multiples,
  asOf: string,
): { value: number; multiple: number; growth: number; age: number; days: number | null } {
  const multiple = multipleFor(p, multiples);
  const growth = growthFactor(p);
  const days = daysBetween(p.listed_at, asOf);
  const age = ageFactor(days);
  const value = Math.max(1, Math.round(p.tvl_usd * multiple * growth * age));
  return { value, multiple, growth, age, days };
}

// ---------------------------------------------------------------- farm plans

/** Dollar sizes for the farm plan, picked from the protocol's TVL tier. */
export function planAmounts(tvlUsd: number): { core: string; second: string; small: string } {
  if (tvlUsd >= 1_000_000_000) return { core: '$1,000', second: '$300', small: '$100' };
  if (tvlUsd >= 100_000_000) return { core: '$500', second: '$150', small: '$50' };
  if (tvlUsd >= 50_000_000) return { core: '$250', second: '$100', small: '$25' };
  return { core: '$100', second: '$50', small: '$20' };
}

interface Playbook {
  core: string;
  second: string;
}

/**
 * What "using" a protocol means, by DefiLlama category. Each entry names the
 * protocol's own core action twice (a main action and a second feature), so a
 * plan is never a slogan: it says what to click, how much to put in and how
 * long it takes. Categories not listed here fall back to the generic playbook.
 */
const PLAYBOOKS: Record<string, Playbook> = {
  'Risk Curators': {
    core: 'Deposit {core} of USDC into a {name} curated vault on {chain} (gas about $0.50–$3, 10 minutes) and leave it allocated for at least 30 days.',
    second: 'Allocate {second} to a second vault with a different curator strategy inside {name} (10 minutes), so the wallet shows breadth across its vaults.',
  },
  'Onchain Capital Allocator': {
    core: 'Allocate {core} of USDC to a {name} allocation vault on {chain} (gas about $0.50–$3, 10 minutes) and keep the allocation live for at least 30 days.',
    second: 'Move {second} into a second allocation strategy on {name} (10 minutes) to show activity across more than one of its vaults.',
  },
  Dexs: {
    core: 'Swap {core} of USDC for another asset on {name} on {chain} (fee about 0.3% plus $0.50–$3 gas, 5 minutes), using a limit order if the app offers one.',
    second: 'Add {second} as liquidity to the most active pool on {name} (10 minutes) and leave it in for at least 30 days instead of pulling it out the same day.',
  },
  Lending: {
    core: 'Supply {core} of USDC to {name} on {chain} as collateral (gas about $0.50–$3, 5 minutes) and leave the deposit untouched for at least 30 days.',
    second: 'Borrow {second} against the deposit, hold the loan for a week, then repay it in full (interest about $0.30–$2 for the week, 10 minutes).',
  },
  Yield: {
    core: 'Deposit {core} of USDC into the highest-TVL yield vault on {name} on {chain} (gas about $0.50–$3, 10 minutes) and let it compound for at least 30 days.',
    second: 'Deposit {second} into a second vault on {name} with a different underlying asset (10 minutes) so the wallet is spread across its strategies.',
  },
  'Yield Aggregator': {
    core: 'Deposit {core} of USDC into the top vault {name} routes to on {chain} (gas about $0.50–$3, 10 minutes) and leave it compounding for at least 30 days.',
    second: 'Route {second} through a second strategy on {name} (10 minutes) to show use of more than one of its aggregated vaults.',
  },
  RWA: {
    core: 'Buy or mint {core} of the tokenized real-world asset {name} offers on {chain} (fee about 0.1–0.5% plus $0.50–$3 gas, 15 minutes) and hold it for at least 30 days.',
    second: 'Use {second} to try a second RWA product on {name}, such as a different tenor or issuer (15 minutes), so the wallet is not a single-product holder.',
  },
  Derivatives: {
    core: 'Open a small {core} perpetual position on {name} on {chain} with low leverage (2x or less, fee about 0.05–0.1% plus $0.50–$3 gas, 10 minutes) and close it after a day.',
    second: 'Place a second {second} trade on a different market on {name} a week later (10 minutes) instead of churning the same pair every hour.',
  },
  CDP: {
    core: 'Lock {core} of collateral in {name} on {chain} and mint stablecoins against it at a safe ratio under 50% (gas about $0.50–$3, 10 minutes).',
    second: 'Repay {second} of the minted debt after a week and mint again (interest about $0.30–$2, 10 minutes) to exercise the full borrow-and-repay loop.',
  },
  'CDP Manager': {
    core: 'Lock {core} of collateral in {name} on {chain} and mint stablecoins at a safe ratio under 50% (gas about $0.50–$3, 10 minutes).',
    second: 'Adjust the position once with {second} of extra collateral or a partial repayment (10 minutes) to show active management, not a set-and-forget deposit.',
  },
  'Basis Trading': {
    core: 'Deposit {core} of USDC into the basis-trading vault on {name} on {chain} (gas about $0.50–$3, 10 minutes) and keep it in for at least 30 days.',
    second: 'Add {second} to a second basis vault on {name} a week later (10 minutes) so the wallet holds more than one of its strategies.',
  },
  'Staking Pool': {
    core: 'Stake {core} of the supported asset in the {name} pool on {chain} (gas about $0.50–$3, 10 minutes) and leave it staked for at least 30 days.',
    second: 'Unstake and re-stake {second} once after two weeks (gas about $1–$4, 10 minutes) to show a real staking lifecycle, not a single deposit.',
  },
  'Liquidity Manager': {
    core: 'Deposit {core} of USDC into a managed liquidity position on {name} on {chain} (gas about $0.50–$3, 10 minutes) and leave it managed for at least 30 days.',
    second: 'Open a second {second} managed position in a different pool on {name} (10 minutes) to spread across its ranges.',
  },
  'Leveraged Farming': {
    core: 'Open a small leveraged farming position of {core} on {name} on {chain} at 2x leverage or less (gas about $0.50–$3, 15 minutes) and monitor it daily for a week.',
    second: 'Close the position after a week, take the yield, and open a {second} position in a different pool (15 minutes) rather than doubling down on one farm.',
  },
  Restaking: {
    core: 'Restake {core} of liquid-staked assets through {name} on {chain} (gas about $0.50–$3, 10 minutes) and keep the restaked position live for at least 30 days.',
    second: 'Delegate {second} to a second operator or vault on {name} (10 minutes) so the wallet is spread across its restaking options.',
  },
  'Anchor BTC': {
    core: 'Mint or buy {core} of the BTC-anchored asset {name} issues on {chain} (fee about 0.1–0.3% plus $0.50–$3 gas, 15 minutes) and hold it for at least 30 days.',
    second: 'Use {second} of it in a second venue {name} supports, such as a lending market (15 minutes), to show the asset in real use.',
  },
  'Decentralized BTC': {
    core: 'Mint or buy {core} of the decentralized BTC asset on {name} on {chain} (fee about 0.1–0.3% plus $0.50–$3 gas, 15 minutes) and hold it for at least 30 days.',
    second: 'Deposit {second} of it into a yield or lending venue {name} lists (15 minutes) instead of leaving the whole balance idle in the wallet.',
  },
  CeDeFi: {
    core: 'Deposit {core} of USDC into {name} on {chain} (gas about $0.50–$3, 10 minutes) and keep the deposit live for at least 30 days.',
    second: 'Try a second {name} product with {second} a week later (10 minutes), such as its earn or trading feature, to show breadth of use.',
  },
  'Dual-Token Stablecoin': {
    core: 'Mint {core} of the stablecoin {name} issues on {chain} against collateral (gas about $0.50–$3, 10 minutes) and hold it for at least 30 days.',
    second: 'Redeem {second} of it after a week and mint again (10 minutes) to complete a full mint-and-redeem cycle on the protocol.',
  },
  Farm: {
    core: 'Deposit {core} into the highest-TVL farm on {name} on {chain} (gas about $0.50–$3, 10 minutes) and leave it farming for at least 30 days.',
    second: 'Move {second} into a second farm pool on {name} a week later (10 minutes) so the wallet farms more than one of its pools.',
  },
  'Prediction Market': {
    core: 'Place a {core} position on a market on {name} on {chain} that resolves at least a week out (fee about 1–2% plus $0.50–$3 gas, 10 minutes).',
    second: 'Place a {second} position on a second, unrelated market on {name} (10 minutes) instead of betting the whole balance on one outcome.',
  },
  'Stablecoin Wrapper': {
    core: 'Wrap {core} of the underlying stablecoin through {name} on {chain} (gas about $0.50–$3, 5 minutes) and hold the wrapped version for at least 30 days.',
    second: 'Unwrap {second} and wrap it again after a week (gas about $1–$4, 10 minutes) to show a real wrap lifecycle on the protocol.',
  },
  Chain: {
    core: 'Bridge {core} of USDC onto the chain {name} runs (bridge fee about $1–$5, 20 minutes) and make your first transaction in its native app.',
    second: 'Use {second} in a second native app on the {name} chain a week later (15 minutes) so the wallet is active on the chain, not just bridged in.',
  },
  'Uncollateralized Lending': {
    core: 'Complete {name}’s borrower onboarding on {chain} if you qualify (free, about 30 minutes), then fund a {core} loan position.',
    second: 'Repay the first {second} tranche on schedule (10 minutes) to build a clean repayment record on the protocol.',
  },
  'Interest Rate Derivatives': {
    core: 'Open a {core} fixed-rate position on {name} on {chain} (gas about $0.50–$3, 10 minutes) and hold it to its first settlement date.',
    second: 'Open a {second} position on a different maturity on {name} (10 minutes) to show use across its rate curve.',
  },
  'Cross Chain Bridge': {
    core: 'Bridge {core} of USDC through {name} to {chain} (bridge fee about $1–$5, 20 minutes) and use the funds in an app on the destination chain.',
    second: 'Bridge {second} back a week later (fee about $1–$5, 20 minutes) to complete a round trip through the protocol.',
  },
  'OTC Marketplace': {
    core: 'Place a {core} OTC order on {name} on {chain} at a price you would actually accept (gas about $0.50–$3, 15 minutes) and let it fill or expire.',
    second: 'Complete a second {second} OTC trade on {name} a week later (15 minutes) to show repeat use of the marketplace.',
  },
  Insurance: {
    core: 'Buy {core} of cover on {name} on {chain} for a protocol you already use (premium about 1–3% a year, 15 minutes) and hold it for at least 30 days.',
    second: 'Add {second} of cover for a second protocol on {name} (15 minutes) to spread the insured positions.',
  },
  Payments: {
    core: 'Pay {core} through {name} on {chain} for a real purchase or transfer (fee about 0.1–1% plus $0.50–$3 gas, 10 minutes).',
    second: 'Make a second {second} payment through {name} a week later (10 minutes) to show repeat payment activity.',
  },
  'Governance Incentives': {
    core: 'Deposit {core} into the incentive vault {name} runs on {chain} (gas about $0.50–$3, 10 minutes) and keep it locked for at least 30 days.',
    second: 'Vote or allocate {second} through {name}’s governance flow once a voting round opens (free apart from gas, 15 minutes).',
  },
  'Crypto Card Issuer': {
    core: 'Order the card {name} issues on {chain} if it ships to your country (card fee about $0–$10, 20 minutes) and load it with {core}.',
    second: 'Spend {second} with the card within the first month (10 minutes) so the account shows a real transaction, not just an issued card.',
  },
  Privacy: {
    core: 'Make a {core} private transfer through {name} on {chain} (fee about 0.1–1% plus $0.50–$3 gas, 15 minutes) following its own guide exactly.',
    second: 'Repeat with {second} a week later (15 minutes) to show the privacy flow used more than once.',
  },
  'Options Vault': {
    core: 'Deposit {core} of USDC into the options vault on {name} on {chain} (gas about $0.50–$3, 10 minutes) and hold it through one full weekly epoch.',
    second: 'Deposit {second} into a second vault on {name} with a different strike or tenor (10 minutes) to spread across its vaults.',
  },
  Indexes: {
    core: 'Buy {core} of the index {name} tracks on {chain} (fee about 0.2–0.5% plus $0.50–$3 gas, 10 minutes) and hold it for at least 30 days.',
    second: 'Add {second} to a second index product on {name} (10 minutes) to show use beyond a single basket.',
  },
  'Collateral Markets': {
    core: 'Deposit {core} of collateral into a {name} market on {chain} (gas about $0.50–$3, 10 minutes) and keep the position open for at least 30 days.',
    second: 'Open a second {second} position in a different collateral market on {name} (10 minutes) to spread across its markets.',
  },
};

const GENERIC_PLAYBOOK: Playbook = {
  core: 'Use the main feature of {name} on {chain} with {core} (gas about $0.50–$3, 10 minutes) and keep the position live for at least 30 days.',
  second: 'Use a second feature of {name} with {second} a week later (10 minutes) so the wallet shows breadth, not a single transaction.',
};

/** Fill {name}, {chain}, {core}, {second} and {small} into a step template. */
export function fillStep(
  template: string,
  p: Protocol,
  amounts: { core: string; second: string; small: string },
): string {
  const chain = p.chains[0] ?? 'Ethereum';
  return template
    .replaceAll('{name}', p.name)
    .replaceAll('{chain}', chain)
    .replaceAll('{core}', amounts.core)
    .replaceAll('{second}', amounts.second)
    .replaceAll('{small}', amounts.small);
}

/**
 * Six concrete farm steps for one protocol: set up, the core action, a second
 * feature, a repeat cadence, a second-chain (or second-action) spread, and a
 * tracking-and-exit step. Every step names an amount and a time.
 */
export function buildFarmSteps(p: Protocol): string[] {
  const amounts = planAmounts(p.tvl_usd);
  const playbook = PLAYBOOKS[p.category ?? ''] ?? GENERIC_PLAYBOOK;
  const chain = p.chains[0] ?? 'Ethereum';
  const chain2 = p.chains.length > 1 ? p.chains[1]! : null;
  const step1 = fillStep(
    'Create a fresh wallet for {name} only, fund it with {core} in USDC on {chain} (bridge fee about $1–$5, 15 minutes), and bookmark the protocol’s official app from its DefiLlama listing so you never follow a search-ad link.',
    p,
    amounts,
  );
  const step2 = fillStep(playbook.core, p, amounts);
  const step3 = fillStep(playbook.second, p, amounts);
  const step4 = fillStep(
    'Repeat the core action once a week for 6–8 weeks (about 10 minutes a week, no new capital beyond $1–$3 of gas each time), because repeated use over time is what most points systems reward, not a single deposit.',
    p,
    amounts,
  );
  const step5 = chain2
    ? `Move ${amounts.small} to ${chain2}, the second chain ${p.name} runs on, and repeat the core action there once (bridge fee about $1–$4, 20 minutes) to cover the protocol’s full footprint.`
    : fillStep(
        'Do one more distinct on-chain action in {name} — a second deposit, a different asset, or a different pool ({small}, 10 minutes) — so the wallet shows breadth, not a single transaction.',
        p,
        amounts,
      );
  const step6 = fillStep(
    'Check the position weekly, save screenshots and transaction hashes, and exit by withdrawing in two tranches a week apart (gas about $1–$6 total); never deposit more than you can afford to lose.',
    p,
    amounts,
  );
  return [step1, step2, step3, step4, step5, step6];
}

// ---------------------------------------------------------------- board build

/** Build the ranked board and the radar object the dashboard reads. */
export function buildRadar(snapshot: Snapshot): Radar {
  const watchlist = new Set(snapshot.watchlist);
  const multiples = computeMultiples(snapshot.protocols);
  const eligible = snapshot.protocols.filter(isEligible);

  const scored = eligible.map((p) => {
    const { value, multiple, growth, age, days } = impliedValue(p, multiples, snapshot.as_of);
    return { p, value, multiple, growth, age, days };
  });
  // Rank by implied value, then by TVL, then by slug: fully deterministic.
  scored.sort((a, b) => b.value - a.value || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));

  const rows: BoardRow[] = [];
  let previous = Number.POSITIVE_INFINITY;
  for (let i = 0; i < scored.length; i++) {
    const s = scored[i]!;
    // Round to whole dollars, then never let a later rank rise above an earlier one.
    const value = Math.min(Math.max(1, Math.round(s.value)), previous);
    previous = value;
    rows.push({
      slug: s.p.slug,
      name: s.p.name,
      rank: i + 1,
      implied_value_usd: value,
      farm_steps: buildFarmSteps(s.p),
      category: s.p.category ?? 'Uncategorized',
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      days_no_token: s.days,
      tier: tierOf(s.p, watchlist),
      multiple: Math.round(s.multiple * 1000) / 1000,
      growth_factor: Math.round(s.growth * 1000) / 1000,
      age_factor: Math.round(s.age * 1000) / 1000,
    });
  }

  const pretoken = snapshot.protocols.filter(recordsNoToken);
  const meta: RadarMeta = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    protocols_total: snapshot.protocols.length,
    watchlist_total: snapshot.watchlist.length,
    board_rows: rows.length,
    watchlist_rows: rows.filter((r) => r.tier === 'watchlist').length,
    early_rows: rows.filter((r) => r.tier === 'early').length,
    versioned_rows: rows.filter((r) => r.tier === 'versioned').length,
    set_aside_pretoken: pretoken.length - rows.length,
    set_aside_trading: snapshot.protocols.length - pretoken.length,
    overall_multiple: Math.round(multiples.overall * 1000) / 1000,
    total_implied_usd: rows.reduce((sum, r) => sum + r.implied_value_usd, 0),
    top_implied_usd: rows.length > 0 ? rows[0]!.implied_value_usd : 0,
  };
  return { meta, rows };
}

/**
 * The gate's shape, checked before anything is written: row count, slugs,
 * ranks 1..N once each, values non-increasing and not all equal, watchlist
 * coverage, and farm steps of 3–12 strings of 20–600 characters.
 * Returns null when the board is valid, else the first problem found.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board holds ${board.length} rows, the gate wants 100 to 4000`;
  }
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const values = new Set<number>();
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row names ${row.slug}, which the snapshot does not list`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.rank) || row.rank < 1) return `row ${row.slug} has a bad rank`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1) {
      return `row ${row.slug} has a bad implied value`;
    }
    if (row.implied_value_usd > 100_000_000_000_000) return `row ${row.slug} exceeds the value cap`;
    values.add(row.implied_value_usd);
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps?.length ?? 0} farm steps`;
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug} has a farm step of ${len} characters`;
    }
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `ranks are not exactly 1..${board.length}`;
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) {
      return `implied value rises from rank ${i} to rank ${i + 1}`;
    }
  }
  if (values.size === 1 && board.length > 1) return 'every implied value is the same';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data file: `window.RADAR = {...};`, deterministic bytes. */
export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
