import {Role} from './fight-report-model';

// One pull as the planner reads it: who was there, and everything that
// happened to and by them, in time order. Times (`at`, `from`, `to`) are ms
// from the pull's start. Never FFLogs' own shapes, so another source (e.g.
// local ACT logs) can fill the same model later.

// Damage a shield took for a player.
interface Absorb {
  at: number;
  // Who put the shield up.
  source: number | null;
  target: number;
  status: number;
  amount: number;
  // The hit it absorbed.
  hitAction: number | null;
}

// An action used: by a player, or by an enemy (the boss's timeline).
interface Cast {
  at: number;
  source: number;
  target: number | null;
  action: number;
  // The cast bar's length, for actions with one; the action lands at
  // `at` + `castMs`.
  castMs: number | null;
  // Where the caster stood as the action went off, in yalms (as a hit's
  // `position`); null when the log doesn't say, or for a pet's action.
  position: Position | null;
}

interface Death {
  at: number;
  player: number;
  // What killed them, when the log says; source -1 for the environment.
  action: number | null;
  source: number | null;
}

// Healing a player received. `source` is the healer (a pet's owner for
// its heals), or null for what the log credits to no player: the Limit
// Break, and merged heal-over-time ticks it couldn't credit.
interface Heal {
  at: number;
  source: number | null;
  // The pet that cast it (Eos, Seraph, Earthly Star...), if one did.
  pet: string | null;
  target: number;
  // The action that healed; null for a heal-over-time tick, which comes
  // from `status`.
  action: number | null;
  status: number | null;
  amount: number;
  overheal: number;
  tick: boolean;
  // A share of a merged tick split between several healers' HoTs, by how
  // big each one's own ticks were.
  estimated: boolean;
  hp: number | null;
}

// Damage a player took.
interface Hit {
  at: number;
  target: number;
  // An enemy's id; -1 for the environment.
  source: number;
  action: number;
  // How mitigation works on it: a physical or magic share, or none of it
  // on unique damage; null when the log doesn't say.
  damageType: DamageType | null;
  // What the player lost, after mitigation and shields.
  amount: number;
  // Before anything reduced it; null when the log doesn't say.
  unmitigated: number | null;
  // Taken away by mitigation, and by shields.
  mitigated: number;
  absorbed: number;
  // What went past 0 HP.
  overkill: number;
  // The damage multiplier mitigation left (0.66: a third mitigated).
  multiplier: number | null;
  // A damage-over-time tick.
  tick: boolean;
  // The statuses on the player when it landed.
  statuses: number[];
  // The player's HP as the log has it at this hit.
  hp: number | null;
  // Where they stood when it landed, in yalms on the map (x east, y
  // south); null when the log doesn't say. Tells apart the groups of a
  // mechanic that hits several at once (two light-party stacks).
  position: Position | null;
  // Where the enemy that hit them stood, from its last cast in the 10 s
  // before (an orb as it popped: Enuo's orbs are one enemy, many
  // instances); null when the log doesn't say.
  sourcePosition: Position | null;
}

interface Position {
  x: number;
  y: number;
}

type DamageType = 'physical' | 'magic' | 'unique';

// The game's ids: actions (skills, spells, the boss's attacks) and
// statuses (buffs, debuffs, shields) are numbered separately.
interface Named {
  id: number;
  name: string;
}

// A player's stats at the pull's start, as the log has them.
interface PlayerStats {
  level: number;
  strength: number;
  dexterity: number;
  vitality: number;
  intelligence: number;
  mind: number;
  piety: number;
  determination: number;
  criticalHit: number;
  directHit: number;
  skillSpeed: number;
  spellSpeed: number;
  tenacity: number;
}

interface PullTimeline {
  code: string;
  pullId: number;
  startedAt: string;
  durationMs: number;
  players: TimelinePlayer[];
  enemies: TimelineEnemy[];
  actions: Named[];
  statuses: Named[];
  damage: Hit[];
  heals: Heal[];
  absorbs: Absorb[];
  playerCasts: Cast[];
  enemyCasts: Cast[];
  auras: StatusSpan[];
  deaths: Death[];
  // Where each phase began, for fights FFLogs splits into phases (the
  // Ultimates); none for the others.
  phases: TimelinePhase[];
  // When nothing could be targeted (an intermission): the only time a
  // player's GCDs may stop for the fight's sake.
  downtime: Downtime[];
  // The party's Limit Break gauge where it changed.
  limitBreakGauge: LimitBreakGauge[];
}

interface Downtime {
  from: number;
  to: number;
}

// The gauge from `at`: `value` of its `bars` bars, 10,000 a bar.
interface LimitBreakGauge {
  at: number;
  value: number;
  bars: number;
}

interface TimelinePhase {
  at: number;
  name: string;
  intermission: boolean;
}

// A status on someone (a player, or an enemy for debuffs such as
// Reprisal) from `from` to `to`.
interface StatusSpan {
  status: number;
  source: number | null;
  target: number;
  from: number;
  to: number;
  stacks: number | null;
  // A shield's size when it went up.
  shield: number | null;
}

// Whatever deals damage to the party: the boss, its adds, and the
// environment (id -1: floor puddles, falls).
interface TimelineEnemy extends Named {
  boss: boolean;
}

interface TimelinePlayer {
  id: number;
  name: string;
  job: string | null;
  role: Role | null;
  // Null when the log never says (no hit or heal landed on them).
  maxHp: number | null;
  // Their MP as the log reads it, where it changed; null and [] when it
  // never says.
  maxMp: number | null;
  mp: MpSample[];
  stats: PlayerStats | null;
}

interface MpSample {
  at: number;
  mp: number;
}

export {
  Absorb,
  MpSample,
  Cast,
  DamageType,
  Downtime,
  LimitBreakGauge,
  Death,
  Heal,
  Hit,
  Named,
  PlayerStats,
  Position,
  PullTimeline,
  StatusSpan,
  TimelineEnemy,
  TimelinePhase,
  TimelinePlayer,
};
