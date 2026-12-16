import {JobLevel, LodestoneCharacter} from './lodestone-model';

// Reads the Lodestone's public pages (https://eu.finalfantasyxiv.com/lodestone),
// which have no API: by their class names, as the page is laid out today.

const LODESTONE = 'https://eu.finalfantasyxiv.com/lodestone';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

// The page's text: tags dropped (until none is left, as dropping one can
// join the pieces of another), entities read, spaces tidied. Angle brackets
// never belong in a name or a title, so none are kept.
function text(html: string): string {
  let plain = html.replace(/<br\s*\/?>/gi, '\n');
  for (let before = ''; before !== plain;) {
    before = plain;
    plain = plain.replace(/<[^>]*>/g, '');
  }
  return plain
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(+code))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) =>
      String.fromCodePoint(parseInt(code, 16)),
    )
    .replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/[<>]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// The inside of the first element with that class.
function inner(html: string, className: string, tag = 'p'): string | undefined {
  const match = new RegExp(
    `<${tag} class="${className}"[^>]*>([\\s\\S]*?)</${tag}>`,
  ).exec(html);
  return match?.[1];
}

// The search page's address, for a name on a world.
function searchUrl(name: string, world: string): string {
  return `${LODESTONE}/character/?q=${encodeURIComponent(name)}&worldname=${encodeURIComponent(world)}`;
}

function characterUrl(id: string): string {
  return `${LODESTONE}/character/${id}/`;
}

// The id of the character with exactly that name on that world, among the
// search's results.
function foundId(
  html: string,
  name: string,
  world: string,
): string | undefined {
  const pattern =
    /href="\/lodestone\/character\/(\d+)\/" class="entry__link">([\s\S]*?)<\/a>/g;
  for (const [, id, entry] of html.matchAll(pattern)) {
    const entryName = text(inner(entry, 'entry__name') ?? '');
    const entryWorld = text(inner(entry, 'entry__world') ?? '').split(' ')[0];
    if (
      entryName.toLowerCase() === name.toLowerCase() &&
      entryWorld.toLowerCase() === world.toLowerCase()
    ) {
      return id;
    }
  }
  return undefined;
}

// The character blocks of the profile: their headings and values.
function blocks(html: string): Map<string, string> {
  const found = new Map<string, string>();
  const pattern =
    /<p class="character-block__title">([\s\S]*?)<\/p>\s*<p class="character-block__(?:name|birth)">([\s\S]*?)<\/p>/g;
  for (const match of html.matchAll(pattern)) {
    found.set(text(match[1]), match[2]);
  }
  return found;
}

// Every job and class of the level lists, with the icon each is drawn with
// (how the page marks the active one).
function levels(html: string): (JobLevel & {icon: string})[] {
  const pattern =
    /<li><img src="([^"]*)"[^>]*data-tooltip="([^"]*)"[^>]*>\s*([^<]*)<\/li>/g;
  return [...html.matchAll(pattern)].flatMap(match => {
    const level = Number(text(match[3]));
    // "Paladin / Gladiator" once the class is a job: the job's name.
    const name = text(match[2])
      .split(' / ')[0]
      .replace(/ \(Limited Job\)$/, '');
    return Number.isInteger(level) && level > 0
      ? [{name, level, icon: match[1]}]
      : [];
  });
}

// What they had on: the job of the page's level ("LEVEL 92"), by its icon
// where the page draws it the same, or the only one of that level.
function activeJob(html: string, jobs: (JobLevel & {icon: string})[]) {
  const data =
    /character__class__data">\s*<p>LEVEL (\d+)[\s\S]*?<img src="([^"]*)"/.exec(
      html,
    );
  if (!data) return undefined;
  const ofLevel = jobs.filter(job => job.level === Number(data[1]));
  return (
    ofLevel.find(job => job.icon === data[2]) ??
    (ofLevel.length === 1 ? ofLevel[0] : undefined)
  );
}

// A character's page, read; undefined if it isn't one.
function characterOf(id: string, html: string): LodestoneCharacter | undefined {
  const name = inner(html, 'frame__chara__name');
  const home = inner(html, 'frame__chara__world');
  if (!name || !home) return undefined;
  const [world, dataCentre = ''] = text(home).split(/\s*\[|\]/);
  const facts = blocks(html);
  const [race = '', clanGender = ''] = text(
    facts.get('Race/Clan/Gender') ?? '',
  ).split('\n');
  const [clan = '', gender = ''] = clanGender.split(' / ');
  const [company, rank] = text(facts.get('Grand Company') ?? '').split(' / ');
  const freeCompany =
    /character__freecompany__name[\s\S]*?href="\/lodestone\/freecompany\/(\d+)\/">([\s\S]*?)<\/a>/.exec(
      html,
    );
  const jobs = levels(html);
  const active = activeJob(html, jobs);
  const portrait = /character__detail__image">\s*<a href="([^"]*)"/.exec(html);
  const face = /frame__chara__face">\s*<img src="([^"]*)"/.exec(html);
  const title = text(inner(html, 'frame__chara__title') ?? '');
  return {
    id,
    url: characterUrl(id),
    name: text(name),
    world: world.trim(),
    dataCentre: dataCentre.trim(),
    ...(title ? {title} : {}),
    portrait: portrait?.[1] ?? '',
    face: face?.[1] ?? '',
    race,
    clan,
    gender,
    nameday: text(facts.get('Nameday') ?? ''),
    guardian: text(facts.get('Guardian') ?? ''),
    cityState: text(facts.get('City-state') ?? ''),
    ...(company && rank ? {grandCompany: {name: company, rank}} : {}),
    ...(freeCompany
      ? {freeCompany: {id: freeCompany[1], name: text(freeCompany[2])}}
      : {}),
    ...(active ? {activeJob: {name: active.name, level: active.level}} : {}),
    jobs: jobs
      .map(({name, level}) => ({name, level}))
      .sort((a, b) => b.level - a.level),
  };
}

export {characterOf, characterUrl, foundId, searchUrl};
