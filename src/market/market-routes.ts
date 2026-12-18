import {AppJobs} from '../app-options-model';
import {Feature} from '../config-model';
import {Db} from '../db';
import {HttpGet, XivApiClient} from '../duties';
import {EmailSender} from '../email';
import {Auth} from '../middleware';
import {NotificationsService} from '../notifications';
import {UsersService} from '../users';
import {alertNotice} from './alert-notice';
import {MarketAlertChecks} from './market-alert-checks';
import {MarketAlertsRouter} from './market-alerts-router';
import {MarketAlertsService} from './market-alerts-service';
import {MarketItems} from './market-items';
import {MarketListings} from './market-listings';
import {MarketRouter} from './market-router';
import {MarketSource} from './market-source';
import {UniversalisFetch} from './universalis';

// Everything the market pages need, put together for the app (src/app.ts):
// items from XIVAPI, histories from the MarketSource, the current listings
// from Universalis, and members' alerts where they're switched on (with
// their checks on the cron trigger).
interface MarketParts {
  auth: Auth;
  db: Db;
  httpGet: HttpGet;
  xivApiClient: XivApiClient;
  market: MarketSource;
  universalis: UniversalisFetch;
  features: readonly Feature[];
  notifications: NotificationsService;
  usersService: UsersService;
  emailSender?: EmailSender;
  baseUrl: string;
  jobs?: AppJobs;
  now: () => Date;
}

function marketRouters(parts: MarketParts) {
  const items = new MarketItems(parts.httpGet);
  const routers = [
    new MarketRouter(
      parts.auth,
      items,
      parts.market,
      new MarketListings(parts.universalis),
      parts.xivApiClient,
      parts.now,
    ).router,
  ];
  if (parts.features.includes('market-alerts')) {
    const alerts = new MarketAlertsService(parts.db, items);
    routers.push(new MarketAlertsRouter(parts.auth, alerts).router);
    const notice = alertNotice(
      parts.notifications,
      parts.usersService,
      parts.emailSender,
      parts.baseUrl,
    );
    const checks = new MarketAlertChecks(
      parts.db,
      parts.universalis,
      notice,
      parts.now,
    );
    if (parts.jobs) parts.jobs.checkMarketAlerts = () => checks.run();
  }
  return routers;
}

export {marketRouters};
