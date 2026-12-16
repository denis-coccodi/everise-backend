import {Db} from '../db';
import {UpstreamError} from '../errors';
import {LodestoneCharacter, StoredLodestoneCharacter} from './lodestone-model';
import {characterOf, characterUrl, foundId, searchUrl} from './lodestone-page';

// How the app reaches the Lodestone; tests pass a fake.
type LodestoneFetch = (
  url: string,
) => Promise<{ok: boolean; status: number; text(): Promise<string>}>;

const CHARACTERS = 'lodestoneCharacters';
// A character's page changes slowly: read again after a day.
const KEPT_MS = 24 * 60 * 60 * 1000;
// A name the Lodestone doesn't know is asked again sooner: a new character
// shows up in its search within hours.
const NOT_FOUND_KEPT_MS = 60 * 60 * 1000;

// Members' characters as the Lodestone shows them, kept so it's asked at
// most once a day per character.
class LodestoneService {
  constructor(
    private readonly db: Db,
    private readonly fetchFn: LodestoneFetch,
    private readonly now: () => Date,
  ) {}

  // The character, or null where the Lodestone has none of that name on
  // that world. If the Lodestone can't be read, what was kept is answered,
  // however old.
  async character(
    name: string,
    world: string,
  ): Promise<LodestoneCharacter | null> {
    const key = `${name}@${world}`.toLowerCase();
    const stored = await this.db.get<StoredLodestoneCharacter>(CHARACTERS, key);
    const age = stored ? this.now().getTime() - stored.fetchedAt : Infinity;
    if (stored && age < (stored.character ? KEPT_MS : NOT_FOUND_KEPT_MS)) {
      return stored.character;
    }
    let character: LodestoneCharacter | null;
    try {
      character = await this.read(name, world);
    } catch (error) {
      if (stored) return stored.character;
      throw error;
    }
    await this.db.set(CHARACTERS, key, {
      character,
      fetchedAt: this.now().getTime(),
    });
    return character;
  }

  private async read(name: string, world: string) {
    const id = foundId(await this.page(searchUrl(name, world)), name, world);
    if (!id) return null;
    const character = characterOf(id, await this.page(characterUrl(id)));
    if (!character) {
      throw new UpstreamError(
        "The Lodestone's character page couldn't be read. Try again later.",
      );
    }
    return character;
  }

  private async page(url: string) {
    const response = await this.fetchFn(url).catch(() => undefined);
    if (!response?.ok) {
      throw new UpstreamError(
        "The Lodestone isn't answering (it may be under maintenance). Try again later.",
      );
    }
    return response.text();
  }
}

export {LodestoneFetch, LodestoneService};
