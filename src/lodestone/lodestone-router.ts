import * as express from 'express';
import {route} from '../api';
import {NotFoundError} from '../errors';
import {Auth} from '../middleware';
import {DutiesService} from '../duties';
import {UsersService} from '../users';
import {JobLevel} from './lodestone-model';
import {LodestoneCharacterResponse} from './lodestone-schemas';
import {LodestoneService} from './lodestone-service';

// A member's character, from the Lodestone, for their profile page.
class LodestoneRouter {
  constructor(
    private readonly auth: Auth,
    private readonly usersService: UsersService,
    private readonly lodestone: LodestoneService,
    private readonly duties: DutiesService,
  ) {}

  // Each combat job's icon (a game image, GET /api/images/:id), by the
  // name the Lodestone gives it. Classes, crafters and gatherers have none.
  private async withIcons() {
    const icons = new Map(
      (await this.duties.getJobs()).jobs.map(job => [
        job.name.toLowerCase(),
        job.icon,
      ]),
    );
    return (job: JobLevel) => {
      const icon = icons.get(job.name.toLowerCase());
      return icon ? {...job, icon} : job;
    };
  }

  get router() {
    const router = express.Router();

    route(
      router,
      {
        method: 'get',
        path: '/profiles/:id/character',
        summary: "A member's character, as the Lodestone shows them",
        auth: this.auth.required,
        responses: {
          200: {
            description: 'The character.',
            schema: LodestoneCharacterResponse,
          },
        },
      },
      async (req, res) => {
        const member = await this.usersService.findUser(req.params.id);
        if (!member)
          throw new NotFoundError(`user "${req.params.id}" not found`);
        if (!member.characterName || !member.server) {
          throw new NotFoundError(
            `${member.username} hasn't entered their character.`,
          );
        }
        const character = await this.lodestone.character(
          member.characterName,
          member.server,
        );
        if (!character) {
          throw new NotFoundError(
            `The Lodestone has no ${member.characterName} on ${member.server}. Check the name and world in the settings.`,
          );
        }
        const withIcon = await this.withIcons();
        res.json({
          character: {
            ...character,
            ...(character.activeJob
              ? {activeJob: withIcon(character.activeJob)}
              : {}),
            jobs: character.jobs.map(withIcon),
          },
        });
      },
    );

    return router;
  }
}

export {LodestoneRouter};
