import {JobIcon} from './duty-model';
import {
  DISCIPLE_OF_MAGIC,
  DISCIPLE_OF_WAR,
  JOB_ICON_BASE,
  titleCase,
} from './xivapi-records';

// ClassJobCategory rows of the Disciples of the Land and the Hand.
const DISCIPLE_OF_THE_LAND = 32;
const DISCIPLE_OF_THE_HAND = 33;

// Every class and job of the four disciplines, with its framed icon.
function jobIconsOf(rows: {row_id: number; fields: Record<string, unknown>}[]) {
  const disciplines = [
    DISCIPLE_OF_WAR,
    DISCIPLE_OF_MAGIC,
    DISCIPLE_OF_THE_LAND,
    DISCIPLE_OF_THE_HAND,
  ];
  return rows
    .filter(
      ({fields: f}) =>
        f.Name && disciplines.includes(Number(f['ClassJobCategory@as(raw)'])),
    )
    .map(({row_id, fields: f}): JobIcon => ({
      name: titleCase(String(f.Name)),
      icon: JOB_ICON_BASE + row_id,
      group: f.IsLimitedJob
        ? 'limited'
        : [DISCIPLE_OF_THE_LAND, DISCIPLE_OF_THE_HAND].includes(
              Number(f['ClassJobCategory@as(raw)']),
            )
          ? 'hand-land'
          : 'war-magic',
    }));
}

export {jobIconsOf};
