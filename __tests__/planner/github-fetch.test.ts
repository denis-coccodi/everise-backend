import {githubFetch} from '../../src/planner';

// GitHub's API with the token, raw.githubusercontent.com without it.
describe('githubFetch', () => {
  const realFetch = global.fetch;
  let calls: [string, RequestInit | undefined][];

  beforeEach(() => {
    calls = [];
    global.fetch = (async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return new Response('');
    }) as typeof fetch;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  test("signs only GitHub's API in, keeping the other headers", async () => {
    const fetchWith = githubFetch('token-1');
    await fetchWith('https://api.github.com/repos/x/y/commits/main', {
      headers: {'if-none-match': '"a"'},
    });
    await fetchWith('https://raw.githubusercontent.com/x/y/main/a.txt');

    expect(calls[0][1]?.headers).toEqual({
      'if-none-match': '"a"',
      authorization: 'Bearer token-1',
    });
    expect(calls[1][1]).toBeUndefined();
  });

  test('reads unsigned when GitHub refuses the token', async () => {
    global.fetch = (async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return new Response('', {status: calls.length === 1 ? 401 : 200});
    }) as typeof fetch;

    const response = await githubFetch('expired')(
      'https://api.github.com/repos/x/y/commits/main',
    );

    expect(response.status).toBe(200);
    expect(calls.map(([, init]) => init)).toEqual([
      {headers: {authorization: 'Bearer expired'}},
      undefined,
    ]);
  });

  test('sends nothing more without a token', async () => {
    await githubFetch(undefined)(
      'https://api.github.com/repos/x/y/commits/main',
    );

    expect(calls[0][1]).toBeUndefined();
  });
});
