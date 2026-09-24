// Gigling Racing — reading the stable and the open races, and pricing a race.
//
// Racing lives on its own site (giglingracing.com) but runs on the same
// Gigaverse API and the same JWT, under /api/racing/*. Read from the site's
// bundle and the live endpoints on 2026-09-23:
//
//   GET /api/racing/pets              authed — the player's Giglings, each with
//                                     dailyRaceStatus and careerRaceStatus
//                                     (confirmed against a live account; eggs
//                                     come back too, with hatched: false)
//   GET /api/racing/pets?ids=1,2      public — the same shape for any Gigling,
//                                     minus dailyRaceStatus
//   GET /api/racing/races?limit=200   public — newest races first, capped at 200
//
// Entering a race is an onchain joinRace call carrying a server attestation
// (POST /api/racing/attestation), and stakes races pay ETH. None of that is
// done here; this file only reads and prices.

export const RACING_SITE = "https://giglingracing.com";

/** Where the site opens one race. The site builds the same link itself. */
export function raceUrl(raceId: number): string {
  return `${RACING_SITE}/racing?race=${raceId}`;
}

// Race phases, from the numeric `phase` on each race and its `phaseName`.
export const PHASE = { OPEN: 1, RUNNING: 2, RESOLVED: 3, CANCELLED: 4 } as const;

/** Dueling unlocks for a Gigling at this many career races (docs, Sep 2026). */
export const DUEL_UNLOCK_RACES = 40;

/** Daily race caps from the docs, used only when the server omits its own. */
export const DAILY_RACES = { base: 2, juiced: 3 } as const;

/**
 * ELO a Gigling starts from. The observed field on 2026-09-23 averaged 1500.7
 * with a median of 1494 over 765 Giglings, and one-race Giglings sat at
 * 1470–1495, so an unknown runner is priced as a 1500.
 */
export const BASE_ELO = 1500;

/**
 * Win odds scale per ELO point.
 *
 * Fitted by logistic regression on every ordered pair of finishers in 1,157
 * resolved races (44400–45611, 17,887 pairs): P(A ahead of B) =
 * 1 / (1 + e^(-k·(eloA − eloB))) with k = 0.00973, 76% pairwise accuracy.
 * Adding rarity or a stat-profile score on top of ELO moved neither the
 * coefficients nor the accuracy, which is why nothing else feeds the odds.
 */
export const ELO_SCALE = 0.00973;

export type Stat = "start" | "speed" | "stamina" | "finish";
export const STATS: Stat[] = ["start", "speed", "stamina", "finish"];

export interface StatRange {
  min: number;
  max: number;
  /** How many times this stat has been revealed. Ranges close as it grows. */
  reveals: number;
}

export interface Trait {
  /** Null while the trait itself is still hidden; its tier may show first. */
  id: string | null;
  name: string;
  /** 1–3 stars, or null while the trait is known but its tier is not. */
  tier: number | null;
}

export interface RacingPet {
  id: number;
  name: string;
  imgUrl: string | null;
  owner: string;
  gender: string;
  rarity: number;
  rarityName: string;
  rarityColor: string | null;
  faction: number;
  factionName: string;
  generation: number;
  hatched: boolean;
  registered: boolean;
  locked: boolean;
  /** Unix seconds. In the future means the Gigling is resting. */
  cooldownEnd: number;
  racesRun: number;
  careerLimit: number;
  /** Null on the public read, which does not carry the daily counter. */
  daily: { racesToday: number; max: number; resetAt: number | null } | null;
  elo: number;
  eloRaces: number;
  wins: number;
  stats: Record<Stat, StatRange> | null;
  traits: Trait[];
}

function num(v: unknown, fallback = 0): number {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** One Gigling from either pets read. Returns null for anything without an id. */
export function normalizePet(raw: unknown): RacingPet | null {
  const p = obj(raw);
  if (!p) return null;
  const id = num(p.id ?? p.petId, NaN);
  if (!Number.isFinite(id)) return null;

  const pub = obj(p.racePublic);
  const career = obj(p.careerRaceStatus);
  const daily = obj(p.dailyRaceStatus);

  let stats: Record<Stat, StatRange> | null = null;
  if (pub) {
    const reveals = obj(pub.revealsPerStat) ?? {};
    const built = {} as Record<Stat, StatRange>;
    let complete = true;
    for (const s of STATS) {
      const r = obj(pub[`${s}Range`]);
      if (!r) { complete = false; break; }
      built[s] = { min: num(r.min), max: num(r.max), reveals: num(reveals[s]) };
    }
    if (complete) stats = built;
  }

  const traits: Trait[] = Array.isArray(pub?.traits)
    ? (pub!.traits as unknown[]).flatMap((t) => {
        const o = obj(t);
        if (!o) return [];
        const id = typeof o.id === "string" ? o.id : null;
        return [{ id, name: str(o.name, id ?? "Hidden"), tier: o.tier == null ? null : num(o.tier) }];
      })
    : [];

  return {
    id,
    name: str(p.name, `#${id}`),
    imgUrl: typeof p.imgUrl === "string" ? p.imgUrl : null,
    owner: str(p.ownerAddress).toLowerCase(),
    gender: str(p.gender, "Unknown"),
    rarity: num(p.rarity),
    rarityName: str(p.rarityName, "Unknown"),
    rarityColor: typeof p.rarityColor === "string" ? p.rarityColor : null,
    faction: num(p.faction),
    factionName: str(p.factionName, "None"),
    generation: num(p.generation, 1),
    hatched: p.hatched !== false,
    registered: p.isRegisteredOnChain !== false,
    locked: p.locked === true,
    cooldownEnd: num(p.cooldownEnd),
    racesRun: num(career?.racesRun ?? pub?.racesRun),
    careerLimit: num(career?.careerLimit ?? pub?.maxRaces),
    daily: daily
      ? {
          racesToday: Math.max(0, Math.floor(num(daily.racesToday))),
          max: num(daily.maxDailyRaces),
          resetAt: daily.resetAt == null ? null : num(daily.resetAt),
        }
      : null,
    elo: num(pub?.elo, BASE_ELO),
    eloRaces: num(pub?.eloRaceCount),
    wins: num(pub?.wins),
    stats,
    traits,
  };
}

/** Every Gigling in a pets response. Unhatched eggs belong to the Hatchery. */
export function collectRacingPets(response: unknown): RacingPet[] {
  const list = obj(response)?.pets;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw) => {
    const p = normalizePet(raw);
    return p && p.hatched ? [p] : [];
  });
}

export type Readiness =
  | { kind: "ready"; left: number | null }
  | { kind: "cooldown"; until: number }
  | { kind: "exhausted"; resetAt: number | null }
  | { kind: "retired" }
  | { kind: "in-race" }
  | { kind: "unregistered" };

/**
 * Whether a Gigling can enter a race right now. Same checks, in the same
 * order, as the site's own entry gate: registered, not locked in a race, off
 * cooldown, career not spent, daily cap not reached.
 */
export function readiness(pet: RacingPet, nowSec: number): Readiness {
  if (!pet.registered) return { kind: "unregistered" };
  if (pet.locked) return { kind: "in-race" };
  if (pet.careerLimit > 0 && pet.racesRun >= pet.careerLimit) return { kind: "retired" };
  if (pet.cooldownEnd > nowSec) return { kind: "cooldown", until: pet.cooldownEnd };
  const left = dailyLeft(pet);
  if (left === 0) return { kind: "exhausted", resetAt: pet.daily?.resetAt ?? null };
  return { kind: "ready", left };
}

/** Races left today, or null when the read didn't carry the daily counter. */
export function dailyLeft(pet: RacingPet): number | null {
  if (!pet.daily || pet.daily.max <= 0) return null;
  const careerLeft = pet.careerLimit > 0 ? Math.max(0, pet.careerLimit - pet.racesRun) : Infinity;
  return Math.min(Math.max(0, pet.daily.max - pet.daily.racesToday), careerLeft);
}

export function careerLeft(pet: RacingPet): number | null {
  return pet.careerLimit > 0 ? Math.max(0, pet.careerLimit - pet.racesRun) : null;
}

/**
 * What the stats say about a Gigling's shape, for reading only.
 *
 * Distance does not drive the odds. On the same 1,157 races, a Gigling's
 * sprint-versus-1200m performance relative to its ELO did not repeat between
 * two random halves of its races (correlation 0.06), and its Start-minus-
 * Stamina gap did not predict it (0.08). The label is kept because the docs
 * say preferences exist and the sample holds only 13 races of 2400m or more.
 */
export function statProfile(pet: RacingPet): { label: string; detail: string } | null {
  if (!pet.stats) return null;
  const mid = (s: Stat) => (pet.stats![s].min + pet.stats![s].max) / 2;
  const early = (mid("start") + mid("speed")) / 2;
  const late = (mid("stamina") + mid("finish")) / 2;
  const gap = early - late;
  const width = STATS.reduce((w, s) => w + (pet.stats![s].max - pet.stats![s].min), 0) / 4;
  // An unraced Gigling shows 0–100 on every stat; a label from that would be
  // read off the midpoints, not the Gigling.
  if (width > 50) return null;
  const detail = width > 25 ? "stats still mostly hidden" : width > 8 ? "stats partly revealed" : "stats revealed";
  if (gap >= 8) return { label: "Front-runner", detail };
  if (gap <= -8) return { label: "Stayer", detail };
  return { label: "Balanced", detail };
}

// ─── Races ─────────────────────────────────────────────────────

export interface RaceEntry {
  petId: number;
  owner: string;
}

export interface OpenRace {
  raceId: number;
  phase: number;
  fieldSize: number;
  trackLength: number;
  /** Wei, as a string off the wire. "0" is a free race. */
  entryFee: string;
  /** Wei in the pot so far: entry fees paid plus anything seeded. */
  pool: string;
  createdAt: number;
  cancelledAt: number;
  isPrivate: boolean;
  entries: RaceEntry[];
  payoutBps: number[];
  creatorFeeBps: number;
  protocolFeeBps: number;
  protocolFeeBpsJuiced: number;
  /** Minimum protocol fee per entry, in wei. */
  protocolFeeFloorWei: string;
  jackpotBps: number;
  /** Null for "none"; otherwise the allowlist, lowercased. */
  allowlist: string[] | null;
  policyKind: string;
}

export function normalizeRace(raw: unknown): OpenRace | null {
  const r = obj(raw);
  if (!r) return null;
  const raceId = num(r.raceId, NaN);
  if (!Number.isFinite(raceId)) return null;
  const policy = obj(r.joinHookPolicy);
  const kind = str(policy?.kind, "none");
  return {
    raceId,
    phase: num(r.phase),
    fieldSize: num(r.fieldSize),
    trackLength: num(r.trackLength),
    entryFee: str(r.entryFee, "0"),
    pool: str(r.pool, "0"),
    createdAt: num(r.createdAt),
    cancelledAt: num(r.cancelledAt),
    isPrivate: r.isPrivate === true,
    entries: Array.isArray(r.entries)
      ? (r.entries as unknown[]).flatMap((e) => {
          const o = obj(e);
          return o ? [{ petId: num(o.petId), owner: str(o.ownerAddress).toLowerCase() }] : [];
        })
      : [],
    payoutBps: Array.isArray(r.payoutBps) ? (r.payoutBps as unknown[]).map((b) => num(b)) : [10000],
    creatorFeeBps: num(r.creatorFeeBps),
    protocolFeeBps: num(r.protocolFeeBps),
    protocolFeeBpsJuiced: num(r.protocolFeeBpsJuiced, num(r.protocolFeeBps)),
    protocolFeeFloorWei: str(r.protocolFeeFloorWei, "0"),
    jackpotBps: num(r.jackpotBps),
    allowlist:
      kind === "allowlist" && Array.isArray(policy?.allowlist)
        ? (policy!.allowlist as unknown[]).map((a) => str(a).toLowerCase())
        : null,
    policyKind: kind,
  };
}

export function collectRaces(response: unknown): OpenRace[] {
  const list = obj(response)?.races;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw) => {
    const r = normalizeRace(raw);
    return r ? [r] : [];
  });
}

/**
 * Open races this wallet can take a seat in: still open, not full, and either
 * public or allowlisting the wallet. Join hooks other than an allowlist (ELO
 * floors and the like) can't be checked from the list, so they stay in and the
 * site has the final word.
 */
export function joinableRaces(races: OpenRace[], address: string): OpenRace[] {
  const me = address.toLowerCase();
  return races.filter((r) => {
    if (r.phase !== PHASE.OPEN || r.cancelledAt > 0) return false;
    if (r.entries.length >= r.fieldSize) return false;
    if (r.allowlist) return r.allowlist.includes(me);
    return true;
  });
}

// ─── Odds ──────────────────────────────────────────────────────

/**
 * Finish-position odds for every runner, from ELO alone.
 *
 * Plackett–Luce with strength e^(k·elo): the winner is drawn in proportion to
 * strength, then second from who is left, and so on. That is the same model
 * as the pairwise fit, extended to a field. Exact for the top `depth` places,
 * which is all a payout table ever reaches in practice (8 runners, 3 places:
 * 336 orderings).
 *
 * Returns odds[i][place], place 0 = first.
 */
export function placementOdds(elos: number[], depth = 3): number[][] {
  const n = elos.length;
  const places = Math.min(depth, n);
  const top = Math.max(...elos);
  const w = elos.map((e) => Math.exp(ELO_SCALE * (e - top)));
  const odds = elos.map(() => new Array<number>(places).fill(0));

  const walk = (taken: boolean[], remaining: number, place: number, p: number) => {
    if (place >= places) return;
    for (let i = 0; i < n; i++) {
      if (taken[i]) continue;
      const pi = (p * w[i]) / remaining;
      odds[i][place] += pi;
      taken[i] = true;
      walk(taken, remaining - w[i], place + 1, pi);
      taken[i] = false;
    }
  };
  walk(new Array(n).fill(false), w.reduce((s, x) => s + x, 0), 0, 1);
  return odds;
}

/**
 * Expected ETH back from one stakes entry, in wei, before gas.
 *
 * Priced the way the site prices it (its getRacingAdditionalPoolWei and
 * projected-pool helpers, read 2026-09-23): the pot is every seat's entry fee
 * less the jackpot and creator cuts, plus whatever the host or a sponsor
 * seeded — `pool` minus the fees already paid in. The protocol fee is not taken
 * from the pot; it's charged on top of the entry, at the juiced rate for Juice
 * holders and never below the race's floor. Assumes the race fills, which it
 * must to run. The jackpot draw is left out: at most 2% (4% juiced) at a 40%
 * share, and its odds are set onchain per race.
 */
export function stakesEv(race: OpenRace, placeOdds: number[], juiced: boolean): number {
  const fee = Number(race.entryFee);
  if (!(fee > 0)) return 0;
  const seed = Math.max(0, Number(race.pool || 0) - fee * race.entries.length);
  const pot = fee * race.fieldSize * (1 - (race.jackpotBps + race.creatorFeeBps) / 10000) + seed;
  const protocolBps = juiced ? race.protocolFeeBpsJuiced : race.protocolFeeBps;
  const cost = fee + Math.max((fee * protocolBps) / 10000, Number(race.protocolFeeFloorWei || 0));
  let back = 0;
  for (let place = 0; place < placeOdds.length && place < race.payoutBps.length; place++) {
    back += placeOdds[place] * pot * (race.payoutBps[place] / 10000);
  }
  return back - cost;
}

export function formatEth(wei: number | string, digits = 4): string {
  const eth = Number(wei) / 1e18;
  if (eth === 0) return "0 ETH";
  const abs = Math.abs(eth);
  return `${eth < 0 ? "−" : ""}${abs < 10 ** -digits ? abs.toExponential(1) : abs.toFixed(digits)} ETH`;
}

export function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(meters % 1000 === 0 ? 0 : 1)}km` : `${meters}m`;
}
