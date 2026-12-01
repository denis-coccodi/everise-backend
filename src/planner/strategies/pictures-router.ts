import * as express from 'express';
import {z} from 'zod';
import {route} from '../../api';
import {NotFoundError} from '../../errors';
import {FileStore} from '../../files';

// Where the pictures are kept in R2: under this prefix, by the paths wtfdig
// uses (a fight's folder, sometimes a folder per strategy in it).
const PREFIX = 'wtfdig';
// Their names change when wtfdig redraws one, so a day is enough.
const PICTURE_CACHE_CONTROL = 'public, max-age=86400';

const notAPicture = "That isn't a fight strategy picture.";
const fight = z.string().regex(/^[a-z0-9]+$/, {error: notAPicture});
const folder = z.string().regex(/^[\w-]+$/, {error: notAPicture});
const name = z.string().regex(/^[\w.-]+\.webp$/, {error: notAPicture});

// The fight strategy pictures from wtfdig (https://wtfdig.info, whose author
// allows their use with credit; the page credits it), uploaded to R2 by the
// frontend's import (scripts/wtfdig-import.mjs) and shown by the planner
// next to each death.
class PicturesRouter {
  constructor(private readonly files: FileStore) {}

  get router() {
    const router = express.Router();
    const send = async (res: express.Response, key: string) => {
      const data = await this.files.get(`${PREFIX}/${key}`);
      if (!data) throw new NotFoundError('picture');
      res
        .type('image/webp')
        .set('Cache-Control', PICTURE_CACHE_CONTROL)
        .send(Buffer.from(data));
    };
    const responses = {
      200: {description: 'The picture.', contentType: 'image/*'},
    } as const;

    route(
      router,
      {
        method: 'get',
        path: '/planner/pictures/:fight/:name',
        summary: "A fight strategy's picture (from wtfdig)",
        params: z.object({fight, name}),
        responses,
      },
      async (req, res) => send(res, `${req.params.fight}/${req.params.name}`),
    );
    route(
      router,
      {
        method: 'get',
        path: '/planner/pictures/:fight/:folder/:name',
        summary: "A fight strategy's picture, in a strategy's folder",
        params: z.object({fight, folder, name}),
        responses,
      },
      async (req, res) =>
        send(
          res,
          `${req.params.fight}/${req.params.folder}/${req.params.name}`,
        ),
    );
    return router;
  }
}

export {PicturesRouter};
