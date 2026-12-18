import {UniversalisFetch} from './universalis';
import {Quality} from './market-model';
import {CheapestListing} from './market-alert-model';

const UNIVERSALIS_URL = 'https://universalis.app/api/v2';
const HEADERS = {'User-Agent': 'Everise (https://everise.dev)'};
// Item ids Universalis takes in one request.
const ITEMS_PER_REQUEST = 100;

// The cheapest listing of each item in a place (a region, data centre or
// world, as Universalis names it), in one request per 100 items: none for
// an item nobody lists there. Null when Universalis can't answer.
async function cheapestListings(
  fetchListings: UniversalisFetch,
  place: string,
  quality: Quality,
  itemIds: number[],
  worldId?: number,
): Promise<Record<string, CheapestListing | null> | null> {
  const found: Record<string, CheapestListing | null> = {};
  for (let i = 0; i < itemIds.length; i += ITEMS_PER_REQUEST) {
    const ids = itemIds.slice(i, i + ITEMS_PER_REQUEST);
    const hq = quality === 'all' ? '' : `&hq=${quality === 'hq'}`;
    const url =
      `${UNIVERSALIS_URL}/${encodeURIComponent(place)}/${ids.join(',')}` +
      `?listings=1&entries=0${hq}`;
    const response = await fetchListings(url, {headers: HEADERS}).catch(
      () => null,
    );
    // None of the items is sold on the market board.
    if (response?.status === 404) {
      ids.forEach(id => (found[id] = null));
      continue;
    }
    if (!response?.ok) {
      console.error(
        `Market alerts: Universalis answered ${response?.status ?? 'nothing'} for ${url}`,
      );
      return null;
    }
    const body = asRecord(await response.json());
    // One item answers itself; several answer an `items` map.
    const items =
      ids.length === 1 ? {[ids[0]]: body} : asRecord(body.items ?? {});
    for (const id of ids) {
      found[id] = cheapest(asRecord(items[id] ?? {}), worldId);
    }
  }
  return found;
}

function cheapest(
  item: Record<string, unknown>,
  worldId: number | undefined,
): CheapestListing | null {
  const [listing] = Array.isArray(item.listings) ? item.listings : [];
  if (!listing) return null;
  const entry = asRecord(listing);
  // A world's own listings don't name it.
  const world = Number(entry.worldID ?? worldId ?? item.worldID);
  const price = Number(entry.pricePerUnit);
  const quantity = Number(entry.quantity);
  if (!(world > 0 && price >= 0 && quantity > 0)) return null;
  return {price, world, quantity};
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

export {cheapestListings};
