import {CatalogRouter} from './catalog/catalog-router';
import {CatalogService} from './catalog/catalog-service';
import {CatalogGet} from './catalog/xivapi-actions';
import {Db} from '../db';
import {FileStore} from '../files';
import {Auth} from '../middleware';
import {FflogsClient, FflogsFetch} from './fflogs-client';
import {GuestLookups} from './guest-lookups';
import {PlannerRouter} from './planner-router';
import {LocalPulls, PullSource} from './pull-source';
import {ReportsService} from './reports-service';
import {ClearsService} from './clears-service';
import {ScriptsRouter} from './scripts/scripts-router';
import {PicturesRouter} from './strategies/pictures-router';
import {StrategiesRouter} from './strategies/strategies-router';
import {ScriptsService} from './scripts/scripts-service';
import {CactbotFetch, ScriptsSync} from './scripts/scripts-sync';
import {FflogsSettings} from './fflogs-model';
import {FightKinds} from './fight-report-model';

// Everything the fight planner needs, put together for the app
// (src/app.ts). Kept to itself so it can move to its own project later.
interface PlannerParts {
  auth: Auth;
  db: Db;
  // Where the fight strategies and their pictures are kept (R2 in the Worker).
  files: FileStore;
  // The site's FFLogs API client, and how the planner reaches FFLogs.
  settings: FflogsSettings;
  fetch: FflogsFetch;
  // Where pulls' timelines are read: in the Worker, the PlannerHub
  // Durable Object; otherwise in this process.
  pulls?: PullSource;
  // The game data: what kind of fight each game territory holds, and the
  // latest expansion.
  duties: {
    fightKinds(): Promise<FightKinds>;
    latestExpansion(): Promise<string | null>;
  };
  // How the action catalog reaches XIVAPI, and the game data refresh's
  // key, which rebuilds it.
  xivapi: CatalogGet;
  refreshKey?: string;
  // How the fights' scripts reach cactbot on GitHub; without it (local
  // runs) they're never read.
  cactbot?: CactbotFetch;
  now: () => Date;
}

// The planner's routes, and its job for the cron trigger: keeping the
// fights' scripts as cactbot has them (none without `cactbot`).
function plannerRoutes(parts: PlannerParts) {
  const client = new FflogsClient(parts.settings, parts.fetch, parts.now);
  const reports = new ReportsService(
    parts.db,
    client,
    () => parts.duties.fightKinds(),
    () => parts.duties.latestExpansion(),
    parts.now,
  );
  const pulls = parts.pulls ?? new LocalPulls(client);
  const catalog = new CatalogService(parts.db, parts.xivapi, parts.now);
  const scripts = new ScriptsService(
    parts.db,
    reports,
    () => parts.duties.fightKinds(),
    parts.now,
  );
  const sync =
    parts.cactbot &&
    new ScriptsSync(parts.db, scripts, parts.cactbot, parts.now);
  return {
    routers: [
      new PlannerRouter(
        parts.auth,
        reports,
        pulls,
        new GuestLookups(parts.db, parts.now),
        new ClearsService(parts.db, client, reports, parts.now),
        scripts,
      ).router,
      new CatalogRouter(catalog, parts.refreshKey).router,
      new ScriptsRouter(scripts, sync, parts.refreshKey).router,
      new PicturesRouter(parts.files).router,
      new StrategiesRouter(parts.files).router,
    ],
    readScripts: sync && (async () => void (await sync.sync())),
  };
}

export {plannerRoutes};
