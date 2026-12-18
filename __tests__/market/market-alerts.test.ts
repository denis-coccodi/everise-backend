import request from 'supertest';
import {createApp} from '../../src/app';
import {app, db, usersClient} from '../utils';

const ODIN = {type: 'world', name: 'Odin'};
const LIGHT = {type: 'data-centre', name: 'Light'};
const EUROPE = {type: 'region', name: 'europe'};
const NORTH_AMERICA = {type: 'region', name: 'north-america'};

let token: string;

beforeEach(async () => {
  ({
    user: {token},
  } = await usersClient.registerRandomUser());
});

const as = (method: 'get' | 'post' | 'put' | 'delete', path: string) =>
  request(app)
    [method](`/api/market/alerts${path}`)
    .set('authorization', `Token ${token}`);

const add = (alert: Record<string, unknown>) =>
  as('post', '').send({
    alert: {item: 5111, maxPrice: 900, places: [ODIN], ...alert},
  });

describe('market alerts', () => {
  test('are added, listed, changed and deleted', async () => {
    const added = await add({
      maxPrice: 1200,
      quality: 'hq',
      item: 5057,
      places: [EUROPE, NORTH_AMERICA, LIGHT, ODIN, ODIN],
      email: true,
    });

    expect(added.status).toBe(201);
    expect(added.body.alert).toStrictEqual({
      id: expect.any(String),
      item: {
        id: 5057,
        name: 'Iron Ingot',
        icon: expect.any(Number),
        canBeHq: true,
      },
      maxPrice: 1200,
      quality: 'hq',
      // Each place once.
      places: [EUROPE, NORTH_AMERICA, LIGHT, ODIN],
      email: true,
      paused: false,
      lastHit: null,
      createdAt: expect.any(String),
    });
    const {id} = added.body.alert;

    const listed = await as('get', '');
    expect(listed.status).toBe(200);
    expect(listed.body).toStrictEqual({
      alerts: [added.body.alert],
      limits: {alerts: 5, places: 10},
    });

    const changed = await as('put', `/${id}`).send({
      alert: {maxPrice: 1000, places: [LIGHT]},
    });
    expect(changed.status).toBe(200);
    expect(changed.body.alert).toMatchObject({
      id,
      item: {id: 5057},
      maxPrice: 1000,
      // Left out: back to the defaults.
      quality: 'all',
      email: false,
      places: [LIGHT],
      paused: false,
    });

    expect((await as('delete', `/${id}`)).status).toBe(204);
    expect((await as('get', '')).body.alerts).toEqual([]);
  });

  test('defaults to any quality and no email', async () => {
    const added = await add({});

    expect(added.body.alert).toMatchObject({quality: 'all', email: false});
  });

  test('are at most 5 a member, even when added at once', async () => {
    const answers = await Promise.all(
      Array.from({length: 7}, (_, i) => add({maxPrice: 100 + i})),
    );

    expect(answers.filter(r => r.status === 201)).toHaveLength(5);
    const refused = answers.filter(r => r.status === 422);
    expect(refused).toHaveLength(2);
    expect(refused[0].body.errors.body).toEqual([
      'You have 5 market alerts already. Delete one to add another.',
    ]);
    expect((await as('get', '')).body.alerts).toHaveLength(5);

    // Deleting one makes room again.
    const [first] = (await as('get', '')).body.alerts;
    await as('delete', `/${first.id}`);
    expect((await add({})).status).toBe(201);
  });

  test('are only for items the market board sells', async () => {
    const response = await add({item: 1});

    expect(response.status).toBe(422);
    expect(response.body.errors.body).toEqual([
      "The market board doesn't sell that item.",
    ]);
  });

  test('ask for high quality only of items that come in it', async () => {
    const response = await add({item: 5111, quality: 'hq'});

    expect(response.status).toBe(422);
    expect(response.body.errors.body).toEqual([
      "That item doesn't come in high quality.",
    ]);
  });

  test('look only in places the market board has', async () => {
    const response = await add({
      places: [
        {type: 'world', name: 'Nowhere'},
        {type: 'data-centre', name: 'Odin'},
        {type: 'region', name: 'Europe'},
      ],
    });

    expect(response.status).toBe(422);
    expect(response.body.errors.body).toEqual([
      "There's no world Nowhere, data centre Odin, region Europe on the market board.",
    ]);
  });

  test('check the price and places', async () => {
    const response = await as('post', '').send({
      alert: {item: 5111, maxPrice: 0, places: []},
    });
    const tooMany = await add({
      places: Array.from({length: 11}, () => ODIN),
    });
    const tooDear = await add({maxPrice: 1_000_000_000});

    expect(response.status).toBe(422);
    expect(response.body.errors.body).toEqual([
      'The price must be at least 1 gil.',
      'Pick at least one region, data centre or world.',
    ]);
    expect(tooMany.body.errors.body).toEqual([
      'Pick at most 10 regions, data centres or worlds.',
    ]);
    expect(tooDear.body.errors.body).toEqual([
      'No listing costs more than 999,999,999 gil.',
    ]);
  });

  test("can't be changed or deleted by someone else", async () => {
    const {id} = (await add({})).body.alert;
    ({
      user: {token},
    } = await usersClient.registerRandomUser());

    const changed = await as('put', `/${id}`).send({
      alert: {maxPrice: 1, places: [ODIN]},
    });
    const deleted = await as('delete', `/${id}`);

    expect(changed.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(deleted.body.errors.body).toEqual([
      'There is no such market alert.',
    ]);
    expect(await db.get('marketAlerts', id)).toBeDefined();
  });

  test('are for members only', async () => {
    const listed = await request(app).get('/api/market/alerts');
    const added = await request(app)
      .post('/api/market/alerts')
      .send({alert: {item: 5111, maxPrice: 1, places: [ODIN]}});

    expect(listed.status).toBe(401);
    expect(added.status).toBe(401);
  });

  test("aren't there with the feature switched off", async () => {
    const off = createApp(db, undefined, undefined, undefined, {features: []});

    const response = await request(off)
      .get('/api/market/alerts')
      .set('authorization', `Token ${token}`);

    expect(response.status).toBe(404);
  });
});
