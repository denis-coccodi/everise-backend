import request from 'supertest';
import {
  app,
  clearDb,
  clock,
  db,
  jobs,
  mail,
  universalis,
  usersClient,
} from '../utils';

const ODIN = 66;
const PHOENIX = 56;
const GILGAMESH = 63;
const START = new Date('2026-12-18T12:00:00Z');
const MINUTE = 60 * 1000;

const listing = (
  world: number | undefined,
  pricePerUnit: number,
  quantity = 1,
) => ({
  ...(world ? {worldID: world} : {}),
  pricePerUnit,
  quantity,
  hq: false,
  lastReviewTime: 1791940000,
});

let member: {token: string; email: string};

beforeEach(async () => {
  await clearDb();
  clock.now = START;
  universalis.status = 200;
  universalis.listings = {};
  universalis.requests = [];
  mail.sent = [];
  ({user: member} = await usersClient.registerRandomUser());
});

afterAll(() => {
  clock.now = undefined;
});

const later = (minutes: number) => {
  clock.now = new Date(clock.now!.getTime() + minutes * MINUTE);
};

const addAlert = async (
  alert: Record<string, unknown>,
  token = member.token,
) => {
  const response = await request(app)
    .post('/api/market/alerts')
    .set('authorization', `Token ${token}`)
    .send({
      alert: {
        item: 5111,
        maxPrice: 100,
        places: [{type: 'region', name: 'europe'}],
        ...alert,
      },
    });
  expect(response.status).toBe(201);
  return response.body.alert as {id: string};
};

const alertsOf = async (token = member.token) =>
  (
    await request(app)
      .get('/api/market/alerts')
      .set('authorization', `Token ${token}`)
  ).body.alerts;

const marketNotifications = async (token = member.token) =>
  (
    await request(app)
      .get('/api/notifications')
      .set('authorization', `Token ${token}`)
  ).body.notifications.filter((n: {type: string}) => n.type === 'market-alert');

const check = () => jobs.checkMarketAlerts!();

describe('market alert checks', () => {
  test('tell the member once when an item is listed at or below their price', async () => {
    const {id} = await addAlert({maxPrice: 100});
    universalis.listings['Europe:5111'] = [
      listing(PHOENIX, 120),
      listing(ODIN, 100, 3),
    ];

    await check();

    const [notification] = await marketNotifications();
    expect(notification).toMatchObject({
      type: 'market-alert',
      seen: false,
      actors: [],
      marketAlert: {
        alertId: id,
        item: {id: 5111, name: 'Iron Ore', icon: expect.any(Number)},
        price: 100,
        quantity: 3,
        world: 'Odin',
        maxPrice: 100,
      },
    });
    expect((await alertsOf())[0]).toMatchObject({
      paused: true,
      lastHit: {price: 100, world: ODIN, quantity: 3, at: START.toISOString()},
    });

    // Still that cheap later: no second notification.
    later(10);
    await check();
    expect(await marketNotifications()).toHaveLength(1);
  });

  test('wait for the price to go back above theirs, then tell them again', async () => {
    await addAlert({maxPrice: 100});
    universalis.listings['Europe:5111'] = [listing(ODIN, 90)];
    await check();

    later(10);
    universalis.listings['Europe:5111'] = [listing(ODIN, 150)];
    await check();
    expect((await alertsOf())[0].paused).toBe(false);

    later(10);
    universalis.listings['Europe:5111'] = [listing(ODIN, 80)];
    await check();
    const notifications = await marketNotifications();
    expect(
      notifications.map(
        (n: {marketAlert: {price: number}}) => n.marketAlert.price,
      ),
    ).toEqual([80, 90]);
  });

  test('re-arm when nobody lists the item any more', async () => {
    await addAlert({maxPrice: 100});
    universalis.listings['Europe:5111'] = [listing(ODIN, 90)];
    await check();

    later(10);
    universalis.listings['Europe:5111'] = [];
    await check();

    expect((await alertsOf())[0].paused).toBe(false);
  });

  test('look for the cheapest in every place, a world by its own listings', async () => {
    await addAlert({
      maxPrice: 100,
      places: [
        {type: 'region', name: 'europe'},
        {type: 'world', name: 'Gilgamesh'},
      ],
    });
    universalis.listings['Europe:5111'] = [listing(ODIN, 95)];
    // A world's listings don't name it.
    universalis.listings['Gilgamesh:5111'] = [listing(undefined, 70, 2)];

    await check();

    const [notification] = await marketNotifications();
    expect(notification.marketAlert).toMatchObject({
      price: 70,
      world: 'Gilgamesh',
      quantity: 2,
    });
    expect((await alertsOf())[0].lastHit.world).toBe(GILGAMESH);
  });

  test('read each place once for every item, and again only every 10 minutes', async () => {
    const other = (await usersClient.registerRandomUser()).user;
    await addAlert({item: 5111});
    await addAlert({item: 5057, quality: 'hq'});
    await addAlert({item: 19953}, other.token);

    await check();

    expect(universalis.requests.sort()).toEqual([
      'https://universalis.app/api/v2/Europe/5057?listings=1&entries=0&hq=true',
      'https://universalis.app/api/v2/Europe/5111,19953?listings=1&entries=0',
    ]);

    universalis.requests = [];
    later(2);
    await check();
    expect(universalis.requests).toEqual([]);

    later(8);
    await check();
    expect(universalis.requests).toHaveLength(2);
  });

  test('email the member when they asked for it', async () => {
    await addAlert({maxPrice: 100, email: true});
    await addAlert({item: 5057, maxPrice: 100});
    universalis.listings['Europe:5111'] = [listing(ODIN, 1250, 2)];
    universalis.listings['Europe:5057'] = [listing(ODIN, 50)];
    await request(app)
      .put(`/api/market/alerts/${(await alertsOf())[0].id}`)
      .set('authorization', `Token ${member.token}`)
      .send({
        alert: {
          maxPrice: 2000,
          places: [{type: 'region', name: 'europe'}],
          email: true,
        },
      });
    // Only the alert's email, not the sign-up's.
    mail.sent = [];

    await check();

    expect(await marketNotifications()).toHaveLength(2);
    expect(mail.sent).toHaveLength(1);
    const [email] = mail.sent;
    expect(email.to).toBe(member.email);
    expect(email.subject).toBe('Iron Ore: 1,250 gil on Odin');
    expect(email.text).toContain(
      'Iron Ore is on the market board for 1,250 gil each (2 of them) on Odin.',
    );
    expect(email.text).toContain('Your alert was for 2,000 gil or less.');
    expect(email.text).toContain('/market-history?item=5111&region=europe');
  });

  test('change nothing while Universalis is down', async () => {
    await addAlert({maxPrice: 100});
    universalis.listings['Europe:5111'] = [listing(ODIN, 90)];
    await check();

    later(10);
    universalis.status = 503;
    universalis.listings['Europe:5111'] = [listing(ODIN, 500)];
    await check();
    expect((await alertsOf())[0].paused).toBe(true);

    // Prices more than 20 minutes old aren't decided on.
    later(25);
    await check();
    expect((await alertsOf())[0].paused).toBe(true);

    universalis.status = 200;
    later(1);
    await check();
    expect((await alertsOf())[0].paused).toBe(false);
  });

  test('set off at most 3 alerts a run, and the rest on the next', async () => {
    for (const maxPrice of [100, 101, 102, 103, 104])
      await addAlert({maxPrice});
    universalis.listings['Europe:5111'] = [listing(ODIN, 50)];

    await check();
    expect(await marketNotifications()).toHaveLength(3);

    // The prices are still fresh: nothing is read again.
    universalis.requests = [];
    later(2);
    await check();
    expect(await marketNotifications()).toHaveLength(5);
    expect(universalis.requests).toEqual([]);
  });

  test('read nothing without alerts', async () => {
    await check();

    expect(universalis.requests).toEqual([]);
  });

  test("don't run twice at once", async () => {
    await addAlert({});
    universalis.listings['Europe:5111'] = [listing(ODIN, 50)];

    await Promise.all([check(), check()]);

    expect(universalis.requests).toHaveLength(1);
    expect(await marketNotifications()).toHaveLength(1);
    expect(await db.find('marketAlertChecks')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({id: 'lease', until: 0}),
      ]),
    );
  });
});
