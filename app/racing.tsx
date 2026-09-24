"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import type { useGigaverse } from "@/lib/use-gigaverse";
import { formatCountdown, type RacingAdvice } from "@/lib/racing-advisor";
import { STATS, formatDistance, formatEth, raceUrl, RACING_SITE, DUEL_UNLOCK_RACES, type Readiness } from "@/lib/racing";

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div className="pb-1.5">
      <span className="text-[11px] font-bold uppercase tracking-[0.15em]" style={{ color: "var(--text-faint)" }}>
        {children}
      </span>
    </div>
  );
}

function readinessChip(r: Readiness, nowSec: number): { label: string; color: string } {
  switch (r.kind) {
    case "ready": return { label: r.left === null ? "Ready" : `Ready · ${r.left} left`, color: "var(--green)" };
    case "cooldown": return { label: `Resting ${formatCountdown(r.until, nowSec)}`, color: "var(--gold)" };
    case "exhausted": return { label: r.resetAt ? `Done · ${formatCountdown(r.resetAt, nowSec)}` : "Done today", color: "var(--text-faint)" };
    case "in-race": return { label: "In a race", color: "var(--blue)" };
    case "retired": return { label: "Retired", color: "var(--text-faint)" };
    case "unregistered": return { label: "Unregistered", color: "var(--red)" };
  }
}

function fieldAverage(field: { petId: number; elo: number }[], exclude: number): number {
  const rivals = field.filter((r) => r.petId !== exclude);
  return rivals.length ? Math.round(rivals.reduce((sum, r) => sum + r.elo, 0) / rivals.length) : 0;
}

export function RacingPage({ giga, advice, nowSec }: {
  giga: Pick<ReturnType<typeof useGigaverse>, "fetchRacing" | "racingError">;
  advice: RacingAdvice | null;
  nowSec: number;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await giga.fetchRacing();
    setRefreshing(false);
  };

  const tiles = advice
    ? [
        { label: "Ready now", value: `${advice.readyNow.length}/${advice.stable.length}`, color: "var(--green)" },
        { label: "Races left today", value: advice.racesLeftToday === null ? "—" : String(advice.racesLeftToday), color: "var(--orange)" },
        { label: "Resets in", value: advice.nextReset ? formatCountdown(advice.nextReset, nowSec) : "—", color: "var(--text)" },
        { label: "Open races", value: String(advice.joinable.length), color: "var(--blue)" },
      ]
    : [];

  return (
    <div className="anim-in space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-[18px] font-bold">Racing</h2>
          <p className="text-[12px] mt-0.5" style={{ color: "var(--text-faint)" }}>
            Odds come from ELO, the only signal that predicted finishes in 1,157 recent races.
            Entering is an onchain transaction, so each pick opens on giglingracing.com.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={RACING_SITE}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-press text-[13px] font-medium px-3 py-2 rounded-lg flex items-center gap-1.5"
            style={{ background: "var(--bg-raised)", border: "1px solid var(--border)", color: "var(--text)" }}
          >
            giglingracing.com <ExternalLink size={13} />
          </a>
          <button
            onClick={refresh}
            disabled={refreshing}
            className="btn-press text-[13px] font-medium px-3 py-2 rounded-lg cursor-pointer disabled:opacity-40"
            style={{ background: "var(--bg-raised)", border: "1px solid var(--border)" }}
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {giga.racingError && (
        <div className="p-4 rounded-lg text-[13px]" style={{ background: "var(--bg-raised)", border: "1px solid var(--red)", color: "var(--text)" }}>
          Racing read failed: {giga.racingError}
        </div>
      )}

      {!advice ? (
        <div className="p-6 rounded-lg text-center" style={{ background: "var(--bg-raised)", border: "1px solid var(--border)" }}>
          <p className="text-[14px] font-medium">{giga.racingError ? "No racing data" : "Reading the stable…"}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {tiles.map((t) => (
              <div key={t.label} className="p-3.5 rounded-lg" style={{ background: "var(--bg-raised)", border: "1px solid var(--border)" }}>
                <div className="text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-faint)" }}>{t.label}</div>
                <div className="text-[22px] font-bold tabular-nums mt-1" style={{ color: t.color }}>{t.value}</div>
              </div>
            ))}
          </div>

          {advice.warnings.length > 0 && (
            <div className="p-4 rounded-lg space-y-1.5" style={{ background: "var(--bg-raised)", border: "1px solid var(--red)" }}>
              <Label>Needs attention</Label>
              {advice.warnings.map((w, i) => (
                <p key={i} className="text-[13px]" style={{ color: "var(--text)" }}>{w}</p>
              ))}
            </div>
          )}

          {/* Best seats */}
          <div className="p-4 rounded-lg" style={{ background: "var(--bg-raised)", border: "1px solid var(--border)" }}>
            <Label>Best seats</Label>
            {advice.picks.length === 0 ? (
              <p className="text-[13px] mt-1" style={{ color: "var(--text-dim)", lineHeight: 1.5 }}>
                {advice.readyNow.length === 0
                  ? "No Gigling can race right now."
                  : advice.joinable.length === 0
                    ? "No open races you can join. Most races are private: a host creates one and fills it with their own Giglings."
                    : "The open races are all stakes races where your Giglings lose ETH on average."}
              </p>
            ) : (
              <div className="space-y-2 mt-1">
                {advice.picks.map((o) => {
                  const free = o.evWei === null;
                  return (
                    <div
                      key={o.race.raceId}
                      className="flex items-center gap-3 flex-wrap p-3 rounded-lg"
                      style={{ background: "var(--bg-inset)", border: "1px solid var(--border)" }}
                    >
                      <div className="min-w-[120px]">
                        <div className="text-[13px] font-bold">Race #{o.race.raceId}</div>
                        <div className="text-[11px] tabular-nums" style={{ color: "var(--text-faint)" }}>
                          {formatDistance(o.race.trackLength)} · {o.race.entries.length}/{o.race.fieldSize} seated · {free ? "free" : formatEth(o.race.entryFee)}
                        </div>
                      </div>
                      <div className="flex-1 min-w-[140px]">
                        <div className="text-[13px] font-semibold">{o.pet.name}</div>
                        <div className="text-[11px] tabular-nums" style={{ color: "var(--text-faint)" }}>
                          ELO {o.pet.elo} vs field avg {fieldAverage(o.field, o.pet.id)}
                          {o.field.some((r) => r.unknown) && " (empty seats priced at 1500)"}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-[12px] tabular-nums">
                        <div><span className="font-bold text-[15px]" style={{ color: "var(--green)" }}>{Math.round(o.winChance * 100)}%</span> <span style={{ color: "var(--text-faint)" }}>win</span></div>
                        {o.placeOdds.length > 1 && (
                          <div><span className="font-bold text-[15px]" style={{ color: "var(--text)" }}>{Math.round(o.paidChance * 100)}%</span> <span style={{ color: "var(--text-faint)" }}>top {o.placeOdds.length}</span></div>
                        )}
                        {!free && (
                          <div><span className="font-bold" style={{ color: "var(--gold)" }}>{formatEth(o.evWei!)}</span> <span style={{ color: "var(--text-faint)" }}>EV</span></div>
                        )}
                      </div>
                      <a
                        href={raceUrl(o.race.raceId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-press text-[12px] font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 shrink-0"
                        style={{ background: "var(--orange-glow)", border: "1px solid var(--border-accent)", color: "var(--orange)" }}
                      >
                        Enter <ExternalLink size={12} />
                      </a>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Stable */}
          {advice.stable.length === 0 ? (
            <div className="p-6 rounded-lg text-center" style={{ background: "var(--bg-raised)", border: "1px solid var(--border)" }}>
              <p className="text-[14px] font-medium">No Giglings</p>
              <p className="text-[12px] mt-1" style={{ color: "var(--text-faint)" }}>
                Hatch one in the Hatchery, or buy one on OpenSea.
              </p>
            </div>
          ) : (
            <div>
              <Label>Stable</Label>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-1">
                {advice.stable.map(({ pet, readiness: r, profile, careerLeft: left, canDuel }) => {
                  const chip = readinessChip(r, nowSec);
                  const careerPct = pet.careerLimit > 0 ? Math.min(1, pet.racesRun / pet.careerLimit) : 0;
                  const duelPct = pet.careerLimit > 0 ? DUEL_UNLOCK_RACES / pet.careerLimit : 0;
                  return (
                    <div key={pet.id} className="p-4 rounded-lg space-y-3" style={{ background: "var(--bg-raised)", border: `1px solid ${r.kind === "ready" ? "var(--green-border)" : "var(--border)"}` }}>
                      <div className="flex items-start gap-3">
                        {pet.imgUrl && (
                          <img src={pet.imgUrl} alt="" width={48} height={48} className="rounded shrink-0" style={{ imageRendering: "pixelated", background: "var(--bg-inset)" }} />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="text-[15px] font-bold truncate">{pet.name}</div>
                          <div className="text-[12px]" style={{ color: "var(--text-faint)" }}>
                            <span style={{ color: pet.rarityColor ?? "var(--text-dim)" }}>{pet.rarityName}</span>
                            {" · "}{pet.factionName === "None" ? "No faction" : pet.factionName}
                            {" · "}{pet.gender}{" · "}Gen {pet.generation}
                          </div>
                        </div>
                        <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-1 rounded shrink-0" style={{ background: "var(--bg-inset)", color: chip.color }}>
                          {chip.label}
                        </span>
                      </div>

                      <div className="flex gap-4 text-[12px] tabular-nums" style={{ color: "var(--text-dim)" }}>
                        <span>ELO <span className="font-bold" style={{ color: "var(--text)" }}>{pet.elo}</span></span>
                        <span>{pet.wins}W / {pet.racesRun}</span>
                        {pet.daily && <span>today {pet.daily.racesToday}/{pet.daily.max}</span>}
                        {profile && <span title={profile.detail}>{profile.label}</span>}
                      </div>

                      {/* Career, with the duel unlock marked */}
                      <div>
                        <div className="flex justify-between text-[11px] tabular-nums mb-1" style={{ color: "var(--text-faint)" }}>
                          <span>Career {pet.racesRun}/{pet.careerLimit || "?"}</span>
                          <span style={{ color: canDuel ? "var(--purple)" : undefined }}>
                            {canDuel ? "Can duel" : `Duel at ${DUEL_UNLOCK_RACES}`}
                            {left !== null && ` · ${left} left`}
                          </span>
                        </div>
                        <div className="relative h-1.5 rounded-full" style={{ background: "var(--bg-inset)" }}>
                          <div className="h-full rounded-full" style={{ width: `${careerPct * 100}%`, background: left !== null && left <= 5 ? "var(--red)" : "var(--orange)" }} />
                          {duelPct > 0 && duelPct < 1 && (
                            <div className="absolute top-[-2px] h-[10px] w-[2px]" style={{ left: `${duelPct * 100}%`, background: "var(--purple)" }} />
                          )}
                        </div>
                      </div>

                      {/* Stats: the range still possible, narrowing with each reveal */}
                      {pet.stats && (
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                          {STATS.map((st) => {
                            const range = pet.stats![st];
                            const exact = range.min === range.max;
                            return (
                              <div key={st}>
                                <div className="flex justify-between text-[11px] tabular-nums" style={{ color: "var(--text-faint)" }}>
                                  <span className="capitalize">{st}</span>
                                  <span style={{ color: exact ? "var(--text)" : "var(--text-dim)" }}>
                                    {exact ? range.min : `${range.min}–${range.max}`}
                                  </span>
                                </div>
                                <div className="relative h-1 rounded-full mt-0.5" style={{ background: "var(--bg-inset)" }}>
                                  <div
                                    className="absolute h-full rounded-full"
                                    style={{
                                      left: `${range.min}%`,
                                      width: `${Math.max(2, range.max - range.min)}%`,
                                      background: exact ? "var(--blue)" : "color-mix(in srgb, var(--blue) 45%, transparent)",
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {pet.traits.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {pet.traits.map((t, i) => (
                            <span key={t.id ?? `hidden-${i}`} className="text-[11px] px-2 py-0.5 rounded-full" style={{ background: "var(--bg-inset)", color: t.id ? "var(--text-dim)" : "var(--text-faint)" }}>
                              {t.name}{" "}
                              <span style={{ color: "var(--gold)" }}>{t.tier ? "★".repeat(t.tier) : "?"}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
