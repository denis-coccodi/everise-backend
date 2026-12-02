import 'jest-extended';
import request from 'supertest';
import {app, clearDb, clock, fflogs, fflogsReport, usersClient} from '../utils';
import {fflogsPull} from '../utils/fflogs-pulls';
import {refreshGameData} from '../utils/planner-game-data';

const CODE = 'aBcD1234eFgH5678';

let token: string;
const load = (pull: number | string = 3) =>
  request(app)
    .get(`/api/planner/reports/${CODE}/pulls/${pull}`)
    .set('authorization', `Token ${token}`);
const pullQueries = () =>
  fflogs.queries.filter(q => q.query.includes('events('));

beforeEach(async () => {
  await clearDb();
  fflogs.reset();
  fflogs.reports[CODE] = fflogsReport();
  fflogs.pulls[`${CODE}:3`] = fflogsPull();
  clock.now = new Date('2026-10-21T12:00:00Z');
  token = (await usersClient.registerRandomUser()).user.token;
  expect((await refreshGameData()).status).toBe(200);
});

afterAll(() => {
  clock.now = undefined;
});

describe('GET /api/planner/reports/:code/pulls/:pullId', () => {
  test('lets each guest read 10 new pulls an hour, and members as many as they like', async () => {
    const asGuest = (address: string) =>
      request(app)
        .get(`/api/planner/reports/${CODE}/pulls/3`)
        .set('cf-connecting-ip', address);

    // Read from FFLogs each time here: in the Worker, a finished pull is
    // cached and costs nothing again.
    for (let i = 0; i < 10; i++) {
      const response = await asGuest('203.0.113.1');
      expect(response.status).toBe(200);
      expect(response.body.players).not.toBeEmpty();
    }
    const refused = await asGuest('203.0.113.1');

    expect(refused.status).toBe(429);
    expect(refused.body.errors.body[0]).toContain('10 new pulls this hour');
    expect(pullQueries()).toHaveLength(10);
    expect((await asGuest('203.0.113.2')).status).toBe(200);
    expect((await load()).status).toBe(200);
  });

  test("answers the pull's players, with their HP and stats", async () => {
    const response = await load();

    expect(response.status).toBe(200);
    expect(pullQueries()[0].variables).toEqual({
      code: CODE,
      pull: 3,
      start: null,
      end: null,
    });
    expect(response.body).toMatchObject({
      code: CODE,
      pullId: 3,
      startedAt: '2026-10-20T19:10:00.000Z',
      durationMs: 500_000,
    });
    expect(response.body.players).toHaveLength(8);
    expect(response.body.players[0]).toEqual({
      id: 1,
      name: 'Player 1',
      job: 'PLD',
      role: 'tank',
      maxHp: 325_090,
      maxMp: null,
      mp: [],
      stats: expect.objectContaining({
        level: 100,
        vitality: 7_119,
        tenacity: 420,
      }),
    });
    expect(response.body.players[7]).toMatchObject({maxHp: null, stats: null});
  });

  test("reads each player's MP as they cast, where it changed", async () => {
    const response = await load();

    expect(pullQueries()[0].query).toContain(
      'dataType: Casts, hostilityType: Friendlies, includeResources: true',
    );
    expect(response.body.players[2]).toMatchObject({
      maxMp: 10_000,
      mp: [
        {at: 1_000, mp: 10_000},
        {at: 2_390, mp: 9_000},
      ],
    });
  });

  test('lists the damage the players took from every source, the environment included, and where they stood', async () => {
    const response = await load();

    expect(response.body.damage).toEqual([
      {
        at: 5_000,
        target: 1,
        source: 13,
        action: 45956,
        damageType: 'magic',
        amount: 4_000,
        unmitigated: 156_831,
        mitigated: 53_653,
        absorbed: 99_178,
        overkill: 0,
        multiplier: 0.66,
        tick: false,
        statuses: [1193, 48, 297],
        hp: 321_090,
        // FFLogs gives hundredths of a yalm.
        position: {x: 99.96, y: 93.43},
        // The boss, as it cast it.
        sourcePosition: {x: 100, y: 90},
      },
      // Combined DoTs: the log has no damage type or position for it.
      expect.objectContaining({
        at: 20_000,
        damageType: null,
        tick: true,
        position: null,
      }),
    ]);
    expect(response.body.enemies).toEqual([
      {id: -1, name: 'Environment', boss: false},
      {id: 13, name: 'Vamp Fatale', boss: true},
    ]);
  });

  test('gives each hit where the enemy that dealt it stood: each orb of many where it popped', async () => {
    // Two orbs, instances 1 and 2 of enemy 14, pop at 30 s (casting
    // Killer Voice) at the west and the east; each hits a player.
    const pull = fflogsPull();
    const t = (ms: number) => 600_000 + ms;
    const pop = (instance: number, x: number) => ({
      timestamp: t(30_000),
      type: 'cast',
      sourceID: 14,
      sourceInstance: instance,
      targetID: -1,
      abilityGameID: 45956,
      sourceResources: {x, y: 10000},
    });
    const hit = (instance: number, target: number) => ({
      ...pull.events.damage.find(e => e.type === 'damage'),
      timestamp: t(30_500),
      sourceID: 14,
      sourceInstance: instance,
      targetID: target,
    });
    pull.events.enemyCasts.push(pop(1, 9000), pop(2, 11000));
    pull.events.damage.push(hit(1, 2), hit(2, 3));
    fflogs.pulls[`${CODE}:3`] = pull;
    await clearDb();
    token = (await usersClient.registerRandomUser()).user.token;

    const damage = (await load()).body.damage as {
      at: number;
      target: number;
      sourcePosition: unknown;
    }[];
    const orbHits = damage.filter(h => h.at === 30_500);
    expect(orbHits.map(h => [h.target, h.sourcePosition])).toEqual([
      [2, {x: 90, y: 100}],
      [3, {x: 110, y: 100}],
    ]);
  });

  test("gives an Ultimate's phases where they began, as FFLogs names them, and other fights none", async () => {
    expect((await load()).body.phases).toEqual([]);

    // Pulled at 600,000; P2 from 2:27.5. FFLogs names phase 1 only.
    fflogs.pulls[`${CODE}:3`] = {
      ...fflogsPull(),
      encounterID: 1079,
      phaseTransitions: [
        {id: 1, startTime: 600_000},
        {id: 2, startTime: 747_500},
      ],
      phaseNames: [{id: 1, name: 'P1: Fatebreaker', isIntermission: false}],
    };
    await clearDb();
    token = (await usersClient.registerRandomUser()).user.token;

    expect((await load()).body.phases).toEqual([
      {at: 0, name: 'P1: Fatebreaker', intermission: false},
      {at: 147_500, name: 'Phase 2', intermission: false},
    ]);
  });

  test("gives the party's Limit Break gauge where it changed", async () => {
    expect((await load()).body.limitBreakGauge).toEqual([]);

    // Three bars, filling from the pull's start (600,000), spent at 4:00.
    const pull = fflogsPull();
    const gauge = (ms: number, value: number) => ({
      timestamp: 600_000 + ms,
      type: 'limitbreakupdate',
      value,
      bars: 3,
    });
    pull.events.limitBreak = [
      gauge(2_000, 220),
      gauge(200_000, 30_000),
      gauge(240_000, 0),
    ];
    fflogs.pulls[`${CODE}:3`] = pull;
    await clearDb();
    token = (await usersClient.registerRandomUser()).user.token;

    expect((await load()).body.limitBreakGauge).toEqual([
      {at: 2_000, value: 220, bars: 3},
      {at: 200_000, value: 30_000, bars: 3},
      {at: 240_000, value: 0, bars: 3},
    ]);
  });

  test('gives the downtime, when nothing could be targeted, and none for a boss that never leaves', async () => {
    expect((await load()).body.downtime).toEqual([]);

    // The pull starts at 600,000: the boss (13) leaves at 1:00, its add
    // (14) can be targeted from 1:20 to 1:30, the boss is back at 1:45.
    const pull = fflogsPull();
    const change = (ms: number, targetID: number, targetable: boolean) => ({
      timestamp: 600_000 + ms,
      type: 'targetabilityupdate',
      sourceID: targetID,
      targetID,
      targetable: targetable ? 1 : 0,
    });
    pull.events.targetability = [
      change(60_000, 13, false),
      change(80_000, 14, true),
      change(90_000, 14, false),
      change(105_000, 13, true),
    ];
    fflogs.pulls[`${CODE}:3`] = pull;
    await clearDb();
    token = (await usersClient.registerRandomUser()).user.token;

    expect((await load()).body.downtime).toEqual([
      {from: 60_000, to: 80_000},
      {from: 90_000, to: 105_000},
    ]);
  });

  test("counts an add there from its first act, and a boss gone after its last, as their changes don't say", async () => {
    // The boss (13) leaves at 1:00 for good; an add (14) first acts at
    // 1:30, and its first change makes it untargetable at 2:00. Its last
    // act is at 2:00 too; the pull goes on to 8:20.
    const pull = fflogsPull();
    const t = (ms: number) => 600_000 + ms;
    pull.events.targetability = [
      {
        timestamp: t(60_000),
        type: 'targetabilityupdate',
        targetID: 13,
        targetable: 0,
      },
      {
        timestamp: t(120_000),
        type: 'targetabilityupdate',
        targetID: 14,
        targetable: 0,
      },
    ];
    pull.events.enemyCasts.push(
      {
        timestamp: t(90_000),
        type: 'cast',
        sourceID: 14,
        targetID: 1,
        abilityGameID: 45956,
      },
      {
        timestamp: t(120_000),
        type: 'cast',
        sourceID: 14,
        targetID: 1,
        abilityGameID: 45956,
      },
    );
    fflogs.pulls[`${CODE}:3`] = pull;

    // Nothing from 1:00 until the add, from 2:00 to the end.
    expect((await load()).body.downtime).toEqual([
      {from: 60_000, to: 90_000},
      {from: 120_000, to: 500_000},
    ]);
  });

  test('reads physical, magic and unique damage from the ability types', async () => {
    const pull = fflogsPull();
    pull.abilities.push(
      {gameID: 46287, name: 'Raptor Knuckles', type: 128},
      {gameID: 46288, name: 'Shining Armor', type: 32},
    );
    const hit = pull.events.damage.find(e => e.type === 'damage')!;
    pull.events.damage.push(
      {...hit, timestamp: Number(hit.timestamp) + 1, abilityGameID: 46287},
      {...hit, timestamp: Number(hit.timestamp) + 2, abilityGameID: 46288},
    );
    fflogs.pulls[`${CODE}:3`] = pull;

    const types = (await load()).body.damage.map(
      (hit: {action: number; damageType: string | null}) => [
        hit.action,
        hit.damageType,
      ],
    );

    expect(types).toIncludeAllMembers([
      [45956, 'magic'],
      [46287, 'physical'],
      [46288, 'unique'],
    ]);
  });

  test("credits pets' heals to their owner, and gives HoT ticks their status", async () => {
    const response = await load();
    const heals = response.body.heals;

    expect(heals[0]).toEqual({
      at: 6_000,
      source: 3,
      pet: null,
      target: 1,
      action: 3569,
      status: null,
      amount: 4_000,
      overheal: 0,
      tick: false,
      estimated: false,
      hp: 325_090,
    });
    expect(heals[1]).toMatchObject({source: 4, pet: 'Eos', target: 2});
    // FFLogs numbers a HoT's own ticks by the status.
    expect(heals).toContainEqual(
      expect.objectContaining({
        at: 9_000,
        source: 4,
        action: null,
        status: 1944,
        amount: 1_000,
        estimated: false,
      }),
    );
    expect(response.body.absorbs).toEqual([
      {
        at: 5_000,
        source: 4,
        target: 1,
        status: 297,
        amount: 99_178,
        hitAction: 45956,
      },
    ]);
  });

  test("credits FFLogs' merged HoT ticks to the healers whose HoTs were on the player", async () => {
    const response = await load();
    const merged = response.body.heals.filter(
      (heal: {action: number | null}) => heal.action === 500001,
    );

    expect(merged).toEqual([
      // Both HoTs on player 1: split 1:3, as their own ticks are.
      expect.objectContaining({
        at: 8_000,
        target: 1,
        source: 4,
        status: 1944,
        amount: 1_000,
        overheal: 100,
        estimated: true,
      }),
      expect.objectContaining({
        at: 8_000,
        target: 1,
        source: 3,
        status: 150,
        amount: 3_000,
        overheal: 300,
        estimated: true,
      }),
      // No known HoT on player 2: credited to no one.
      expect.objectContaining({
        at: 8_000,
        target: 2,
        source: null,
        status: null,
        overheal: 30_323,
        estimated: false,
      }),
      // Only player 3's left: all theirs.
      expect.objectContaining({
        at: 17_000,
        target: 1,
        source: 3,
        status: 150,
        amount: 2_900,
        estimated: false,
      }),
    ]);
  });

  test("gives casts from their cast bar's start, the boss's too", async () => {
    const response = await load();

    expect(response.body.playerCasts).toEqual([
      {
        at: 1_000,
        source: 3,
        target: -1,
        action: 3569,
        castMs: 1_390,
        // Where they stood as it went off.
        position: {x: 99.5, y: 100.25},
      },
      {
        at: 3_000,
        source: 1,
        target: 13,
        action: 7535,
        castMs: null,
        position: null,
      },
      // Eos's, for its owner; where Eos stood isn't where they did.
      {
        at: 6_500,
        source: 4,
        target: 12,
        action: 16538,
        castMs: null,
        position: null,
      },
    ]);
    expect(response.body.enemyCasts).toEqual([
      {
        at: 300,
        source: 13,
        target: -1,
        action: 45956,
        castMs: 4_700,
        position: {x: 100, y: 90},
      },
    ]);
  });

  test('turns statuses into spans, on the players and the boss', async () => {
    const response = await load();

    expect(response.body.auras).toEqual([
      // Food from before the pull, never removed.
      {
        status: 48,
        source: 1,
        target: 1,
        from: 0,
        to: 500_000,
        stacks: null,
        shield: null,
      },
      {
        status: 297,
        source: 4,
        target: 1,
        from: 2_000,
        to: 5_000,
        stacks: null,
        shield: 99_178,
      },
      {
        status: 1193,
        source: 1,
        target: 13,
        from: 3_000,
        to: 18_000,
        stacks: null,
        shield: null,
      },
      // The HoTs on player 1.
      {
        status: 1944,
        source: 4,
        target: 1,
        from: 7_000,
        to: 15_000,
        stacks: null,
        shield: null,
      },
      {
        status: 150,
        source: 3,
        target: 1,
        from: 7_000,
        to: 20_000,
        stacks: null,
        shield: null,
      },
      {
        status: 3680,
        source: 1,
        target: 1,
        from: 10_000,
        to: 11_000,
        stacks: 3,
        shield: null,
      },
      {
        status: 3680,
        source: 1,
        target: 1,
        from: 11_000,
        to: 12_000,
        stacks: 2,
        shield: null,
      },
      {
        status: 4729,
        source: -1,
        target: 2,
        from: 20_000,
        to: 30_000,
        stacks: null,
        shield: null,
      },
    ]);
  });

  test('lists deaths, and names every action and status it refers to', async () => {
    const response = await load();

    expect(response.body.deaths).toEqual([
      {at: 400_000, player: 8, action: 45956, source: 13},
      {at: 410_000, player: 7, action: null, source: -1},
    ]);
    expect(response.body.actions).toEqual([
      {id: 3569, name: 'Asylum'},
      {id: 7535, name: 'Reprisal'},
      {id: 16538, name: 'Fey Illumination'},
      {id: 45956, name: 'Killer Voice'},
      {id: 500000, name: 'Combined DoTs'},
      {id: 500001, name: 'Combined HoTs'},
    ]);
    expect(response.body.statuses).toEqual([
      {id: 48, name: 'Well Fed'},
      {id: 150, name: 'Medica II'},
      {id: 297, name: 'Galvanize'},
      {id: 1193, name: 'Reprisal'},
      {id: 1944, name: 'Sacred Soil'},
      {id: 3680, name: 'Requiescat'},
      {id: 4729, name: 'Vulnerability Up'},
    ]);
  });

  test('reads every page of a long pull', async () => {
    const whole = (await load()).body;
    fflogs.queries = [];
    fflogs.pageSize = 2;
    // Another code, so the pull is read again.
    const other = 'zYxW9876vUtS5432';
    fflogs.reports[other] = fflogsReport({code: other});
    fflogs.pulls[`${other}:3`] = fflogsPull();

    const paged = await request(app)
      .get(`/api/planner/reports/${other}/pulls/3`)
      .set('authorization', `Token ${token}`);

    expect(paged.body).toEqual({...whole, code: other});
    expect(pullQueries().length).toBeGreaterThan(1);
    // Later pages give the pull's end: without it FFLogs sends nothing.
    expect(pullQueries()[1].variables).toMatchObject({
      start: expect.any(Number),
      end: 1_100_000,
    });
  });

  test('reads a pull once for requests arriving together', async () => {
    let release = () => {};
    fflogs.gate = new Promise(resolve => (release = resolve));
    const both = Promise.all([load(), load()]);
    // Both are waiting on FFLogs before it answers.
    while (pullQueries().length === 0)
      await new Promise(r => setTimeout(r, 10));
    await new Promise(r => setTimeout(r, 200));
    release();
    const [a, b] = await both;

    expect(a.body).toEqual(b.body);
    expect(pullQueries()).toHaveLength(1);
  });

  test.each([
    ['a normal-mode pull', 5],
    ['trash', 1],
    ['a pull the report does not have', 99],
  ])('says %s is not one it plans', async (_case, pull) => {
    const response = await load(pull);

    expect(response.status).toBe(404);
    expect(response.body.errors.body).toEqual([
      "That pull isn't in this report, or isn't an Extreme, Savage or Ultimate fight. Pick one from the report's pulls.",
    ]);
    expect(pullQueries()).toBeEmpty();
  });

  test.each(['abc', '0', '1.5'])('refuses the pull id %s', async pull => {
    const response = await load(pull);

    expect(response.status).toBe(422);
    expect(response.body.errors.body).toEqual([
      "That isn't a pull of this report.",
    ]);
  });

  test("says so when FFLogs doesn't send the pull", async () => {
    delete fflogs.pulls[`${CODE}:3`];

    const response = await load();

    expect(response.status).toBe(502);
    expect(response.body.errors.body).toEqual([
      "FFLogs didn't send that pull. Try again in a few minutes.",
    ]);
  });
});
