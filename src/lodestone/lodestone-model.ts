import {Doc} from '../db';

// A job (or a class not yet turned into one) and its level.
interface JobLevel {
  name: string;
  level: number;
}

// A character as their public Lodestone page shows them.
interface LodestoneCharacter {
  // The Lodestone's id, and the page's address.
  id: string;
  url: string;
  name: string;
  world: string;
  dataCentre: string;
  // The title shown with their name, if they chose one.
  title?: string;
  // The full-body picture, and the small face.
  portrait: string;
  face: string;
  race: string;
  clan: string;
  gender: string;
  nameday: string;
  guardian: string;
  cityState: string;
  grandCompany?: {name: string; rank: string};
  freeCompany?: {id: string; name: string};
  // What they had on when the page was last updated.
  activeJob?: JobLevel;
  // Every job and class they've levelled, highest first.
  jobs: JobLevel[];
}

// Kept per character ("<name>@<world>", lower case): what the Lodestone
// showed, or null where it has no such character.
interface StoredLodestoneCharacter extends Doc {
  character: LodestoneCharacter | null;
  fetchedAt: number;
}

export {JobLevel, LodestoneCharacter, StoredLodestoneCharacter};
