import {Db, Doc} from '../db';
import {
  frontlineMapAt,
  frontlineSchedule,
  isSameMap,
} from './frontline-rotation';
import {groupId} from './group-ids';
import {gameDayAt, gameWeekAt} from './resets';
import {ImagesService} from './images-service';
import {XivApiClient} from './xivapi-client';
import {
  Duty,
  DutyGroup,
  DutyStatus,
  Job,
  JobIcon,
  Roulette,
} from './duty-model';
import {FightKind} from './duty-model';

// One full Frontline cycle.
const FRONTLINE_SCHEDULE_DAYS = 8;

interface DutyGroupDoc extends Doc, DutyGroup {}

interface RoulettesDoc extends Doc {
  roulettes: Roulette[];
  icon: number | null;
}

interface JobsDoc extends Doc {
  jobs: Job[];
  // Missing before the refresh that first kept them.
  jobIcons?: JobIcon[];
}

interface FightsDoc extends Doc {
  fights: Record<string, FightKind>;
  // Missing before the first refresh that read it.
  latestExpansion?: string;
}

interface RefreshDoc extends Doc {
  dataVersion: string;
  fetchedAt: string;
  dutyCount: number;
  rouletteCount: number;
  jobCount: number;
}

interface RefreshInfo {
  dataVersion: string | null;
  fetchedAt: string | null;
}

// Caches FFXIV game data from XIVAPI in the database: the duty and roulette
// lists, the jobs, and (through ImagesService) the images they refer to. Each
// duty group is its own document to stay well under the storage's value size
// limit; the roulettes and the jobs each fit in one.
class DutiesService {
  private readonly groupsCollection = 'dutyGroups';
  private readonly roulettesCollection = 'dutyRoulettes';
  private readonly jobsCollection = 'jobs';
  private readonly fightsCollection = 'dutyFights';
  private readonly refreshesCollection = 'dutyRefreshes';

  constructor(
    private readonly db: Db,
    private readonly xivApi: XivApiClient,
    private readonly images: ImagesService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  // Downloads everything first, so a failed download leaves the cache as it
  // was. The images follow, a batch per POST /api/duties/refresh/images.
  async refresh() {
    const data = await this.xivApi.fetchDutyData();

    for (const collection of [
      this.groupsCollection,
      this.roulettesCollection,
      this.jobsCollection,
      this.fightsCollection,
      this.refreshesCollection,
    ]) {
      for (const doc of await this.db.find(collection)) {
        await this.db.delete(collection, doc.id);
      }
    }

    for (const group of data.groups) {
      await this.db.create(this.groupsCollection, {...group});
    }
    await this.db.create(this.roulettesCollection, {
      roulettes: data.roulettes,
      icon: data.rouletteIcon,
    });
    await this.db.create(this.jobsCollection, {
      jobs: data.jobs,
      jobIcons: data.jobIcons,
    });
    await this.db.create(this.fightsCollection, {
      fights: data.fights,
      latestExpansion: data.latestExpansion,
    });

    const refresh = {
      dataVersion: data.dataVersion,
      fetchedAt: this.now().toISOString(),
      dutyCount: data.groups.reduce((n, g) => n + g.duties.length, 0),
      rouletteCount: data.roulettes.length,
      jobCount: data.jobs.length,
    };
    await this.db.create(this.refreshesCollection, refresh);

    return {
      ...refresh,
      groups: data.groups.map(g => ({name: g.name, count: g.duties.length})),
      images: await this.images.plan(data.images),
    };
  }

  // activeFrontline holds until dayEndsAt, the next daily reset: a page left
  // open past it reads the duties again.
  async getDutyGroups(): Promise<
    RefreshInfo & {
      dayEndsAt: string;
      groups: (DutyGroup<DutyStatus> & {id: number})[];
    }
  > {
    const docs = await this.findGroups();
    const today = frontlineMapAt(this.now());
    const isActive = this.isActiveFrontline(today.map);

    return {
      ...(await this.getRefreshInfo()),
      dayEndsAt: today.until.toISOString(),
      groups: docs.map(({name, order, icon, duties}) => ({
        id: groupId(name),
        name,
        order,
        icon,
        duties: duties.map(duty => ({
          ...duty,
          activeFrontline: isActive(duty),
        })),
      })),
    };
  }

  // Today's Frontline map and the rest of the cycle, computed from the fixed
  // rotation. dutyId links a map to its duty in GET /api/duties, or is null
  // before the first refresh.
  async getFrontline() {
    const frontlineDuties = (await this.findGroups())
      .flatMap(group => group.duties)
      .filter(duty => duty.pvpType === 'Frontline');

    const schedule = frontlineSchedule(this.now(), FRONTLINE_SCHEDULE_DAYS).map(
      ({map, from, until}) => ({
        map,
        dutyId:
          frontlineDuties.find(duty => isSameMap(duty.name, map))?.id ?? null,
        from: from.toISOString(),
        until: until.toISOString(),
      }),
    );

    return {active: schedule[0], schedule};
  }

  // The game day and week in progress, each from its last reset to its next.
  getResets() {
    const now = this.now();
    const iso = ({from, until}: {from: Date; until: Date}) => ({
      from: from.toISOString(),
      until: until.toISOString(),
    });
    return {
      now: now.toISOString(),
      daily: iso(gameDayAt(now)),
      weekly: iso(gameWeekAt(now)),
    };
  }

  // Each duty's level, sort key and type icon, by name in lower case (the game
  // data writes "the Omega Protocol", players' plugins "The Omega
  // Protocol"): the Party Finder orders its listings and marks their duty
  // type with them.
  async dutiesByName() {
    const groups = await this.findGroups();
    return new Map(
      groups.flatMap(group =>
        group.duties.map(
          duty =>
            [
              duty.name.toLowerCase(),
              {level: duty.level, sortKey: duty.sortKey, icon: group.icon},
            ] as const,
        ),
      ),
    );
  }

  // The Extreme, Savage and Ultimate fights by game territory id; empty
  // until the first refresh that read territories.
  async fightKinds() {
    const [doc] = await this.db.find<FightsDoc>(this.fightsCollection);
    return new Map(
      Object.entries(doc?.fights ?? {}).map(([id, kind]) => [Number(id), kind]),
    );
  }

  // The latest expansion's name, from the game data; null until the first
  // refresh that read it.
  async latestExpansion() {
    const [doc] = await this.db.find<FightsDoc>(this.fightsCollection);
    return doc?.latestExpansion || null;
  }

  private findGroups() {
    return this.db.find<DutyGroupDoc>(this.groupsCollection, {
      orderBy: [{field: 'order', direction: 'asc'}],
    });
  }

  private isActiveFrontline(activeMap: string) {
    return (duty: Duty) =>
      duty.pvpType === 'Frontline' && isSameMap(duty.name, activeMap);
  }

  // icon is the Duty Roulettes type's icon.
  async getRoulettes(): Promise<
    RefreshInfo & {icon: number | null; roulettes: Roulette[]}
  > {
    const [doc] = await this.db.find<RoulettesDoc>(this.roulettesCollection);

    return {
      ...(await this.getRefreshInfo()),
      icon: doc?.icon ?? null,
      roulettes: doc?.roulettes ?? [],
    };
  }

  async getJobs(): Promise<RefreshInfo & {jobs: Job[]}> {
    const [doc] = await this.db.find<JobsDoc>(this.jobsCollection);

    return {
      ...(await this.getRefreshInfo()),
      jobs: doc?.jobs ?? [],
    };
  }

  // Every class and job's framed icon by name, crafters and gatherers too.
  async getJobIcons(): Promise<JobIcon[]> {
    const [doc] = await this.db.find<JobsDoc>(this.jobsCollection);
    return doc?.jobIcons ?? [];
  }

  private async getRefreshInfo(): Promise<RefreshInfo> {
    const [doc] = await this.db.find<RefreshDoc>(this.refreshesCollection);

    return {
      dataVersion: doc?.dataVersion ?? null,
      fetchedAt: doc?.fetchedAt ?? null,
    };
  }
}

export {DutiesService};
