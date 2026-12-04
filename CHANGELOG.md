# Changelog
All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
### Added
- Hatchery page and advisor. Plans feeds to hold temperature and comfort at max,
  funding comfort first because quality is banked as progress accrues; plans the
  cheapest faction dust route to a guaranteed faction trait; alerts on eggs that
  are ready to hatch, stalled cold, or about to hatch factionless; resolves
  material shortfalls to a runnable Vilhelm trade.
- Racing page and advisor. Shows each Gigling's readiness (cooldown, daily cap,
  career limit, duel unlock), ranks open races by ELO-based win odds with one
  Gigling per race, prices stakes races by expected ETH after fees, and warns
  before a Gigling retires. Racing lines also appear in the Mission Control
  advisor.
- Awakening event support: Forbidden Woods and Dendren Grove in the battler,
  fishing AI and energy planning, including reward phases, entry offerings,
  juiced mode and the Grove's 4x4 lure-anchored casts.
- Gear advisor that ranks what to craft from the game's recipe and effect
  tables, and a loadout panel that reads what is equipped, including the
  Forbidden Woods event slots.
- Run modal reworked into a live haul pane and an action pane with a status bar.

### Fixed
- Hatchery trades, feeding and influence now call the real endpoints.
- Fishing coordinates were transposed, and movement prediction now uses an even
  spread over neighbours.
- Run history counted wins inconsistently and orphaned rows when wallet address
  casing changed.

### Security
- Next.js 16.5.0, wallet dependencies updated, and overrides for patched
  `ws`, `fflate` and `uuid` releases.

## [0.1.0] - 2026-08-08
### Added
- Initial public release: Run Plan daily automation, auto-battler, fishing AI,
  energy advisor, skill advisor with one-click upgrades, gear repair, Hugis
  auto-trading, enemy intel and run history, donation panel.
