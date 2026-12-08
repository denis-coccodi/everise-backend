// Works out what an R2 bucket needs from wtfdig (https://wtfdig.info,
// github.com/mczub/wtfdig; its author allows the pictures' use with credit)
// for the fight planner: the strategy pictures under wtfdig/ (GET
// /api/planner/pictures, src/planner/strategies/pictures-router.ts) and the
// strategies' data under wtfdig-data/ (GET /api/planner/strategies,
// strategies-router.ts). Run for each bucket by .github/workflows/wtfdig.yaml,
// after scripts/wtfdig-import.mjs wrote the data to <out folder>/data:
//
//   node scripts/wtfdig-changes.mjs <manifest> <out folder> <commit>
//
// <manifest> is the bucket's wtfdig/manifest.json: each key with the git blob
// of the picture, or the sha1 of the data file, it holds; a missing file means
// an empty bucket. Every .webp under wtfdig's static/<patch>/<fight>/ (where
// its fights' data points) is compared with it by blob, so a picture redrawn
// under the same name counts as changed. Only the new and changed pictures are
// downloaded, to <out folder>/files (kept for the next bucket). They're listed
// in <out folder>/upload-pictures.json and the changed data files in
// upload-data.json, for `wrangler r2 bulk put`; <out folder>/manifest.json is
// the bucket's manifest once they're up. Pictures wtfdig drops stay in the
// bucket, and so does the data of a fight the import held back.
import {createHash} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import {dirname, join} from 'node:path';

const REPO = 'mczub/wtfdig';
// static/<patch>/<fight>/[<folder>/]<name>.webp, with the names the pictures
// router accepts.
const PICTURE = /^static\/\d+\/([a-z0-9]+\/(?:[\w-]+\/)?[\w.-]+\.webp)$/;
const DATA = 'wtfdig-data/';

async function get(url, as) {
  const headers = {'User-Agent': 'everise-wtfdig'};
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

async function pictures(had, out, commit, manifest) {
  const tree = await get(
    `https://api.github.com/repos/${REPO}/git/trees/${commit}?recursive=1`,
    'json',
  );
  if (tree.truncated) throw new Error("wtfdig's file list came back cut short");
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
  return upload;
}

function data(had, out, manifest) {
  // What the bucket has stays listed: a fight the import held back is kept.
  for (const [key, sha] of Object.entries(had)) {
    if (key.startsWith(DATA)) manifest[key] = sha;
  }
  const upload = [];
  const folder = join(out, 'data');
  for (const name of readdirSync(folder).filter(n => n.endsWith('.json'))) {
    const file = join(folder, name).replaceAll('\\', '/');
    const sha = createHash('sha1').update(readFileSync(file)).digest('hex');
    const key = DATA + name;
    manifest[key] = sha;
    if (had[key] !== sha) upload.push({key, file});
  }
  return upload;
}

async function main() {
  const [manifestFile, out, commit] = process.argv.slice(2);
  if (!manifestFile || !out || !commit) {
    throw new Error(
      'Usage: node scripts/wtfdig-changes.mjs <manifest> <out folder> <commit>',
    );
  }
  const had = existsSync(manifestFile)
    ? JSON.parse(readFileSync(manifestFile, 'utf8'))
    : {};
  const manifest = {};
  const newPictures = await pictures(had, out, commit, manifest);
  const newData = data(had, out, manifest);
  const write = (name, value) =>
    writeFileSync(join(out, name), JSON.stringify(value, null, 2));
  write('upload-pictures.json', newPictures);
  write('upload-data.json', newData);
  write('manifest.json', manifest);
  const count = Object.keys(manifest).filter(k => !k.startsWith(DATA)).length;
  console.log(
    `wtfdig ${commit.slice(0, 7)}: ${count} pictures, ${newPictures.length} ` +
      `new or changed; ${newData.length} data files new or changed.`,
  );
}

await main();
