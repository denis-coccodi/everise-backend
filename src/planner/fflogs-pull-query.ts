import {UpstreamError} from '../errors';
import {FflogsClient} from './fflogs-client';
import {
  FflogsEvent,
  FflogsPullActor,
  FflogsPullData,
  EventKind,
} from './fflogs-dto';

// The kinds of events a pull is read with. Damage and healing include the
// target's HP (includeResources); damage is what the party took from any
// source, the environment included.
const EVENT_KINDS = {
  damage:
    'dataType: DamageTaken, hostilityType: Friendlies, includeResources: true',
  heals: 'dataType: Healing, hostilityType: Friendlies, includeResources: true',
  // With the caster's resources: their MP as they cast.
  playerCasts:
    'dataType: Casts, hostilityType: Friendlies, includeResources: true',
  // With where each enemy stood as it cast (an orb as it popped).
  enemyCasts: 'dataType: Casts, hostilityType: Enemies, includeResources: true',
  buffs: 'dataType: Buffs, hostilityType: Friendlies',
  debuffs: 'dataType: Debuffs, hostilityType: Friendlies',
  enemyDebuffs: 'dataType: Debuffs, hostilityType: Enemies',
  deaths: 'dataType: Deaths, hostilityType: Friendlies',
  combatants: 'dataType: CombatantInfo, hostilityType: Friendlies',
  // When the boss and its adds became targetable or untargetable.
  targetability: `hostilityType: Enemies, filterExpression: "type = 'targetabilityupdate'"`,
  // The party's Limit Break gauge, each time it changes.
  limitBreak: `filterExpression: "type = 'limitbreakupdate'"`,
} as const;

// FFLogs' most per page; a Savage pull fits in one of each kind.
const PAGE_SIZE = 10_000;
// More than an Ultimate's longest pull needs.
const MAX_PAGES = 20;

interface EventPage {
  data: FflogsEvent[] | null;
  nextPageTimestamp: number | null;
}

// The next pages need the pull's end too: given only a start, FFLogs sends
// nothing. It never splits a timestamp between pages.
const eventsField = (kind: EventKind) =>
  `${kind}: events(fightIDs: [$pull], ${EVENT_KINDS[kind]}, startTime: $start, endTime: $end, limit: ${PAGE_SIZE}) { data nextPageTimestamp }`;

// The pull, the report's actors and abilities, and the first page of every
// kind of event, in one query.
const FIRST_QUERY = `query Pull($code: String!, $pull: Int!, $start: Float, $end: Float) {
  reportData {
    report(code: $code) {
      fights(fightIDs: [$pull]) { id encounterID startTime endTime phaseTransitions { id startTime } }
      phases { encounterID phases { id name isIntermission } }
      masterData {
        actors { id name type subType server petOwner }
        abilities { gameID name type }
      }
      ${(Object.keys(EVENT_KINDS) as EventKind[]).map(eventsField).join('\n      ')}
    }
  }
}`;

const pageQuery = (kind: EventKind) =>
  `query Page($code: String!, $pull: Int!, $start: Float, $end: Float) {
  reportData { report(code: $code) { ${eventsField(kind)} } }
}`;

interface FflogsFight {
  encounterID?: number;
  startTime: number;
  endTime: number;
  phaseTransitions?: {id: number; startTime: number}[] | null;
}

// The phases FFLogs names for an encounter (an Ultimate's; a Savage fight
// has none).
interface EncounterPhases {
  encounterID: number;
  phases: {id: number; name: string; isIntermission?: boolean | null}[];
}

type ReportData = Record<string, unknown> & {
  fights?: FflogsFight[];
  phases?: EncounterPhases[] | null;
  masterData?: {
    actors?: FflogsPullActor[];
    abilities?: {gameID: number; name: string}[];
  };
};

function reportOf(data: unknown): ReportData {
  const report = (data as {reportData?: {report?: ReportData | null}})
    ?.reportData?.report;
  if (!report) {
    throw new UpstreamError(
      "FFLogs didn't send that pull. Try again in a few minutes.",
    );
  }
  return report;
}

// Reads all of a pull's events, page by page.
async function readPull(
  client: FflogsClient,
  code: string,
  pull: number,
): Promise<FflogsPullData> {
  const first = reportOf(
    await client.query(FIRST_QUERY, {code, pull, start: null, end: null}),
  );
  const fight = first.fights?.[0];
  if (!fight) {
    throw new UpstreamError(
      "FFLogs didn't send that pull. Try again in a few minutes.",
    );
  }
  const events = {} as Record<EventKind, FflogsEvent[]>;
  for (const kind of Object.keys(EVENT_KINDS) as EventKind[]) {
    let page = first[kind] as EventPage | undefined;
    events[kind] = [...(page?.data ?? [])];
    for (let n = 1; page?.nextPageTimestamp && n < MAX_PAGES; n++) {
      const start = page.nextPageTimestamp;
      const end = fight.endTime;
      const next = reportOf(
        await client.query(pageQuery(kind), {code, pull, start, end}),
      );
      page = next[kind] as EventPage | undefined;
      events[kind].push(...(page?.data ?? []));
    }
  }
  return {
    startTime: fight.startTime,
    endTime: fight.endTime,
    phases: phasesOf(fight, first.phases ?? []),
    actors: first.masterData?.actors ?? [],
    abilities: first.masterData?.abilities ?? [],
    events,
  };
}

// Where each of the pull's phases began (ms from its start), by the names
// FFLogs gives the encounter's phases; none for a fight without phases.
function phasesOf(fight: FflogsFight, named: EncounterPhases[]) {
  const names =
    named.find(e => e.encounterID === fight.encounterID)?.phases ?? [];
  return (fight.phaseTransitions ?? []).map(transition => {
    const phase = names.find(p => p.id === transition.id);
    return {
      at: Math.max(transition.startTime - fight.startTime, 0),
      name: phase?.name ?? `Phase ${transition.id}`,
      intermission: !!phase?.isIntermission,
    };
  });
}

export {EVENT_KINDS, readPull};
