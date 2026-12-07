import {CactbotFetch} from './scripts-sync';

const API = 'https://api.github.com/';

// How the app reaches GitHub for cactbot's files. With a token (the
// GITHUB_TOKEN secret: a fine-grained token with no permissions, which reads
// public repositories), GitHub's API allows 5,000 requests an hour, instead
// of the 60 an IP address gets without one, which the Worker shares with
// others on Cloudflare's. raw.githubusercontent.com needs none. A token
// GitHub refuses (expired, revoked) is left out, so the reads go on unsigned.
function githubFetch(token: string | undefined): CactbotFetch {
  return async (url, init) => {
    if (!token || !url.startsWith(API)) return fetch(url, init);
    const signed = await fetch(url, {
      ...init,
      headers: {...init?.headers, authorization: `Bearer ${token}`},
    });
    if (signed.status !== 401) return signed;
    console.warn('GitHub refused GITHUB_TOKEN (expired?): reading unsigned');
    return fetch(url, init);
  };
}

export {githubFetch};
