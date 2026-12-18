import {Db} from '../db';
import {DutiesService} from '../duties';
import {Auth} from '../middleware';
import {UsersService} from '../users';
import {LodestoneRouter} from './lodestone-router';
import {LodestoneFetch, LodestoneService} from './lodestone-service';

// Members' characters as the Lodestone shows them, put together for the
// app (src/app.ts).
interface LodestoneParts {
  auth: Auth;
  db: Db;
  users: UsersService;
  duties: DutiesService;
  lodestone: LodestoneFetch;
  now: () => Date;
}

function lodestoneRouter(parts: LodestoneParts) {
  return new LodestoneRouter(
    parts.auth,
    parts.users,
    new LodestoneService(parts.db, parts.lodestone, parts.now),
    parts.duties,
  ).router;
}

export {lodestoneRouter};
