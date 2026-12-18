import {z} from 'zod';
import {isoDate, requestSchema, responseSchema} from '../api';
import {QUALITIES} from './daily-stats';
import {
  MAX_ALERT_PLACES,
  MAX_GIL,
  MAX_MARKET_ALERTS,
} from './market-alerts-service';

const PLACE_TYPES = ['region', 'data-centre', 'world'] as const;

const AlertPlace = z.strictObject({
  type: z.enum(PLACE_TYPES, {error: 'Pick a region, data centre or world.'}),
  // A region's id ("europe"), a data centre's name ("Light") or a world's
  // ("Odin").
  name: z.string().max(40),
});

const MarketAlertSettings = requestSchema(
  'MarketAlertSettings',
  z.object({
    maxPrice: z
      .number({error: 'Give the price in gil.'})
      .int({error: 'Give the price in whole gil.'})
      .min(1, {error: 'The price must be at least 1 gil.'})
      .max(MAX_GIL, {error: 'No listing costs more than 999,999,999 gil.'}),
    quality: z.enum(QUALITIES, {error: 'Pick all, nq or hq.'}).default('all'),
    places: z
      .array(AlertPlace)
      .min(1, {error: 'Pick at least one region, data centre or world.'})
      .max(MAX_ALERT_PLACES, {
        error: `Pick at most ${MAX_ALERT_PLACES} regions, data centres or worlds.`,
      }),
    email: z.boolean().default(false),
  }),
);

const NewMarketAlert = requestSchema(
  'NewMarketAlert',
  z.object({
    alert: MarketAlertSettings.extend({
      item: z.number({error: 'Pick an item.'}).int().min(1),
    }),
  }),
);

const MarketAlertUpdate = requestSchema(
  'MarketAlertUpdate',
  z.object({alert: MarketAlertSettings}),
);

const MarketAlertParams = z.object({
  id: z.string().max(64),
});

const MarketAlert = responseSchema(
  'MarketAlert',
  z.strictObject({
    id: z.string(),
    item: z.strictObject({
      id: z.number().int(),
      name: z.string(),
      // An id for GET /api/market/icons/:id.
      icon: z.number().int(),
      canBeHq: z.boolean(),
    }),
    maxPrice: z.number().int(),
    quality: z.enum(QUALITIES),
    places: z.array(AlertPlace),
    email: z.boolean(),
    // It went off and waits for the price to go back above maxPrice.
    paused: z.boolean(),
    // The listing that last set it off.
    lastHit: z
      .strictObject({
        price: z.number().int(),
        // The game's world id.
        world: z.number().int(),
        quantity: z.number().int(),
        at: isoDate,
      })
      .nullable(),
    createdAt: isoDate,
  }),
);

const MarketAlertsResponse = responseSchema(
  'MarketAlertsResponse',
  z.strictObject({
    alerts: z.array(MarketAlert),
    limits: z.strictObject({
      alerts: z.literal(MAX_MARKET_ALERTS),
      places: z.literal(MAX_ALERT_PLACES),
    }),
  }),
);

const MarketAlertResponse = responseSchema(
  'MarketAlertResponse',
  z.strictObject({alert: MarketAlert}),
);

export {
  MarketAlertParams,
  MarketAlertResponse,
  MarketAlertUpdate,
  MarketAlertsResponse,
  NewMarketAlert,
};
