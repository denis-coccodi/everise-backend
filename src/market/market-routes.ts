import {Feature} from '../config-model';
import {Db} from '../db';
import {HttpGet, XivApiClient} from '../duties';
import {Auth} from '../middleware';
import {MarketAlertsRouter} from './market-alerts-router';
import {MarketAlertsService} from './market-alerts-service';
import {MarketItems} from './market-items';
import {MarketListings} from './market-listings';
import {MarketRouter} from './market-router';
import {MarketSource} from './market-source';
import {UniversalisFetch} from './universalis';

// Everything the market pages need, put together for the app (src/app.ts):
// items from XIVAPI, histories from the MarketSource, the current listings
// from Universalis, and members' alerts where they're switched on.
interface MarketParts {
  auth: Auth;
  db: Db;
  httpGet: HttpGet;
  xivApiClient: XivApiClient;
  market: MarketSource;
  universalis: UniversalisFetch;
  features: readonly Feature[];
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
  }
  return routers;
}

export {marketRouters};
