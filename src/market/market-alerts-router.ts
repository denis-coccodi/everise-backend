import * as express from 'express';
import {StatusCodes} from 'http-status-codes';
import {route} from '../api';
import {Auth} from '../middleware';
import {MarketAlertDoc} from './market-alert-model';
import {
  MAX_ALERT_PLACES,
  MAX_MARKET_ALERTS,
  MarketAlertsService,
} from './market-alerts-service';
import {
  MarketAlertParams,
  MarketAlertResponse,
  MarketAlertUpdate,
  MarketAlertsResponse,
  NewMarketAlert,
} from './market-alerts-schemas';

// A member's market alerts: an item, the most they'd pay, and where.
class MarketAlertsRouter {
  constructor(
    private readonly auth: Auth,
    private readonly alerts: MarketAlertsService,
  ) {}

  get router() {
    const router = express.Router();

    route(
      router,
      {
        method: 'get',
        path: '/market/alerts',
        summary: "The member's market alerts",
        auth: this.auth.required,
        responses: {
          200: {description: 'The alerts.', schema: MarketAlertsResponse},
        },
      },
      async (req, res) => {
        const alerts = await this.alerts.list(req.user!.id);
        res.json({
          alerts: alerts.map(alertDto),
          limits: {alerts: MAX_MARKET_ALERTS, places: MAX_ALERT_PLACES},
        });
      },
    );

    route(
      router,
      {
        method: 'post',
        path: '/market/alerts',
        summary: 'Adds a market alert',
        auth: this.auth.required,
        body: NewMarketAlert,
        responses: {
          201: {description: 'The alert.', schema: MarketAlertResponse},
        },
      },
      async (req, res) => {
        const {item, ...settings} = req.body.alert;
        const alert = await this.alerts.create(req.user!.id, item, settings);
        res.status(StatusCodes.CREATED).json({alert: alertDto(alert)});
      },
    );

    route(
      router,
      {
        method: 'put',
        path: '/market/alerts/:id',
        summary:
          "Changes a market alert's price, places or email, and re-arms it",
        auth: this.auth.required,
        params: MarketAlertParams,
        body: MarketAlertUpdate,
        responses: {
          200: {description: 'The alert.', schema: MarketAlertResponse},
        },
      },
      async (req, res) => {
        const alert = await this.alerts.update(
          req.user!.id,
          req.params.id,
          req.body.alert,
        );
        res.json({alert: alertDto(alert)});
      },
    );

    route(
      router,
      {
        method: 'delete',
        path: '/market/alerts/:id',
        summary: 'Deletes a market alert',
        auth: this.auth.required,
        params: MarketAlertParams,
        responses: {204: {description: 'Deleted.'}},
      },
      async (req, res) => {
        await this.alerts.remove(req.user!.id, req.params.id);
        res.sendStatus(StatusCodes.NO_CONTENT);
      },
    );

    return router;
  }
}

function alertDto(alert: MarketAlertDoc) {
  const {id, item, maxPrice, quality, places, email, paused, lastHit} = alert;
  return {
    id,
    item,
    maxPrice,
    quality,
    places,
    email,
    paused,
    lastHit: lastHit ? {...lastHit, at: new Date(lastHit.at)} : null,
    createdAt: alert.createdAt,
  };
}

export {MarketAlertsRouter};
