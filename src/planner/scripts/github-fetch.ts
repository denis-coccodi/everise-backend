import {CactbotFetch} from './scripts-sync';

const API = 'https://api.github.com/';

// How the app reaches GitHub for cactbot's files. With a token (the
// GITHUB_TOKEN secret: a fine-grained token with no permissions, which reads
// public repositories), GitHub's API allows 5,000 requests an hour, instead
// of the 60 an IP address gets without one, which the Worker shares with
// others on Cloudflare's. raw.githubusercontent.com needs none.
function githubFetch(token: string | undefined): CactbotFetch {
  return (url, init) =>
    fetch(
      url,
      token && url.startsWith(API)
        ? {
            ...init,
            headers: {...init?.headers, authorization: `Bearer ${token}`},
          }
        : init,
    );
}

export {githubFetch};
