import {z} from 'zod';
import {responseSchema} from '../api';

const JobLevelSchema = responseSchema(
  'JobLevel',
  z.strictObject({
    name: z.string(),
    level: z.number().int(),
    // Its framed icon (a game image, GET /api/images/:id), for every class
    // and job the game data knows by that name.
    icon: z.number().int().optional(),
    // Where the profile lists it: the Disciples of War and Magic, of the Hand
    // and Land, or the limited jobs.
    group: z.enum(['war-magic', 'hand-land', 'limited']),
  }),
);

// A member's character as their public Lodestone page shows it.
const LodestoneCharacterSchema = responseSchema(
  'LodestoneCharacter',
  z.strictObject({
    // The Lodestone's id, and the page's address.
    id: z.string(),
    url: z.string(),
    name: z.string(),
    world: z.string(),
    dataCentre: z.string(),
    // The title shown with their name, if they chose one.
    title: z.string().optional(),
    // The full-body picture, and the small face (the Lodestone's images).
    portrait: z.string(),
    face: z.string(),
    race: z.string(),
    clan: z.string(),
    // "♀" or "♂", as the Lodestone writes it.
    gender: z.string(),
    nameday: z.string(),
    guardian: z.string(),
    cityState: z.string(),
    grandCompany: z
      .strictObject({name: z.string(), rank: z.string()})
      .optional(),
    freeCompany: z.strictObject({id: z.string(), name: z.string()}).optional(),
    // What they had on when the page was last updated.
    activeJob: JobLevelSchema.optional(),
    // Every job and class they've levelled, highest first.
    jobs: z.array(JobLevelSchema),
  }),
);

const LodestoneCharacterResponse = responseSchema(
  'LodestoneCharacterResponse',
  z.strictObject({character: LodestoneCharacterSchema}),
);

export {LodestoneCharacterResponse};
