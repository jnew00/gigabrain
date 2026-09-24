// Racing advisor — which Giglings can run today, and which open seat each
// should take.
//
// Odds come from ELO alone (see ELO_SCALE in ./racing for the fit and why
// nothing else feeds them). The advisor never enters a race: entry is an
// onchain transaction on giglingracing.com, so every pick links there.

import {
  BASE_ELO,
  DUEL_UNLOCK_RACES,
  careerLeft,
  dailyLeft,
  formatDistance,
  formatEth,
  joinableRaces,
  placementOdds,
  readiness,
  stakesEv,
  statProfile,
  type OpenRace,
  type RacingPet,
  type Readiness,
} from "./racing";

/** Career races left at which a Gigling gets a retirement warning. */
export const RETIRE_WARNING_RACES = 5;

export interface StableEntry {
  pet: RacingPet;
  readiness: Readiness;
  profile: ReturnType<typeof statProfile>;
  careerLeft: number | null;
  canDuel: boolean;
}

export interface Runner {
  petId: number;
  elo: number;
  mine: boolean;
  /** Priced at BASE_ELO because the pet read didn't return it. */
  unknown: boolean;
}

export interface RaceOption {
  race: OpenRace;
  pet: RacingPet;
  /** Everyone in the race once the pick takes a seat, empty seats included. */
  field: Runner[];
  /** Chance of each paid place, first place first. */
  placeOdds: number[];
  winChance: number;
  /** Chance of finishing in any paid place. */
  paidChance: number;
  /** Expected wei back per entry for a stakes race; null for a free one. */
  evWei: number | null;
}

export interface RacingAdvice {
  stable: StableEntry[];
  readyNow: RacingPet[];
  /** Null when the pets read carried no daily counters. */
  racesLeftToday: number | null;
  nextReset: number | null;
  joinable: OpenRace[];
  /** One seat per ready Gigling, one Gigling per race, best odds first. */
  picks: RaceOption[];
  notes: string[];
  warnings: string[];
}

export interface RacingAdvisorInput {
  pets: RacingPet[];
  races: OpenRace[];
  /** Profiles of the other runners in open races, by pet id. */
  entrants: Map<number, RacingPet>;
  address: string;
  nowSec: number;
  juiced: boolean;
}

const pct = (p: number) => `${Math.round(p * 100)}%`;

function names(pets: RacingPet[], max = 3): string {
  const shown = pets.slice(0, max).map((p) => p.name).join(", ");
  return pets.length > max ? `${shown} and ${pets.length - max} more` : shown;
}

export function formatCountdown(untilSec: number, nowSec: number): string {
  const s = Math.max(0, untilSec - nowSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Price one of my Giglings into one open race. */
export function priceSeat(
  race: OpenRace,
  pet: RacingPet,
  entrants: Map<number, RacingPet>,
  address: string,
  juiced: boolean
): RaceOption {
  const me = address.toLowerCase();
  const field: Runner[] = race.entries.map((e) => {
    const known = entrants.get(e.petId);
    return {
      petId: e.petId,
      elo: known?.elo ?? BASE_ELO,
      mine: e.owner === me,
      unknown: !known,
    };
  });
  field.push({ petId: pet.id, elo: pet.elo, mine: true, unknown: false });
  // Seats still empty after ours are priced as an average runner. A race that
  // never fills gets cancelled rather than run short, so it's this or nothing.
  while (field.length < race.fieldSize) {
    field.push({ petId: 0, elo: BASE_ELO, mine: false, unknown: true });
  }

  const paidPlaces = Math.max(1, race.payoutBps.filter((b) => b > 0).length);
  const odds = placementOdds(field.map((r) => r.elo), Math.max(3, paidPlaces));
  const mine = odds[race.entries.length];
  const placeOdds = mine.slice(0, paidPlaces);
  const free = !(Number(race.entryFee) > 0);
  return {
    race,
    pet,
    field,
    placeOdds,
    winChance: mine[0],
    paidChance: placeOdds.reduce((s, p) => s + p, 0),
    evWei: free ? null : stakesEv(race, placeOdds, juiced),
  };
}

export function buildRacingAdvice(input: RacingAdvisorInput): RacingAdvice {
  const { pets, races, entrants, address, nowSec, juiced } = input;
  const notes: string[] = [];
  const warnings: string[] = [];

  const stable: StableEntry[] = pets
    .map((pet) => {
      const left = careerLeft(pet);
      return {
        pet,
        readiness: readiness(pet, nowSec),
        profile: statProfile(pet),
        careerLeft: left,
        canDuel: pet.racesRun >= DUEL_UNLOCK_RACES,
      };
    })
    .sort((a, b) => b.pet.elo - a.pet.elo);

  const readyNow = stable.filter((s) => s.readiness.kind === "ready").map((s) => s.pet);

  // Races left today counts Giglings resting between races too — they are only
  // waiting, not done.
  const counted = stable.filter((s) =>
    s.readiness.kind === "ready" || s.readiness.kind === "cooldown" || s.readiness.kind === "in-race"
  );
  const racesLeftToday = pets.some((p) => p.daily)
    ? counted.reduce((sum, s) => sum + (dailyLeft(s.pet) ?? 0), 0)
    : null;
  const resets = pets.map((p) => p.daily?.resetAt).filter((r): r is number => !!r && r > nowSec);
  const nextReset = resets.length > 0 ? Math.min(...resets) : null;

  const joinable = joinableRaces(races, address);

  // Every (race, Gigling) pairing, then the best seat for each Gigling without
  // putting two of ours in one race — they'd only be racing each other.
  const all: RaceOption[] = [];
  for (const race of joinable) {
    for (const pet of readyNow) {
      if (race.entries.some((e) => e.petId === pet.id)) continue;
      all.push(priceSeat(race, pet, entrants, address, juiced));
    }
  }
  all.sort((a, b) => b.winChance - a.winChance);
  const picks: RaceOption[] = [];
  const usedPets = new Set<number>();
  const usedRaces = new Set<number>();
  for (const o of all) {
    if (usedPets.has(o.pet.id) || usedRaces.has(o.race.raceId)) continue;
    // A stakes seat is only a pick when it pays on average.
    if (o.evWei !== null && o.evWei <= 0) continue;
    picks.push(o);
    usedPets.add(o.pet.id);
    usedRaces.add(o.race.raceId);
  }

  // ── Notes ──
  if (pets.length === 0) {
    notes.push("No hatched Giglings on this wallet. Eggs incubate in the Hatchery first.");
  } else {
    const giglings = pets.length === 1 ? "Gigling" : "Giglings";
    const resetText = nextReset ? ` (resets in ${formatCountdown(nextReset, nowSec)})` : "";
    if (racesLeftToday === null) {
      notes.push(`${readyNow.length} of ${pets.length} ${giglings} can race now.`);
    } else if (racesLeftToday > 0) {
      notes.push(
        `${readyNow.length} of ${pets.length} ${giglings} can race now, ${racesLeftToday} race${racesLeftToday === 1 ? "" : "s"} left today${resetText}.`
      );
    } else {
      notes.push(`Every Gigling has used today's races${resetText}.`);
    }

    for (const o of picks.slice(0, 3)) {
      const r = o.race;
      const cost = o.evWei === null ? "free" : `${formatEth(r.entryFee)} entry, EV ${formatEth(o.evWei)}`;
      notes.push(
        `Race #${r.raceId} (${formatDistance(r.trackLength)}, ${r.entries.length}/${r.fieldSize}, ${cost}): ${o.pet.name} at ${pct(o.winChance)} to win` +
          (o.placeOdds.length > 1 ? `, ${pct(o.paidChance)} to finish in the ${o.placeOdds.length} paid places.` : ".")
      );
    }

    if (readyNow.length > 0 && joinable.length === 0) {
      notes.push(
        "No open races you can join right now. Most races are private: a host creates one and fills it with their own Giglings, which takes a Gigaverse account (5 a day, 50 with Juice)."
      );
    }

    const duelReady = stable.filter((s) => s.canDuel && (s.careerLeft ?? 1) > 0).map((s) => s.pet);
    if (duelReady.length > 0) {
      notes.push(`${names(duelReady)} ${duelReady.length === 1 ? "has" : "have"} ${DUEL_UNLOCK_RACES}+ races and can duel.`);
    }

    const retired = stable.filter((s) => s.readiness.kind === "retired").map((s) => s.pet);
    if (retired.length > 0) {
      notes.push(`${names(retired)} ${retired.length === 1 ? "is" : "are"} retired. A duel passes them on to a Duelborn.`);
    }
  }

  // ── Warnings ──
  const nearRetirement = stable.filter(
    (s) => s.careerLeft !== null && s.careerLeft > 0 && s.careerLeft <= RETIRE_WARNING_RACES
  );
  for (const s of nearRetirement) {
    warnings.push(
      `${s.pet.name} has ${s.careerLeft} career race${s.careerLeft === 1 ? "" : "s"} left. Breed or duel it before it retires.`
    );
  }
  const unregistered = stable.filter((s) => s.readiness.kind === "unregistered").map((s) => s.pet);
  if (unregistered.length > 0) {
    warnings.push(`${names(unregistered)} must be registered onchain at giglingracing.com before racing.`);
  }

  return { stable, readyNow, racesLeftToday, nextReset, joinable, picks, notes, warnings };
}
