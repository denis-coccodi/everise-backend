import {Db} from '../db';
import {cheapestListings} from './alert-prices';
import {
  AlertPlace,
  AlertPricesDoc,
  CheapestListing,
  MarketAlertDoc,
} from './market-alert-model';
import {MARKET_ALERTS} from './market-alerts-service';
import {marketRegion, marketRegions} from './market-regions';
import {Quality} from './market-model';
import {UniversalisFetch} from './universalis';

// How often a place's prices are read again, and how old they may be for
// an alert to be decided on.
const CHECK_MS = 10 * 60 * 1000;
const STALE_MS = 2 * CHECK_MS;
// Universalis requests a run makes (a Worker invocation may make 50
// outbound requests, shared by the cron's other jobs), and alerts it sets
// off (each a notification, and maybe an email).
const READS_PER_RUN = 8;
const HITS_PER_RUN = 3;
// Long enough for one run; a run that died leaves it to lapse.
const LEASE_MS = 90 * 1000;
const STATE = 'marketAlertChecks';

// Where one alert's place is asked for: Universalis' name for it, and the
// world's id when it's a world (its listings don't name it).
interface Source {
  key: string;
  place: string;
  quality: Quality;
  worldId?: number;
}

// Tells the member their alert went off.
type AlertNotice = (
  alert: MarketAlertDoc,
  hit: CheapestListing,
) => Promise<void>;

// The market alerts' checks, on the cron trigger: every 10 minutes each
// place's cheapest listings are read again (a request per place and
// quality, every item at once), and each alert is decided on the cheapest
// of its places. One at or below its price goes off once, then waits until
// every place is above the price again.
class MarketAlertChecks {
  constructor(
    private readonly db: Db,
    private readonly fetchListings: UniversalisFetch,
    private readonly notice: AlertNotice,
    private readonly now: () => Date,
  ) {}

  async run() {
    const now = this.now().getTime();
    if (
      !(await this.db.takeLease(STATE, 'lease', 'until', now, now + LEASE_MS))
    ) {
      return;
    }
    try {
      const alerts = await this.db.find<MarketAlertDoc>(MARKET_ALERTS);
      if (!alerts.length) return;
      const prices = await this.readPrices(alerts, now);
      await this.decide(alerts, prices, now);
    } finally {
      await this.db.update(STATE, 'lease', {until: 0});
    }
  }

  // The places' prices, the stalest read again first.
  private async readPrices(alerts: MarketAlertDoc[], now: number) {
    const state = await this.db.get<AlertPricesDoc>(STATE, 'prices');
    const groups: AlertPricesDoc['groups'] = {};
    const wanted = new Map<string, {source: Source; items: Set<number>}>();
    for (const alert of alerts) {
      for (const source of alertSources(alert)) {
        const group = wanted.get(source.key) ?? {source, items: new Set()};
        group.items.add(alert.item.id);
        wanted.set(source.key, group);
        const kept = state?.groups[source.key];
        if (kept) groups[source.key] = kept;
      }
    }
    const due = [...wanted.values()]
      .map(group => ({
        ...group,
        at: dueAt(groups[group.source.key], group.items),
      }))
      .filter(group => now - group.at >= CHECK_MS)
      .sort((a, b) => a.at - b.at)
      .slice(0, READS_PER_RUN);
    let read = false;
    for (const {source, items} of due) {
      const found = await cheapestListings(
        this.fetchListings,
        source.place,
        source.quality,
        [...items].sort((a, b) => a - b),
        source.worldId,
      );
      if (!found) continue;
      groups[source.key] = {at: now, items: found};
      read = true;
    }
    // Places no alert looks in any more are dropped.
    if (
      read ||
      Object.keys(groups).length !== Object.keys(state?.groups ?? {}).length
    ) {
      await this.db.set(STATE, 'prices', {groups});
    }
    return groups;
  }

  private async decide(
    alerts: MarketAlertDoc[],
    groups: AlertPricesDoc['groups'],
    now: number,
  ) {
    let hits = 0;
    for (const alert of alerts) {
      const listings = alertSources(alert).map(({key}) => {
        const group = groups[key];
        const fresh = group && now - group.at < STALE_MS;
        return fresh && String(alert.item.id) in group.items
          ? group.items[alert.item.id]
          : undefined;
      });
      const known = listings.filter(listing => listing !== undefined);
      const cheapest = known
        .filter(listing => listing !== null)
        .sort((a, b) => a.price - b.price)[0];
      if (!alert.paused && cheapest && cheapest.price <= alert.maxPrice) {
        if (hits++ >= HITS_PER_RUN) continue;
        await this.db.update(MARKET_ALERTS, alert.id, {
          paused: true,
          lastHit: {...cheapest, at: now},
        });
        await this.notice(alert, cheapest);
      } else if (
        alert.paused &&
        known.length === listings.length &&
        !(cheapest && cheapest.price <= alert.maxPrice)
      ) {
        await this.db.update(MARKET_ALERTS, alert.id, {paused: false});
      }
    }
  }
}

// When a group was read, or never (-Infinity) when an item is new to it.
function dueAt(
  group: AlertPricesDoc['groups'][string] | undefined,
  items: Set<number>,
) {
  if (!group || [...items].some(id => !(String(id) in group.items))) {
    return -Infinity;
  }
  return group.at;
}

function alertSources(alert: MarketAlertDoc): Source[] {
  return alert.places.flatMap(place => {
    const source = sourceOf(place);
    return source
      ? [
          {
            ...source,
            quality: alert.quality,
            key: `${source.place}|${alert.quality}`,
          },
        ]
      : [];
  });
}

function sourceOf({type, name}: AlertPlace) {
  if (type === 'region') {
    const region = marketRegion(name);
    return region ? {place: region.universalis} : undefined;
  }
  if (type === 'data-centre') return {place: name};
  const world = marketRegions()
    .flatMap(region => region.dataCentres)
    .flatMap(dataCentre => dataCentre.worlds)
    .find(world => world.name === name);
  return world ? {place: name, worldId: world.id} : undefined;
}

export {AlertNotice, MarketAlertChecks};
