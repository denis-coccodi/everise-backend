// Keeps the fight strategy pictures of wtfdig (https://wtfdig.info,
// github.com/mczub/wtfdig; its author allows their use with credit) in an R2
// bucket, under wtfdig/, for GET /api/planner/pictures
// (src/planner/strategies/pictures-router.ts). Run for each bucket by
// .github/workflows/wtfdig-pictures.yaml:
//
//   node scripts/wtfdig-pictures.mjs <manifest> <out folder> <commit>
//
// <manifest> is the bucket's wtfdig/manifest.json (each key with the git blob
// of the picture it holds); a missing file means an empty bucket. Every .webp
// under wtfdig's static/<patch>/<fight>/ (where its fights' data points) is
// compared with it by blob, so a picture redrawn under the same name counts as
// changed. Only the new and changed ones are downloaded, to <out folder>/files
// (kept for the next bucket), and listed in <out folder>/upload.json for
// `wrangler r2 bulk put`; <out folder>/manifest.json is the bucket's manifest
// once they're up. Pictures wtfdig drops stay in the bucket.
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';

const REPO = 'mczub/wtfdig';
// static/<patch>/<fight>/[<folder>/]<name>.webp, with the names the pictures
// router accepts.
const PICTURE = /^static\/\d+\/([a-z0-9]+\/(?:[\w-]+\/)?[\w.-]+\.webp)$/;

async function get(url, as) {
  const headers = {'User-Agent': 'everise-wtfdig-pictures'};
  // GitHub's API allows 60 requests an hour without a token.
  if (url.startsWith('https://api.github.com/') && process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(url, {headers});
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return as === 'json'
    ? response.json()
    : Buffer.from(await response.arrayBuffer());
}

async function main() {
  const [manifestFile, out, commit] = process.argv.slice(2);
  if (!manifestFile || !out || !commit) {
    throw new Error(
      'Usage: node scripts/wtfdig-pictures.mjs <manifest> <out folder> <commit>',
    );
  }
  const had = existsSync(manifestFile)
    ? JSON.parse(readFileSync(manifestFile, 'utf8'))
    : {};
  const tree = await get(
    `https://api.github.com/repos/${REPO}/git/trees/${commit}?recursive=1`,
    'json',
  );
  if (tree.truncated) throw new Error("wtfdig's file list came back cut short");

  const manifest = {};
  const upload = [];
  for (const entry of tree.tree) {
    const path = entry.type === 'blob' && PICTURE.exec(entry.path)?.[1];
    if (!path) continue;
    const key = `wtfdig/${path}`;
    manifest[key] = entry.sha;
    if (had[key] === entry.sha) continue;
    // Named by blob, so the second bucket reuses the first one's download.
    const file = join(out, 'files', entry.sha + '.webp').replaceAll('\\', '/');
    if (!existsSync(file)) {
      mkdirSync(dirname(file), {recursive: true});
      const raw = `https://raw.githubusercontent.com/${REPO}/${commit}/${entry.path}`;
      writeFileSync(file, await get(raw));
    }
    upload.push({key, file});
  }
  mkdirSync(out, {recursive: true});
  writeFileSync(join(out, 'upload.json'), JSON.stringify(upload, null, 2));
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest));
  console.log(
    `wtfdig ${commit.slice(0, 7)}: ${Object.keys(manifest).length} pictures, ` +
      `${upload.length} new or changed.`,
  );
}

await main();
