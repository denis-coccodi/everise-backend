import request from 'supertest';
import {createApp} from '../../src/app';
import {MemoryFileStore} from '../../src/files';
import {db} from '../utils';

// The fight strategies from wtfdig, as the wtfdig workflow uploads them to R2.
describe('GET /api/planner/strategies', () => {
  const index = {
    source: 'https://github.com/mczub/wtfdig',
    commit: 'aa79375',
    license: 'MIT License',
    encounters: {'1084': 'ex8'},
  };
  const fight = {
    key: 'ex8',
    patch: '75',
    title: 'The Unmaking (Extreme)',
    strategies: [{stratName: 'hector', strats: []}],
  };
  const setUp = async (features?: 'planner'[]) => {
    const files = new MemoryFileStore();
    const json = (value: unknown) =>
      new TextEncoder().encode(JSON.stringify(value));
    await files.put('wtfdig-data/index.json', json(index));
    await files.put('wtfdig-data/ex8.json', json(fight));
    return createApp(db, undefined, undefined, undefined, {
      fileStore: files,
      ...(features ? {features} : {}),
    });
  };

  test('sends the fights wtfdig covers, to anyone, kept an hour', async () => {
    const response = await request(await setUp()).get(
      '/api/planner/strategies',
    );

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('public, max-age=3600');
    expect(response.body).toEqual(index);
  });

  test("sends a fight's strategies", async () => {
    const response = await request(await setUp()).get(
      '/api/planner/strategies/ex8',
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual(fight);
  });

  test('answers 404 for a fight without strategies', async () => {
    const response = await request(await setUp()).get(
      '/api/planner/strategies/m1s',
    );

    expect(response.status).toBe(404);
    expect(response.body.errors.body).toEqual([
      'No strategies for that fight yet.',
    ]);
  });

  test('answers 404 before the first upload', async () => {
    const app = createApp(db, undefined, undefined, undefined, {
      fileStore: new MemoryFileStore(),
    });

    const response = await request(await app).get('/api/planner/strategies');

    expect(response.status).toBe(404);
  });

  test('refuses names that are not a fight', async () => {
    const app = await setUp();

    const upper = await request(app).get('/api/planner/strategies/EX8');
    const index = await request(app).get('/api/planner/strategies/index');

    expect(upper.status).toBe(422);
    expect(upper.body.errors.body).toEqual([
      "That isn't a fight wtfdig covers.",
    ]);
    expect(index.status).toBe(422);
  });

  test('is not there with the planner switched off', async () => {
    const response = await request(await setUp([])).get(
      '/api/planner/strategies',
    );

    expect(response.status).toBe(404);
  });
});
