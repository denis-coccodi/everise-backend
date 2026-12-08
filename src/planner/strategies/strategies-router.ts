import * as express from 'express';
import {StatusCodes} from 'http-status-codes';
import {z} from 'zod';
import {route} from '../../api';
import {NotFoundError} from '../../errors';
import {FileStore} from '../../files';
import {StrategyFightResponse, StrategyIndexResponse} from './strategy-schemas';

// Where the data is kept in R2, by .github/workflows/wtfdig.yaml.
const PREFIX = 'wtfdig-data';
// The workflow updates it once a day at most.
const CACHE_CONTROL = 'public, max-age=3600';

const fight = z
  .string()
  .regex(/^(?!index$)[a-z0-9]+$/, {error: "That isn't a fight wtfdig covers."});

// The fight strategies from wtfdig (https://wtfdig.info, MIT), read from its
// fight files by scripts/wtfdig-import.mjs and uploaded to R2 by the wtfdig
// workflow; the planner's deaths section judges deaths by them.
class StrategiesRouter {
  constructor(private readonly files: FileStore) {}

  get router() {
    const router = express.Router();
    const send = async (res: express.Response, name: string) => {
      const data = await this.files.get(`${PREFIX}/${name}.json`);
      if (!data) throw new NotFoundError('No strategies for that fight yet.');
      res
        .status(StatusCodes.OK)
        .set('Cache-Control', CACHE_CONTROL)
        .json(JSON.parse(new TextDecoder().decode(data)));
    };

    route(
      router,
      {
        method: 'get',
        path: '/planner/strategies',
        summary: 'The fights wtfdig has strategies for',
        responses: {
          200: {description: 'The fights.', schema: StrategyIndexResponse},
        },
      },
      async (_req, res) => send(res, 'index'),
    );
    route(
      router,
      {
        method: 'get',
        path: '/planner/strategies/:fight',
        summary: "A fight's strategies (from wtfdig)",
        params: z.object({fight}),
        responses: {
          200: {description: 'The strategies.', schema: StrategyFightResponse},
        },
      },
      async (req, res) => send(res, req.params.fight),
    );
    return router;
  }
}

export {StrategiesRouter};
