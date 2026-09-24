import { describe, expect, it } from "vitest";
import { buildRacingAdvice, type RacingAdvisorInput } from "./racing-advisor";
import { normalizeRace, type OpenRace, type RacingPet } from "./racing";

const ME = "0x00000000000000000000000000000000000000aa";
const NOW = 1790200000;

function pet(id: number, over: Partial<RacingPet> = {}): RacingPet {
  return {
    id,
    name: `#${id}`,
    imgUrl: null,
    owner: ME,
    gender: "Male",
    rarity: 3,
    rarityName: "Epic",
    rarityColor: null,
    faction: 0,
    factionName: "None",
    generation: 1,
    hatched: true,
    registered: true,
    locked: false,
    cooldownEnd: 0,
    racesRun: 10,
    careerLimit: 60,
    daily: { racesToday: 0, max: 2, resetAt: NOW + 3600 },
    elo: 1500,
    eloRaces: 10,
    wins: 2,
    stats: null,
    traits: [],
    ...over,
  };
}

function race(raceId: number, over: Record<string, unknown> = {}): OpenRace {
  return normalizeRace({
    raceId,
    phase: 1,
    fieldSize: 4,
    trackLength: 1200,
    entryFee: "0",
    pool: "0",
    cancelledAt: 0,
    entries: [{ petId: 900 + raceId, ownerAddress: "0xrival" }],
    payoutBps: [6000, 3000, 1000],
    creatorFeeBps: 100,
    protocolFeeBps: 300,
    protocolFeeBpsJuiced: 100,
    jackpotBps: 250,
    joinHookPolicy: { kind: "none" },
    ...over,
  })!;
}

function input(over: Partial<RacingAdvisorInput> = {}): RacingAdvisorInput {
  return {
    pets: [],
    races: [],
    entrants: new Map(),
    address: ME,
    nowSec: NOW,
    juiced: false,
    ...over,
  };
}

describe("buildRacingAdvice", () => {
  it("counts today's races across ready and resting Giglings", () => {
    const advice = buildRacingAdvice(input({
      pets: [
        pet(1),
        pet(2, { cooldownEnd: NOW + 600, daily: { racesToday: 1, max: 2, resetAt: NOW + 3600 } }),
        pet(3, { daily: { racesToday: 2, max: 2, resetAt: NOW + 3600 } }),
      ],
    }));
    expect(advice.readyNow.map((p) => p.id)).toEqual([1]);
    expect(advice.racesLeftToday).toBe(3);
    expect(advice.notes[0]).toBe("1 of 3 Giglings can race now, 3 races left today (resets in 1h 0m).");
  });

  it("seats each Gigling once and never two of ours in one race", () => {
    const strong = pet(1, { elo: 1800 });
    const weak = pet(2, { elo: 1300 });
    const rivals = new Map([[901, pet(901, { owner: "0xrival", elo: 1700 })], [902, pet(902, { owner: "0xrival", elo: 1300 })]]);
    const advice = buildRacingAdvice(input({ pets: [strong, weak], races: [race(1), race(2)], entrants: rivals }));
    expect(advice.picks).toHaveLength(2);
    const byPet = new Map(advice.picks.map((p) => [p.pet.id, p.race.raceId]));
    expect(new Set(byPet.values()).size).toBe(2);
    // The strong Gigling takes the weak field, where its odds are best.
    expect(byPet.get(1)).toBe(2);
    expect(advice.picks[0].winChance).toBeGreaterThan(advice.picks[1].winChance);
  });

  it("only picks a stakes seat that pays on average", () => {
    const stakes = race(1, { entryFee: "1000000000000000" });
    const even = buildRacingAdvice(input({ pets: [pet(1)], races: [stakes] }));
    expect(even.picks).toHaveLength(0);

    const favoured = buildRacingAdvice(input({ pets: [pet(1, { elo: 1900 })], races: [stakes] }));
    expect(favoured.picks).toHaveLength(1);
    expect(favoured.picks[0].evWei).toBeGreaterThan(0);
  });

  it("warns before retirement and flags duel-ready Giglings", () => {
    const advice = buildRacingAdvice(input({ pets: [pet(1, { racesRun: 57 }), pet(2, { racesRun: 60 })] }));
    expect(advice.warnings).toContain("#1 has 3 career races left. Breed or duel it before it retires.");
    expect(advice.notes).toContain("#1 has 40+ races and can duel.");
    expect(advice.notes).toContain("#2 is retired. A duel passes them on to a Duelborn.");
  });
});
