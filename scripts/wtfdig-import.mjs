// Imports the fight strategies of wtfdig (https://wtfdig.info, github.com/mczub/wtfdig, MIT) as plain data for
// the fight planner's deaths section: for each fight it covers, each strategy's phases and mechanics, with what
// every role of each light party does (the guide's text and pictures, and where the picture marks their spot).
// Run by .github/workflows/wtfdig.yaml, which uploads the result to R2 for GET /api/planner/strategies
// (src/planner/strategies/strategies-router.ts):
//
//   node scripts/wtfdig-import.mjs <out folder> [commit]      (default: wtfdig's latest commit)
//
// Writes <out folder>/data/<fight>.json and index.json (FFLogs encounter → fight, the commit, and wtfdig's
// licence, which its data keeps), and sums up the run in <out folder>/report.md.
//
// The frontend's STRATEGY_ALIASES (libs/planner/data-access/src/lib/strategy-aliases*.ts, read from its main
// branch) name wtfdig mechanics. A fight whose new data no longer has a mechanic they name (wtfdig renamed it)
// isn't written, so the bucket keeps its previous data, and the report says which: fix the alias first.
//
// wtfdig keeps each fight as TypeScript (src/routes/<patch>/<fight>/data.ts). Its files are only READ, never run:
// the TypeScript parser turns them into a syntax tree, and only plain data is taken from it (text, numbers,
// lists, objects, the file's own constants, and the calls that mark a spot on a picture or spread a table over
// the eight roles, re-done here as data). Anything else is left out and listed. The aliases are read the same way.
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import ts from 'typescript';

const REPO = 'mczub/wtfdig';
const FRONTEND = 'denis-coccodi/everise-frontend';
const ALIASES =
  /^libs\/planner\/data-access\/src\/lib\/strategy-aliases[\w-]*\.ts$/;

// wtfdig's fights the planner covers, by their FFLogs encounters (checked by hand against FFLogs' zones: the
// duty's name on wtfdig, the boss's on FFLogs). A Savage fought in two pulls (M12S: Lindwurm, then Lindwurm II)
// has both. Cloud of Darkness (Chaotic) is an alliance raid: the planner doesn't cover it.
const FIGHTS = {
  '70/ex1': [1071], // Worqor Lar Dor: Valigarmanda
  '70/ex2': [1072], // Everkeep: Zoraal Ja
  '70/m1s': [93], // Black Cat
  '70/m4s': [96], // Wicked Thunder
  '71/ex3': [1078], // Sphene's Burden: Queen Eternal
  '72/ex4': [1080], // Recollection: Zelenia
  '72/m5s': [97], // Dancing Green
  '72/m6s': [98], // Sugar Riot
  '72/m7s': [99], // Brute Abombinator
  '72/m8s': [100], // Howling Blade
  '73/ex5': [1081], // Necron's Embrace: Necron
  '73/ex6': [1082], // The Windward Wilds: Guardian Arkveld
  '74/ex7': [1083], // Hell on Rails: Doomtrain
  '74/m9s': [101], // Vamp Fatale
  '74/m10s': [102], // Red Hot and Deep Blue
  '74/m11s': [103], // The Tyrant
  '74/m12s': [104, 105], // Lindwurm, Lindwurm II
  '75/ex8': [1084], // The Unmaking: Enuo
};
// wtfdig's fights left out on purpose, so they aren't reported as new.
const NOT_PLANNED = new Set(['71/chaotic']);

// The calls that mark a spot on a picture (in percent of it), as data.
const SPOT_MARKS = {
  getCircleMaskUrl: (x, y, r) => ({circles: [[x, y, r]]}),
  getCircleMask: (x, y, r) => ({circles: [[x, y, r]]}),
  spotlight: (x, y, r) => ({circles: [[x, y, r]]}),
  getMultiCircleMaskUrl: (...circles) => ({circles}),
  spotlightMulti: (...circles) => ({circles}),
  getRectMaskUrl: (xStart, xEnd, yStart, yEnd) => ({
    rect: [xStart, xEnd, yStart, yEnd],
  }),
  spotlightRect: (xStart, xEnd, yStart, yEnd) => ({
    rect: [xStart, xEnd, yStart, yEnd],
  }),
};

// wtfdig's getStratArray: a table of { strategy: { mechanic: { MT: {...}, OT: {...}, ... } } } spread into one
// entry per role and light party, each with its text, picture and spot by strategy.
const SPOTS = [
  ['Tank', 1, 'MT'],
  ['Tank', 2, 'OT'],
  ['Healer', 1, 'H1'],
  ['Healer', 2, 'H2'],
  ['Melee', 1, 'M1'],
  ['Melee', 2, 'M2'],
  ['Ranged', 1, 'R1'],
  ['Ranged', 2, 'R2'],
];
function byStrategy(record, mechanic, property, spot) {
  const out = {};
  for (const [key, strat] of Object.entries(record ?? {})) {
    const entry = strat?.[mechanic];
    out[key] = (spot ? entry?.[spot]?.[property] : entry?.[property]) || '';
  }
  return out;
}
const TABLES = {
  getStringObject: (record, mechanic, property, spot) =>
    byStrategy(record, mechanic, property, spot),
  getStratArray: (record, mechanic) =>
    SPOTS.map(([role, party, spot]) => ({
      role,
      party,
      description: byStrategy(record, mechanic, 'description', spot),
      imageUrl: byStrategy(record, mechanic, 'imageUrl', spot),
      mask: byStrategy(record, mechanic, 'mask', spot),
    })),
};

async function get(url, as = 'text') {
  const headers = {'User-Agent': 'everise-wtfdig-import'};
  // GitHub's API allows 60 requests an hour without a token; the workflow passes its own.
  if (url.startsWith('https://api.github.com/') && process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(url, {headers});
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return as === 'json'
    ? response.json()
    : as === 'bytes'
      ? Buffer.from(await response.arrayBuffer())
      : response.text();
}
const raw = (commit, path) =>
  `https://raw.githubusercontent.com/${REPO}/${commit}/${path}`;

// Reads one file's syntax tree as data. Its top-level constants can be referred to by name; what isn't plain
// data comes out undefined and is listed in `skipped`.
function reader(source, file, skipped) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const constants = new Map();
  const exported = [];
  // The arena diagram helpers it imports (diagram, boss, player...): their calls describe a drawing, kept as
  // data ({ diagram: [args] }), never run.
  const arena = new Set();
  for (const statement of tree.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === '$lib/arena'
    ) {
      const names = statement.importClause?.namedBindings;
      if (names && ts.isNamedImports(names))
        names.elements.forEach(e => arena.add(e.name.text));
    }
  }
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const isExported = statement.modifiers?.some(
      m => m.kind === ts.SyntaxKind.ExportKeyword,
    );
    for (const d of statement.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || !d.initializer) continue;
      constants.set(d.name.text, d.initializer);
      if (isExported) exported.push(d.name.text);
    }
  }
  const values = new Map();
  const reading = new Set();
  const constant = name => {
    if (values.has(name)) return values.get(name);
    if (!constants.has(name) || reading.has(name)) return undefined;
    reading.add(name);
    const value = read(constants.get(name));
    reading.delete(name);
    values.set(name, value);
    return value;
  };
  const skip = (node, why) => {
    const {line} = tree.getLineAndCharacterOfPosition(node.getStart());
    skipped.push(`${file}:${line + 1} ${why}: ${node.getText().slice(0, 60)}`);
    return undefined;
  };
  const key = name =>
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name)
      ? name.text
      : undefined;
  function read(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.MinusToken
    )
      return -read(node.operand);
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node)
    ) {
      return read(node.expression);
    }
    if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      for (const span of node.templateSpans) {
        const value = read(span.expression);
        if (typeof value !== 'string' && typeof value !== 'number')
          return skip(node, 'template');
        text += value + span.literal.text;
      }
      return text;
    }
    if (ts.isIdentifier(node))
      return node.text === 'undefined' ? undefined : constant(node.text);
    // A property of the file's own data (dnIdyllic.platforms1, table['key']).
    if (ts.isPropertyAccessExpression(node))
      return read(node.expression)?.[node.name.text];
    if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteral(node.argumentExpression)
    ) {
      return read(node.expression)?.[node.argumentExpression.text];
    }
    if (ts.isArrayLiteralExpression(node)) {
      return node.elements.flatMap(e =>
        ts.isSpreadElement(e) ? (read(e.expression) ?? []) : [read(e)],
      );
    }
    if (ts.isObjectLiteralExpression(node)) {
      const out = {};
      for (const p of node.properties) {
        if (ts.isPropertyAssignment(p) && key(p.name) !== undefined)
          out[key(p.name)] = read(p.initializer);
        else if (ts.isShorthandPropertyAssignment(p))
          out[p.name.text] = constant(p.name.text);
        else if (ts.isSpreadAssignment(p))
          Object.assign(out, read(p.expression) ?? {});
        else skip(p, 'property');
      }
      return out;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const helper =
        SPOT_MARKS[node.expression.text] ?? TABLES[node.expression.text];
      if (helper) return helper(...node.arguments.map(read));
      if (arena.has(node.expression.text))
        return {[node.expression.text]: node.arguments.map(read)};
    }
    return skip(node, 'not data');
  }
  return {constant, exported};
}

// wtfdig's patch fights (src/routes/<patch>/<fight>/data.ts) not imported yet: each needs its FFLogs encounters
// added to FIGHTS by hand.
async function newFights(commit) {
  const tree = await get(
    `https://api.github.com/repos/${REPO}/git/trees/${commit}?recursive=1`,
    'json',
  );
  return tree.tree
    .map(entry => /^src\/routes\/(\d+\/[^/]+)\/data\.ts$/.exec(entry.path)?.[1])
    .filter(route => route && !FIGHTS[route] && !NOT_PLANNED.has(route));
}

// The frontend's aliases, by fight: for each, the mechanics it may stand for (any one will do). A `mechanic` is
// under its fight's key (ex8: [...]), or in a list named after it (M12S_ALIASES).
async function aliasesByFight(keys) {
  const tree = await get(
    `https://api.github.com/repos/${FRONTEND}/git/trees/main?recursive=1`,
    'json',
  );
  const byFight = {};
  const unread = [];
  for (const {path} of tree.tree.filter(e => ALIASES.test(e.path))) {
    const source = await get(
      `https://raw.githubusercontent.com/${FRONTEND}/main/${path}`,
    );
    const file = ts.createSourceFile(
      path,
      source,
      ts.ScriptTarget.Latest,
      true,
    );
    const text = node =>
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
        ? node.text
        : undefined;
    const fightOf = node => {
      for (let n = node.parent; n; n = n.parent) {
        if (ts.isPropertyAssignment(n) && keys.has(n.name.getText()))
          return n.name.getText();
        if (ts.isVariableDeclaration(n))
          return /^([A-Z0-9]+)_ALIASES$/
            .exec(n.name.getText())?.[1]
            .toLowerCase();
      }
      return undefined;
    };
    const visit = node => {
      if (ts.isPropertyAssignment(node) && node.name.getText() === 'mechanic') {
        const value = node.initializer;
        const targets = ts.isArrayLiteralExpression(value)
          ? value.elements.map(text)
          : [text(value)];
        const fight = fightOf(node.parent);
        if (!fight || !keys.has(fight) || targets.some(t => t === undefined)) {
          unread.push(`${path}: ${node.getText().slice(0, 60)}`);
        } else (byFight[fight] ??= []).push(targets);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return {byFight, unread};
}

// Every mechanic of every strategy, as "Phase / Mechanic" and by name (as the frontend's deathGuide matches them).
function mechanicsOf(fight) {
  const names = new Set();
  for (const strategy of fight.strategies) {
    for (const phase of strategy.strats ?? []) {
      const sets = Array.isArray(phase.mechs)
        ? [phase.mechs]
        : Object.values(phase.mechs ?? {});
      for (const mechs of sets) {
        for (const m of mechs ?? []) {
          names.add(m.mechanic);
          names.add(`${phase.phaseName} / ${m.mechanic}`);
        }
      }
    }
  }
  return names;
}

async function main() {
  const [out, wanted] = process.argv.slice(2);
  if (!out)
    throw new Error(
      'Usage: node scripts/wtfdig-import.mjs <out folder> [commit]',
    );
  const commit =
    wanted ??
    (await get(`https://api.github.com/repos/${REPO}/commits/main`, 'json'))
      .sha;
  const data = join(out, 'data');
  mkdirSync(data, {recursive: true});
  const keys = new Set(Object.keys(FIGHTS).map(route => route.split('/')[1]));
  const aliases = await aliasesByFight(keys);
  const index = {
    source: `https://github.com/${REPO}`,
    commit,
    license: await get(raw(commit, 'LICENSE')),
    encounters: {},
  };
  const pictures = new Set();
  const skipped = [];
  const held = [];
  for (const [route, encounters] of Object.entries(FIGHTS)) {
    const [patch, key] = route.split('/');
    const file = `${route}/data.ts`;
    const read = reader(
      await get(raw(commit, `src/routes/${file}`)),
      file,
      skipped,
    );
    const configName = read.exported.find(n => n.endsWith('FightConfig'));
    const strategiesName = read.exported.find(n => n.endsWith('Strats'));
    const config = configName && read.constant(configName);
    const strategies = strategiesName && read.constant(strategiesName);
    if (!config?.title || !Array.isArray(strategies))
      throw new Error(`${route}: no fight config or strategies`);
    const fight = {key, patch, title: config.title, strategies};
    for (const id of encounters) index.encounters[id] = key;
    const names = mechanicsOf(fight);
    const missing = (aliases.byFight[key] ?? []).filter(
      targets => !targets.some(t => names.has(t)),
    );
    if (missing.length) {
      held.push(
        `${key}: ${missing.map(targets => targets.join(' | ')).join('; ')}`,
      );
      continue;
    }
    collect(fight, url => pictures.add(`${patch}/${url.replace(/^\.\//, '')}`));
    writeFileSync(join(data, `${key}.json`), JSON.stringify(fight));
    console.log(`${route}: ${config.title}, ${strategies.length} strategies`);
  }
  writeFileSync(join(data, 'index.json'), JSON.stringify(index));

  const unplanned = await newFights(commit);
  const lines = [
    `Fight strategies from [wtfdig ${commit.slice(0, 7)}](https://github.com/${REPO}/commit/${commit}): ` +
      `${Object.keys(FIGHTS).length - held.length} of ${Object.keys(FIGHTS).length} fights, ${pictures.size} pictures, ${Object.values(aliases.byFight).flat().length} frontend aliases checked.`,
  ];
  if (held.length) {
    lines.push(
      '',
      "Kept as they were (the frontend's STRATEGY_ALIASES name mechanics their new data no longer has):",
      '',
      ...held.map(h => `- ${h}`),
    );
  }
  if (aliases.unread.length)
    lines.push(
      '',
      'Aliases that could not be read:',
      '',
      ...aliases.unread.map(u => `- \`${u}\``),
    );
  if (unplanned.length) {
    lines.push(
      '',
      `New on wtfdig, imported once their FFLogs encounters are added to FIGHTS: ${unplanned.join(', ')}.`,
    );
  }
  if (skipped.length)
    lines.push(
      '',
      'Left out (not plain data):',
      '',
      ...skipped.map(s => `- \`${s}\``),
    );
  writeFileSync(join(out, 'report.md'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  // A warning on the workflow's run, which still uploads the other fights.
  for (const h of held)
    console.log(`::warning title=Kept the old strategies::${h}`);
}

// Every picture path in the data: the texts under imageUrl, imageRotated or alignmentImages, at any depth
// (a picture per strategy, per alignment, or a default with alternatives).
const PICTURE_KEYS = new Set(['imageUrl', 'imageRotated', 'alignmentImages']);
function collect(value, add, inPicture = false) {
  if (typeof value === 'string') {
    if (inPicture && value.startsWith('./')) add(value);
  } else if (Array.isArray(value))
    value.forEach(v => collect(v, add, inPicture));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value))
      collect(v, add, inPicture || PICTURE_KEYS.has(k));
  }
}

await main();
