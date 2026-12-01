import {FflogsEvent} from './fflogs-dto';
import {Position} from './pull-timeline-model';

// An enemy's cast tells where it stood this long after: an orb pops (casts
// its Burst) and hits a moment later.
const SOURCE_WITHIN_MS = 10_000;

const numberIn = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

// Where an actor stood, in yalms on the map (x east, y south), from an
// event's resources (FFLogs gives hundredths of a yalm); null when it
// doesn't say.
function positionIn(resources: unknown): Position | null {
  const r = (resources ?? null) as {x?: unknown; y?: unknown} | null;
  const x = numberIn(r?.x);
  const y = numberIn(r?.y);
  return x === null || y === null ? null : {x: x / 100, y: y / 100};
}

// Each enemy (and instance of it: Enuo's orbs are one actor, many
// instances) where it stood as it cast, by time; for a hit, where its
// source stood: its last cast before it.
function sourcePositions(enemyCasts: FflogsEvent[]) {
  const key = (event: FflogsEvent) =>
    `${String(event.sourceID)}:${numberIn(event.sourceInstance) ?? 0}`;
  const byActor = new Map<string, {at: number; position: Position}[]>();
  for (const event of enemyCasts) {
    const position = positionIn(event.sourceResources);
    const at = numberIn(event.timestamp);
    if (!position || at === null) continue;
    const list = byActor.get(key(event)) ?? [];
    list.push({at, position});
    byActor.set(key(event), list);
  }
  for (const list of byActor.values()) list.sort((a, b) => a.at - b.at);
  return (hit: FflogsEvent): Position | null => {
    const at = numberIn(hit.timestamp);
    const list = byActor.get(key(hit));
    if (at === null || !list) return null;
    const last = list.filter(c => c.at <= at && at - c.at <= SOURCE_WITHIN_MS);
    return last.at(-1)?.position ?? null;
  };
}

export {positionIn, sourcePositions};
