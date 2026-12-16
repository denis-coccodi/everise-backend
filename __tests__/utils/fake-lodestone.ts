import {LodestoneFetch} from '../../src/lodestone';

const LODESTONE = 'https://eu.finalfantasyxiv.com/lodestone';

// A character as the Lodestone's search and character pages lay them out
// (trimmed copies of the real pages).
interface FakeCharacter {
  id: string;
  name: string;
  world: string;
  dataCentre: string;
  title?: string;
  freeCompany?: string;
  // [job, level]; "-" for one never levelled.
  jobs: [string, number | '-'][];
  // The job they had on.
  active: string;
}

const icon = (job: string) =>
  `https://lds-img.finalfantasyxiv.com/h/${job}.png`;

function searchPage(found: FakeCharacter[]) {
  if (!found.length) {
    return '<p class="parts__zero">Your search yielded no results.</p>';
  }
  return found
    .map(
      c =>
        `<div class="entry"><a href="/lodestone/character/${c.id}/" class="entry__link"><div class="entry__chara__face"><img src="https://img2.finalfantasyxiv.com/f/${c.id}c0.jpg" alt="${c.name}"></div><div class="entry__box entry__box--world"><p class="entry__name">${c.name.replaceAll("'", '&#39;')}</p><p class="entry__world"><i class="xiv-lds xiv-lds-home-world js__tooltip" data-tooltip="Home World"></i>${c.world} [${c.dataCentre}]</p></div></a></div>`,
    )
    .join(' ');
}

function characterPage(c: FakeCharacter) {
  const level = c.jobs.find(([job]) => job === c.active)?.[1];
  return (
    `<div class="frame__chara__face"> <img src="https://img2.finalfantasyxiv.com/f/${c.id}c0.jpg?1" width="40" height="40" alt=""> </div> <div class="frame__chara__box">` +
    (c.title ? `<p class="frame__chara__title">${c.title}</p>` : '') +
    `<p class="frame__chara__name">${c.name.replaceAll("'", '&#39;')}</p> <p class="frame__chara__world"><i class="xiv-lds xiv-lds-home-world js__tooltip" data-tooltip="Home World"></i>${c.world} [${c.dataCentre}]</p> </div>` +
    `<div class="character__class__data"><p>LEVEL ${level} </p><div class="character__class_icon"><img src="${icon(c.active)}" width="24" height="24" alt=""></div></div>` +
    `<div class="character__detail__image"><a href="https://img2.finalfantasyxiv.com/f/${c.id}l0.jpg?1" class="js__image_popup"><img src=""></a></div>` +
    '<div class="character__profile__data"><div class="character-block"><div class="character-block__box"><p class="character-block__title">Race/Clan/Gender</p><p class="character-block__name">Miqo&#39;te<br />Seeker of the Sun / ♀</p></div></div><div class="character-block"><div class="character-block__box"><p class="character-block__title">Nameday</p><p class="character-block__birth">12th Sun of the 2nd Umbral Moon</p><p class="character-block__title">Guardian</p><p class="character-block__name">Menphina, the Lover</p></div></div><div class="character-block"><div class="character-block__box"><p class="character-block__title">City-state</p><p class="character-block__name">Limsa Lominsa</p></div></div><div class="character-block"><div class="character-block__box"><p class="character-block__title">Grand Company</p><p class="character-block__name">Maelstrom / Storm Captain</p></div></div>' +
    (c.freeCompany
      ? `<div class="character-block"><div class="character-block__box"><div class="character__freecompany__name"><p>Free Company</p><h4><a href="/lodestone/freecompany/9232/">${c.freeCompany}</a></h4></div></div></div>`
      : '') +
    '</div><div class="character__level__list"><ul>' +
    c.jobs
      .map(
        ([job, lvl]) =>
          `<li><img src="${icon(job)}" width="24" height="24" alt="" class="js__tooltip"data-tooltip="${job}">${lvl}</li>`,
      )
      .join('') +
    '</ul></div>'
  );
}

// The Lodestone: its characters, `status` its next answers' status;
// `requests` the addresses the app read.
class FakeLodestone {
  characters: FakeCharacter[] = [];
  status = 200;
  requests: string[] = [];

  readonly fetch: LodestoneFetch = async url => {
    this.requests.push(url);
    const ok = this.status < 300;
    const parsed = new URL(url);
    const id = /\/character\/(\d+)\/$/.exec(parsed.pathname)?.[1];
    const body = id
      ? characterPage(this.characters.find(c => c.id === id)!)
      : searchPage(
          this.characters.filter(
            c =>
              c.name
                .toLowerCase()
                .includes(parsed.searchParams.get('q')!.toLowerCase()) &&
              c.world === parsed.searchParams.get('worldname'),
          ),
        );
    return {ok, status: this.status, text: async () => body};
  };

  reset() {
    this.characters = [];
    this.status = 200;
    this.requests = [];
  }
}

export {FakeCharacter, FakeLodestone, LODESTONE};
