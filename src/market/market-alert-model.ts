import {Doc} from '../db';
import {MarketItem, Quality} from './market-model';

// Where an alert looks: a region (by its id, "europe"), a data centre
// ("Light") or a world ("Odin"). An alert may mix them, since members can
// travel between data centres and regions.
interface AlertPlace {
  type: 'region' | 'data-centre' | 'world';
  name: string;
}

// The cheapest listing of an item somewhere.
interface CheapestListing {
  price: number;
  // The game's world id.
  world: number;
  quantity: number;
}

// The listing that set an alert off.
interface AlertHit extends CheapestListing {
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

// The prices the checks read last (one document, id `prices`): per place
// and quality (`<Universalis place>|<quality>`), when they were read and
// each item's cheapest listing there (null: none listed).
interface AlertPricesDoc extends Doc {
  groups: Record<
    string,
    {at: number; items: Record<string, CheapestListing | null>}
  >;
}

export {
  AlertHit,
  AlertPlace,
  AlertPricesDoc,
  AlertSettings,
  AlertSlotsDoc,
  CheapestListing,
  MarketAlertDoc,
};
