import {Db} from '../db';
import {NotFoundError, ValidationError} from '../errors';
import {MarketItems} from './market-items';
import {marketRegions} from './market-regions';
import {
  AlertPlace,
  AlertSettings,
  AlertSlotsDoc,
  MarketAlertDoc,
} from './market-alert-model';

// Alerts a member may keep, and places one alert may look in.
const MAX_MARKET_ALERTS = 5;
const MAX_ALERT_PLACES = 10;
// The most gil a character can hold.
const MAX_GIL = 999_999_999;

const ALERTS = 'marketAlerts';
const SLOTS = 'marketAlertSlots';

// Members' market alerts: an item, a price and where to look.
class MarketAlertsService {
  constructor(
    private readonly db: Db,
    private readonly items: MarketItems,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  // The member's alerts, the oldest first.
  async list(userId: string): Promise<MarketAlertDoc[]> {
    return this.db.find<MarketAlertDoc>(ALERTS, {
      where: [{field: 'userId', op: '==', value: userId}],
      orderBy: [{field: 'createdAt', direction: 'asc'}],
    });
  }

  async create(
    userId: string,
    itemId: number,
    settings: AlertSettings,
  ): Promise<MarketAlertDoc> {
    const [item] = await this.items.byIds([itemId]);
    if (!item) {
      throw new ValidationError(["The market board doesn't sell that item."]);
    }
    checkSettings(settings, item.canBeHq);

    // The slot first: two alerts added at once can't both pass the limit.
    const id = this.newId();
    const slots = await this.db.addToSet<AlertSlotsDoc>(
      SLOTS,
      userId,
      'ids',
      id,
      {
        max: MAX_MARKET_ALERTS,
        create: true,
      },
    );
    if (!slots?.ids.includes(id)) {
      throw new ValidationError([
        `You have ${MAX_MARKET_ALERTS} market alerts already. Delete one to add another.`,
      ]);
    }
    try {
      return await this.db.set<MarketAlertDoc>(ALERTS, id, {
        userId,
        item: {
          id: item.id,
          name: item.name,
          icon: item.icon,
          canBeHq: item.canBeHq,
        },
        ...settings,
        places: uniquePlaces(settings.places),
        paused: false,
      });
    } catch (error) {
      await this.db.removeFromSet(SLOTS, userId, 'ids', id);
      throw error;
    }
  }

  // New settings start the alert over: it may go off again at once.
  async update(
    userId: string,
    id: string,
    settings: AlertSettings,
  ): Promise<MarketAlertDoc> {
    const alert = await this.ownAlert(userId, id);
    checkSettings(settings, alert.item.canBeHq);
    const updated = await this.db.update<MarketAlertDoc>(ALERTS, id, {
      ...settings,
      places: uniquePlaces(settings.places),
      paused: false,
    });
    return updated ?? alert;
  }

  async remove(userId: string, id: string) {
    await this.ownAlert(userId, id);
    await this.db.delete(ALERTS, id);
    await this.db.removeFromSet(SLOTS, userId, 'ids', id);
  }

  private async ownAlert(userId: string, id: string) {
    const alert = await this.db.get<MarketAlertDoc>(ALERTS, id);
    if (alert?.userId !== userId) {
      throw new NotFoundError('There is no such market alert.');
    }
    return alert;
  }
}

function checkSettings(settings: AlertSettings, canBeHq: boolean) {
  const problems: string[] = [];
  if (settings.quality === 'hq' && !canBeHq) {
    problems.push("That item doesn't come in high quality.");
  }
  const unknown = settings.places.filter(place => !isPlace(place));
  if (unknown.length) {
    problems.push(
      `There's no ${unknown.map(placeName).join(', ')} on the market board.`,
    );
  }
  if (problems.length) throw new ValidationError(problems);
}

function isPlace({type, name}: AlertPlace) {
  const regions = marketRegions();
  switch (type) {
    case 'region':
      return regions.some(region => region.id === name);
    case 'data-centre':
      return regions.some(region =>
        region.dataCentres.some(dataCentre => dataCentre.name === name),
      );
    case 'world':
      return regions.some(region =>
        region.dataCentres.some(dataCentre =>
          dataCentre.worlds.some(world => world.name === name),
        ),
      );
  }
}

function placeName({type, name}: AlertPlace) {
  return `${type.replace('-', ' ')} ${name}`;
}

function uniquePlaces(places: AlertPlace[]) {
  const seen = new Set<string>();
  return places.filter(({type, name}) => {
    const key = `${type}:${name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export {
  ALERTS as MARKET_ALERTS,
  SLOTS as MARKET_ALERT_SLOTS,
  MAX_ALERT_PLACES,
  MAX_GIL,
  MAX_MARKET_ALERTS,
  MarketAlertsService,
};
