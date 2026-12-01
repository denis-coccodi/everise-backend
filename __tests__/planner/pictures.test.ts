import request from 'supertest';
import {createApp} from '../../src/app';
import {MemoryFileStore} from '../../src/files';
import {db} from '../utils';

// The fight strategy pictures (from wtfdig), as the import uploads them to R2.
describe('GET /api/planner/pictures/...', () => {
  const picture = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
  const setUp = async (features?: 'planner'[]) => {
    const files = new MemoryFileStore();
    await files.put('wtfdig/ex8/hector-dense.webp', picture);
    await files.put('wtfdig/ex4/hector/adds.webp', picture);
    return createApp(db, undefined, undefined, undefined, {
      fileStore: files,
      ...(features ? {features} : {}),
    });
  };

  test('sends a picture of a fight, to anyone, kept a day', async () => {
    const response = await request(await setUp()).get(
      '/api/planner/pictures/ex8/hector-dense.webp',
    );

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('image/webp');
    expect(response.headers['cache-control']).toBe('public, max-age=86400');
    expect(new Uint8Array(response.body)).toEqual(picture);
  });

  test("sends one from a strategy's folder", async () => {
    const response = await request(await setUp()).get(
      '/api/planner/pictures/ex4/hector/adds.webp',
    );

    expect(response.status).toBe(200);
    expect(new Uint8Array(response.body)).toEqual(picture);
  });

  test('answers 404 for a picture that is not there', async () => {
    const response = await request(await setUp()).get(
      '/api/planner/pictures/ex8/nothing.webp',
    );

    expect(response.status).toBe(404);
  });

  test('refuses names that are not a picture of a fight', async () => {
    const app = await setUp();

    const png = await request(app).get(
      '/api/planner/pictures/ex8/hector-dense.png',
    );
    const upper = await request(app).get(
      '/api/planner/pictures/EX8/hector-dense.webp',
    );

    expect(png.status).toBe(422);
    expect(png.body.errors.body).toEqual([
      "That isn't a fight strategy picture.",
    ]);
    expect(upper.status).toBe(422);
  });

  test('is not there with the planner switched off', async () => {
    const response = await request(await setUp([])).get(
      '/api/planner/pictures/ex8/hector-dense.webp',
    );

    expect(response.status).toBe(404);
  });
});
