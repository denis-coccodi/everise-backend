import request from 'supertest';
import {clock, lodestone, usersClient} from '../utils';
import {app} from '../utils/app';
import {FakeCharacter} from '../utils/fake-lodestone';

const HOUR = 60 * 60 * 1000;

const rose: FakeCharacter = {
  id: '63134759',
  name: "Ro'se Rya",
  world: 'Odin',
  dataCentre: 'Light',
  title: 'The Fresh',
  freeCompany: 'Everise',
  jobs: [
    ['Paladin / Gladiator', 90],
    ['Scholar', '-'],
    ['Machinist', 100],
    ['Blue Mage (Limited Job)', 80],
    ['Carpenter', 70],
    ['Miner', 60],
    ['Gladiator', 30],
  ],
  active: 'Machinist',
};

// A member with that character, and their token.
async function memberWith(characterName?: string, server?: string) {
  const {user} = await usersClient.registerRandomUser();
  if (characterName) {
    await request(app)
      .put('/api/user')
      .set('Authorization', `Token ${user.token}`)
      .send({user: {characterName, server}})
      .expect(200);
  }
  return user;
}

const characterOf = (id: string, token?: string) => {
  const req = request(app).get(`/api/profiles/${id}/character`);
  return token ? req.set('Authorization', `Token ${token}`) : req;
};

describe('GET /api/profiles/:id/character', () => {
  beforeAll(async () => {
    // The game's jobs, with their icons.
    await request(app)
      .post('/api/duties/refresh')
      .set('X-Refresh-Key', process.env.DUTIES_REFRESH_KEY!)
      .expect(200);
  });
  beforeEach(() => {
    lodestone.reset();
    lodestone.characters = [
      rose,
      {...rose, id: '2', name: "Ro'se Rya", world: 'Phoenix'},
    ];
    clock.now = new Date('2026-12-16T12:00:00Z');
  });
  afterAll(() => {
    clock.now = undefined;
  });

  test("answers a member's character as the Lodestone shows them", async () => {
    const member = await memberWith("Ro'se Rya", 'Odin');

    const response = await characterOf(member.id, member.token);

    expect(response.status).toBe(200);
    expect(response.body.character).toEqual({
      id: '63134759',
      url: 'https://eu.finalfantasyxiv.com/lodestone/character/63134759/',
      name: "Ro'se Rya",
      world: 'Odin',
      dataCentre: 'Light',
      title: 'The Fresh',
      portrait: 'https://img2.finalfantasyxiv.com/f/63134759l0.jpg?1',
      face: 'https://img2.finalfantasyxiv.com/f/63134759c0.jpg?1',
      race: "Miqo'te",
      clan: 'Seeker of the Sun',
      gender: '♀',
      nameday: '12th Sun of the 2nd Umbral Moon',
      guardian: 'Menphina, the Lover',
      cityState: 'Limsa Lominsa',
      grandCompany: {name: 'Maelstrom', rank: 'Storm Captain'},
      freeCompany: {id: '9232', name: 'Everise'},
      // The game's icons for the jobs it knows (the fake has no machinist).
      activeJob: {name: 'Machinist', level: 100, group: 'war-magic'},
      jobs: [
        {name: 'Machinist', level: 100, group: 'war-magic'},
        {name: 'Paladin', level: 90, icon: 62119, group: 'war-magic'},
        {name: 'Blue Mage', level: 80, icon: 62136, group: 'limited'},
        // Crafters, gatherers and classes too.
        {name: 'Carpenter', level: 70, icon: 62108, group: 'hand-land'},
        {name: 'Miner', level: 60, icon: 62116, group: 'hand-land'},
        {name: 'Gladiator', level: 30, icon: 62101, group: 'war-magic'},
      ],
    });
  });

  test('another member may look too; guests may not', async () => {
    const member = await memberWith("Ro'se Rya", 'Odin');
    const other = await memberWith();

    expect((await characterOf(member.id, other.token)).status).toBe(200);
    expect((await characterOf(member.id)).status).toBe(401);
  });

  test('asks the Lodestone once a day per character', async () => {
    // On Phoenix: no other test asked for it, so nothing is kept yet.
    const member = await memberWith("Ro'se Rya", 'Phoenix');

    await characterOf(member.id, member.token);
    await characterOf(member.id, member.token);
    expect(lodestone.requests).toHaveLength(2);

    clock.now = new Date(clock.now!.getTime() + 25 * HOUR);
    await characterOf(member.id, member.token);
    expect(lodestone.requests).toHaveLength(4);
  });

  test("answers what it kept while the Lodestone can't be read, and a 502 without", async () => {
    const member = await memberWith("Ro'se Rya", 'Odin');
    await characterOf(member.id, member.token);
    clock.now = new Date(clock.now!.getTime() + 25 * HOUR);
    lodestone.status = 503;

    const kept = await characterOf(member.id, member.token);
    expect(kept.status).toBe(200);
    expect(kept.body.character.name).toBe("Ro'se Rya");

    const other = await memberWith('Avar Kriss', 'Odin');
    const down = await characterOf(other.id, other.token);
    expect(down.status).toBe(502);
    expect(down.body.errors.body).toEqual([
      "The Lodestone isn't answering (it may be under maintenance). Try again later.",
    ]);
  });

  test('says so when the Lodestone has no such character, asking again after an hour', async () => {
    const member = await memberWith('Avar Kriss', 'Odin');

    const response = await characterOf(member.id, member.token);
    expect(response.status).toBe(404);
    expect(response.body.errors.body).toEqual([
      'The Lodestone has no Avar Kriss on Odin. Check the name and world in the settings.',
    ]);

    await characterOf(member.id, member.token);
    expect(lodestone.requests).toHaveLength(1);
    clock.now = new Date(clock.now!.getTime() + 2 * HOUR);
    await characterOf(member.id, member.token);
    expect(lodestone.requests).toHaveLength(2);
  });

  test("says so for a member who hasn't entered a character, or isn't one", async () => {
    const member = await memberWith();

    const none = await characterOf(member.id, member.token);
    expect(none.status).toBe(404);
    expect(none.body.errors.body).toEqual([
      `${member.username} hasn't entered their character.`,
    ]);
    expect((await characterOf('nobody', member.token)).status).toBe(404);
    expect(lodestone.requests).toEqual([]);
  });
});
