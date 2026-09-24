import { describe, expect, it } from "vitest";
import {
  ELO_SCALE,
  collectRacingPets,
  joinableRaces,
  normalizePet,
  normalizeRace,
  placementOdds,
  readiness,
  stakesEv,
  statProfile,
  type RacingPet,
} from "./racing";

// Trimmed from the live public read, /api/racing/pets?ids=29953, 2026-09-23,
// with the authed read's dailyRaceStatus added in the shape the site reads.
const LIVE_PET = {
  id: 29953,
  ownerAddress: "0x7c2125fc8442eea22a83db2cbdb33adb30325349",
  name: "#29953",
  hatched: true,
  isRegisteredOnChain: true,
  gender: "Male",
  rarity: 2,
  rarityName: "Rare",
  faction: 0,
  factionName: "None",
  generation: 3,
  locked: false,
  cooldownEnd: 0,
  careerRaceStatus: { racesRun: 57, careerLimit: 60, limitReached: false },
  dailyRaceStatus: { racesToday: 1, maxDailyRaces: 3, limitReached: false, resetAt: 1790208000 },
  racePublic: {
    id: 29953,
    racesRun: 57,
    maxRaces: 60,
    revealsPerStat: { start: 12, speed: 12, stamina: 12, finish: 10 },
    startRange: { min: 52, max: 52 },
    speedRange: { min: 64, max: 64 },
    staminaRange: { min: 51, max: 51 },
    finishRange: { min: 32, max: 32 },
    traits: [
      { id: "surger", name: "Surger", tier: 3 },
      { id: "volatile", name: "Volatile", tier: null },
      { id: null, name: null, tier: 2 },
    ],
    elo: 1485,
    eloRaceCount: 57,
    wins: 15,
  },
};

const NOW = 1790200000;

function pet(over: Partial<RacingPet> = {}): RacingPet {
  return { ...normalizePet(LIVE_PET)!, ...over };
}

describe("normalizePet", () => {
  it("reads the live shape", () => {
    const p = normalizePet(LIVE_PET)!;
    expect(p.id).toBe(29953);
    expect(p.racesRun).toBe(57);
    expect(p.careerLimit).toBe(60);
    expect(p.daily).toEqual({ racesToday: 1, max: 3, resetAt: 1790208000 });
    expect(p.elo).toBe(1485);
    expect(p.stats?.speed).toEqual({ min: 64, max: 64, reveals: 12 });
    expect(p.traits[1]).toEqual({ id: "volatile", name: "Volatile", tier: null });
    // A hidden trait can show its tier before its name.
    expect(p.traits[2]).toEqual({ id: null, name: "Hidden", tier: 2 });
    expect(p.owner).toBe(LIVE_PET.ownerAddress);
  });

  it("leaves the daily counter null on the public read", () => {
    const pub: Record<string, unknown> = { ...LIVE_PET };
    delete pub.dailyRaceStatus;
    expect(normalizePet(pub)!.daily).toBeNull();
  });

  it("drops eggs from the racing stable", () => {
    const pets = collectRacingPets({ pets: [LIVE_PET, { ...LIVE_PET, id: 2, hatched: false }] });
    expect(pets.map((p) => p.id)).toEqual([29953]);
  });
});

describe("statProfile", () => {
  it("gives no label to a Gigling that has never raced", () => {
    const open = { min: 0, max: 100, reveals: 0 };
    expect(statProfile(pet({ stats: { start: open, speed: open, stamina: open, finish: open } }))).toBeNull();
  });
});

describe("readiness", () => {
  it("follows the site's gate order", () => {
    expect(readiness(pet({ registered: false, locked: true }), NOW).kind).toBe("unregistered");
    expect(readiness(pet({ locked: true }), NOW).kind).toBe("in-race");
    expect(readiness(pet({ racesRun: 60 }), NOW).kind).toBe("retired");
    expect(readiness(pet({ cooldownEnd: NOW + 60 }), NOW)).toEqual({ kind: "cooldown", until: NOW + 60 });
    expect(readiness(pet({ daily: { racesToday: 3, max: 3, resetAt: null } }), NOW).kind).toBe("exhausted");
    expect(readiness(pet(), NOW)).toEqual({ kind: "ready", left: 2 });
  });

  it("caps today's races at what the career has left", () => {
    expect(readiness(pet({ racesRun: 59 }), NOW)).toEqual({ kind: "ready", left: 1 });
  });
});

describe("joinableRaces", () => {
  const base = {
    raceId: 1, phase: 1, fieldSize: 4, trackLength: 1200, entryFee: "0", pool: "0",
    cancelledAt: 0, entries: [{ petId: 9, ownerAddress: "0xabc" }], payoutBps: [10000],
    joinHookPolicy: { kind: "none" },
  };
  const me = "0xMe";

  it("keeps open public races with a free seat", () => {
    const races = [
      base,
      { ...base, raceId: 2, phase: 3 },
      { ...base, raceId: 3, fieldSize: 1 },
      { ...base, raceId: 4, joinHookPolicy: { kind: "allowlist", allowlist: ["0xother"] } },
      { ...base, raceId: 5, joinHookPolicy: { kind: "allowlist", allowlist: ["0xME"] } },
      { ...base, raceId: 6, cancelledAt: 5 },
    ].map((r) => normalizeRace(r)!);
    expect(joinableRaces(races, me).map((r) => r.raceId)).toEqual([1, 5]);
  });
});

describe("placementOdds", () => {
  it("sums to one per place and per runner across places", () => {
    const odds = placementOdds([1600, 1500, 1500, 1400], 4);
    for (let place = 0; place < 4; place++) {
      expect(odds.reduce((s, o) => s + o[place], 0)).toBeCloseTo(1, 10);
    }
    for (const o of odds) expect(o.reduce((s, p) => s + p, 0)).toBeCloseTo(1, 10);
  });

  it("matches the fitted pairwise model head to head", () => {
    const [a] = placementOdds([1600, 1500], 1);
    expect(a[0]).toBeCloseTo(1 / (1 + Math.exp(-ELO_SCALE * 100)), 10);
  });
});

describe("stakesEv", () => {
  const race = (over: Record<string, unknown> = {}) => normalizeRace({
    raceId: 1, phase: 1, fieldSize: 2, trackLength: 500,
    entryFee: "1000000000000000000", pool: "0", entries: [], payoutBps: [10000],
    creatorFeeBps: 100, protocolFeeBps: 300, protocolFeeBpsJuiced: 100, jackpotBps: 250,
    ...over,
  })!;

  it("charges the protocol fee on top and takes the other cuts from the pot", () => {
    // Pot 2 ETH less 3.5% = 1.93, half the time; costs 1 + 3% protocol.
    expect(stakesEv(race(), [0.5], false) / 1e18).toBeCloseTo(0.965 - 1.03, 10);
    // Juice drops the protocol fee from 3% to 1%.
    expect(stakesEv(race(), [0.5], true) / 1e18).toBeCloseTo(0.965 - 1.01, 10);
  });

  it("counts only the seeded part of the pool, not fees already paid", () => {
    // One entry already in (1 ETH) plus a 0.5 ETH seed.
    const seeded = race({ pool: "1500000000000000000", entries: [{ petId: 9, ownerAddress: "0xabc" }] });
    expect(stakesEv(seeded, [0.5], false) / 1e18).toBeCloseTo((1.93 + 0.5) / 2 - 1.03, 10);
  });
});
