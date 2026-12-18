import {Doc} from '../db';
import {MarketItem, Quality} from './market-model';

// Where an alert looks: a region (by its id, "europe"), a data centre
// ("Light") or a world ("Odin"). An alert may mix them, since members can
// travel between data centres and regions.
interface AlertPlace {
  type: 'region' | 'data-centre' | 'world';
  name: string;
}

// The listing that set an alert off.
interface AlertHit {
  price: number;
  // The game's world id.
  world: number;
  quantity: number;
  // When it was found (ms since the epoch).
  at: number;
}

// What a member asks for: tell them when an item is listed at or below a
// price in any of the places.
interface AlertSettings {
  maxPrice: number;
  quality: Quality;
  places: AlertPlace[];
  // An email too, besides the site's notification.
  email: boolean;
}

// A member's market alert. Once it goes off it's paused (no new alert)
// until the cheapest listing is above the price again.
interface MarketAlertDoc extends Doc, AlertSettings {
  userId: string;
  item: Omit<MarketItem, 'category'>;
  paused: boolean;
  lastHit?: AlertHit;
}

// A member's alerts' ids (id: the member's), so the limit holds even when
// two are added at once.
interface AlertSlotsDoc extends Doc {
  ids: string[];
}

export {AlertHit, AlertPlace, AlertSettings, AlertSlotsDoc, MarketAlertDoc};
