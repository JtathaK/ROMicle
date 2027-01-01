import { setTimeout as sleep } from 'node:timers/promises';
import { db } from './db.js';
import { getFacts } from './gameFacts.js';
import { criticScores, CriticScore } from './critics.js';
import { launchBoxGame } from './launchbox.js';
import { naturalName, plainName } from './titles.js';

/**
 * Finds the Wikipedia article about a game. Names alone aren't enough (the SNES
 * "Final Fantasy III" is Final Fantasy VI), so an article only counts when
 * Wikipedia lists it under the same system and the name is one it goes by.
 */

export interface Article {
  /** the article's name, or null when the text isn't from Wikipedia */
  title: string | null;
  text: string;
  url: string | null;
  source: string;
  critics: CriticScore[];
  /** from Wikidata, for what libretro-database doesn't know */
  facts: { firstReleased?: number; developer?: string; publisher?: string; genre?: string };
}

const WIKIPEDIA = process.env.WIKIPEDIA_API ?? 'https://en.wikipedia.org/w/api.php';
const WIKIDATA = process.env.WIKIDATA_API ?? 'https://www.wikidata.org/w/api.php';
const DAY = 24 * 60 * 60 * 1000;
const KEEP_FOUND = 90 * DAY;
const KEEP_MISSING = 14 * DAY;

/** Wikipedia's categories for the games of a system */
const CATEGORIES: Record<string, string[]> = {
  nes: ['Nintendo Entertainment System games', 'Famicom Disk System games'],
  snes: ['Super Nintendo Entertainment System games'],
  n64: ['Nintendo 64 games'],
  gb: ['Game Boy games'],
  gbc: ['Game Boy Color games'],
  gba: ['Game Boy Advance games'],
  nds: ['Nintendo DS games'],
  '3ds': ['Nintendo 3DS games'],
  gamecube: ['GameCube games'],
  wii: ['Wii games'],
  virtualboy: ['Virtual Boy games'],
  genesis: ['Sega Genesis games'],
  mastersystem: ['Master System games'],
  gamegear: ['Game Gear games'],
  sega32x: ['32X games'],
  segacd: ['Sega CD games'],
  saturn: ['Sega Saturn games'],
  dreamcast: ['Dreamcast games'],
  psx: ['PlayStation (console) games'],
  ps2: ['PlayStation 2 games'],
  psp: ['PlayStation Portable games'],
  ps3: ['PlayStation 3 games'],
  pcengine: ['TurboGrafx-16 games'],
  pcenginecd: ['TurboGrafx-CD games'],
  pcfx: ['PC-FX games'],
  atari2600: ['Atari 2600 games'],
  atari5200: ['Atari 5200 games'],
  atari7800: ['Atari 7800 games'],
  lynx: ['Atari Lynx games'],
  jaguar: ['Atari Jaguar games'],
  ngp: ['Neo Geo Pocket games', 'Neo Geo Pocket Color games'],
  ngpc: ['Neo Geo Pocket Color games', 'Neo Geo Pocket games'],
  wonderswan: ['WonderSwan games', 'WonderSwan Color games'],
  wonderswancolor: ['WonderSwan Color games', 'WonderSwan games'],
  colecovision: ['ColecoVision games'],
  intellivision: ['Intellivision games'],
  vectrex: ['Vectrex games'],
  sg1000: ['SG-1000 games'],
  xbox: ['Xbox games'],
  xbox360: ['Xbox 360 games'],
  '3do': ['3DO games'],
  cdi: ['CD-i games'],
  neogeo: ['Neo Geo games'],
  neogeocd: ['Neo Geo CD games', 'Neo Geo games'],
  odyssey2: ['Magnavox Odyssey 2 games'],
};

interface Page {
  title: string;
  missing?: boolean;
  description?: string;
  extract?: string;
  fullurl?: string;
  categories?: unknown[];
  pageprops?: { wikibase_item?: string };
  revisions?: { slots?: { main?: { content?: string } } }[];
}
interface Entity {
  labels?: { en?: { value: string } };
  aliases?: { en?: { value: string }[] };
  claims?: Record<
    string,
    { rank?: string; mainsnak: { datavalue?: { value: { id?: string; time?: string } } } }[]
  >;
}

// Wikipedia allows apps that don't identify their owner 10 requests a minute, with
// short bursts (mediawiki.org/wiki/Wikimedia_APIs/Rate_limits)
const BURST = 8;
const REFILL_MS = 6_500;
let tokens = BURST;
let refilledAt = Date.now();
let pausedUntil = 0;

/** requests waiting for their turn; the newest goes first, as that's the page being looked at */
const waiting: (() => Promise<void>)[] = [];
let working = false;

async function work() {
  if (working) return;
  working = true;
  while (waiting.length > 0) {
    const gained = Math.floor((Date.now() - refilledAt) / REFILL_MS);
    tokens = Math.min(BURST, tokens + gained);
    refilledAt += gained * REFILL_MS;
    const wait = Math.max(
      pausedUntil - Date.now(),
      tokens > 0 ? 0 : refilledAt + REFILL_MS - Date.now(),
    );
    if (wait > 0) {
      await sleep(wait);
      continue;
    }
    tokens--;
    await waiting.pop()!();
  }
  working = false;
}

function ask<T>(api: string, params: Record<string, string>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let tries = 0;
    const attempt = async () => {
      try {
        resolve(await send<T>(api, params));
      } catch (err) {
        if (err instanceof SlowDown && ++tries < 3 && err.seconds <= 30) waiting.push(attempt);
        else reject(err);
      }
    };
    waiting.push(attempt);
    void work();
  });
}

/** the server asked to wait before trying again */
class SlowDown extends Error {
  constructor(public seconds: number) {
    super(`asked to wait ${seconds}s`);
  }
}

async function send<T>(api: string, params: Record<string, string>): Promise<T> {
  const query = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  const res = await fetch(`${api}?${query}`, {
    headers: { 'User-Agent': 'rom-library-manager/1.0' },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 429 || res.status === 503) {
    const seconds = Math.min(Number(res.headers.get('retry-after')) || 10, 3600);
    pausedUntil = Date.now() + seconds * 1000;
    tokens = Math.min(tokens, 1);
    throw new SlowDown(seconds);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as T & { error?: { info?: string } };
  if (body.error) {
    const info = body.error.info ?? 'lookup failed';
    if (/too busy/i.test(info)) throw new SlowDown(5);
    throw new Error(info);
  }
  return body;
}

const isGame = (page: Page) => {
  const about = page.description ?? '';
  const start = (page.extract ?? '').slice(0, 300);
  if (/\b(series|franchise|character|console|soundtrack|film)\b/i.test(about)) return false;
  return /\bgames?\b/i.test(about || start);
};

/** Does the opening say it was sold under this name, e.g. "released as Probotector in Europe"? */
function soldAs(page: Page, name: string): boolean {
  const start = (page.extract ?? '').slice(0, 600);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `\\b(known|released|titled|retitled|renamed|marketed|published|sold)\\b[^.]{0,80}\\b(as|titled|under)\\b[^.]{0,20}["“ ]${escaped}(?![\\w:]| [IVX\\d]+\\b)`,
    'i',
  ).test(start);
}

const yearOf = (page: Page) =>
  Number((page.description ?? '').match(/\b(19[7-9]\d|20\d\d)\b/)?.[1]) || undefined;

/** The opening of an article, cut to a couple of short paragraphs. */
function brief(extract: string): string {
  const paragraphs = extract
    .replace(/\s*\(\s*[,;]?\s*\)/g, '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  let text = '';
  for (const p of paragraphs) {
    if (text && text.length + p.length > 900) break;
    text += (text ? '\n' : '') + p;
  }
  if (text.length <= 1100) return text;
  const cut = text.slice(0, 1000);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
  return end > 300 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

/** "https://en.wikipedia.org/wiki/Super_Metroid" → "Super Metroid" */
function articleName(url: string | null | undefined): string | null {
  const m = url?.match(/^https?:\/\/en\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)$/);
  try {
    return m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : null;
  } catch {
    return null;
  }
}

/**
 * @param names what the game is called, best first
 * @param linked the article LaunchBox links to, if any
 */
async function findPage(
  systemId: string,
  names: string[],
  linked: string | null,
  year?: number,
): Promise<Page | null> {
  const categories = CATEGORIES[systemId] ?? [];
  const wanted = new Set(names.map(plainName).filter(Boolean));
  if (wanted.size === 0 || (categories.length === 0 && !linked)) return null;

  const details = {
    action: 'query',
    prop: 'categories|description|extracts|info|pageprops|revisions',
    // the source, for the review scores
    rvprop: 'content',
    rvslots: 'main',
    clcategories: categories.map((c) => `Category:${c}`).join('|'),
    cllimit: 'max',
    exintro: '1',
    explaintext: '1',
    exlimit: 'max',
    inprop: 'url',
    ppprop: 'wikibase_item',
    redirects: '1',
  };
  type Result = {
    query?: {
      pages?: Page[];
      normalized?: { from: string; to: string }[];
      redirects?: { from: string; to: string; tofragment?: string }[];
    };
  };
  const suitable = (pages: Page[] = []) =>
    pages.filter((p) => !p.missing && p.categories?.length && p.extract && isGame(p));
  const closest = (pages: Page[]) =>
    [...pages].sort(
      (a, b) =>
        Math.abs((yearOf(a) ?? 3000) - (year ?? 0)) - Math.abs((yearOf(b) ?? 3000) - (year ?? 0)),
    )[0];

  // 1. the linked article, or an article or redirect with exactly this name
  const titles = names.flatMap((n) => [n, `${n} (video game)`, n.replace(/: /g, ' ')]);
  const exact = await ask<Result>(WIKIPEDIA, {
    ...details,
    titles: [...new Set([linked, ...titles])].filter((t) => t && !/[|#<>[\]{}]/.test(t)).join('|'),
  });
  if (linked) {
    const proper = exact.query?.normalized?.find((n) => n.from === linked)?.to ?? linked;
    const redirect = exact.query?.redirects?.find((r) => r.from === proper);
    const page = exact.query?.pages?.find((p) => p.title === (redirect?.to ?? proper));
    if (page?.extract && !redirect?.tofragment && isGame(page)) return page;
  }
  if (categories.length === 0) return null;
  const named = suitable(exact.query?.pages);
  if (named.length > 0) return closest(named);

  // 2. games on this system that mention it, going by any name they're known under
  const search = await ask<Result>(WIKIPEDIA, {
    ...details,
    generator: 'search',
    gsrsearch: `${names[0].replace(/["|:~*?\\/\-]/g, ' ')} incategory:"${categories.join('|')}"`,
    gsrlimit: '10',
  });
  const pages = suitable(search.query?.pages);
  const sameName = pages.filter((p) => wanted.has(plainName(p.title)));
  if (sameName.length > 0) return closest(sameName);

  const sold = pages.filter((p) => soldAs(p, names[0]));
  if (sold.length > 0) return closest(sold);

  const ids = pages.flatMap((p) => p.pageprops?.wikibase_item ?? []);
  if (ids.length === 0) return null;
  const { entities } = await ask<{ entities: Record<string, Entity> }>(WIKIDATA, {
    action: 'wbgetentities',
    ids: ids.join('|'),
    props: 'labels|aliases',
    languages: 'en',
  });
  const aka = pages.filter((p) => {
    const entity = entities[p.pageprops?.wikibase_item ?? ''];
    const known = [entity?.labels?.en, ...(entity?.aliases?.en ?? [])];
    return known.some((n) => n && wanted.has(plainName(n.value)));
  });
  return aka.length > 0 ? closest(aka) : null;
}

/** The article's source, which the review scores are in. */
async function wikitext(page: Page): Promise<string> {
  const included = page.revisions?.[0]?.slots?.main?.content;
  if (included !== undefined) return included;
  const res = await ask<{ query?: { pages?: Page[] } }>(WIKIPEDIA, {
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    titles: page.title,
  });
  return res.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content ?? '';
}

/** Developer, publisher and genre from Wikidata. */
async function wikidataFacts(id: string): Promise<Article['facts']> {
  const { entities } = await ask<{ entities: Record<string, Entity> }>(WIKIDATA, {
    action: 'wbgetentities',
    ids: id,
    props: 'claims',
  });
  const claims = entities[id]?.claims ?? {};
  const idsOf = (property: string, max: number) =>
    (claims[property] ?? [])
      .filter((c) => c.rank !== 'deprecated')
      .flatMap((c) => c.mainsnak.datavalue?.value.id ?? [])
      .slice(0, max);
  const groups = { developer: idsOf('P178', 2), publisher: idsOf('P123', 2), genre: idsOf('P136', 2) };
  const all = [...new Set(Object.values(groups).flat())];
  if (all.length === 0) return {};
  const names = await ask<{ entities: Record<string, Entity> }>(WIKIDATA, {
    action: 'wbgetentities',
    ids: all.join('|'),
    props: 'labels',
    languages: 'en',
  });
  const text = (ids: string[]) =>
    ids.flatMap((x) => names.entities[x]?.labels?.en?.value ?? []).join(', ') || undefined;
  const genre = text(groups.genre)?.replace(/ video game\b/g, '');
  return {
    developer: text(groups.developer),
    publisher: text(groups.publisher),
    genre: genre && genre.charAt(0).toUpperCase() + genre.slice(1),
  };
}

const inflight = new Map<string, Promise<Article | null>>();

/**
 * A short write-up about a game, or null if there's none. Looked up once, then
 * kept. Throws when Wikipedia can't be reached and there's nothing else to show.
 */
export async function getArticle(gameId: number): Promise<Article | null> {
  const game = db
    .prepare('SELECT name, system_id AS systemId, COALESCE(title, name) AS title FROM games WHERE id = ?')
    .get(gameId) as { name: string; systemId: string; title: string } | undefined;
  if (!game) return null;

  const facts = getFacts(gameId);
  const fallback: Article | null = facts.description
    ? {
        title: null,
        text: brief(facts.description),
        url: null,
        source: 'libretro-database',
        critics: [],
        facts: {},
      }
    : null;

  const saved = db
    .prepare('SELECT data, fetched_at AS fetchedAt FROM game_articles WHERE system_id = ? AND title = ?')
    .get(game.systemId, game.title) as { data: string | null; fetchedAt: number } | undefined;
  const old = saved?.data ? (JSON.parse(saved.data) as Article) : null;
  if (saved && Date.now() - saved.fetchedAt < (old ? KEEP_FOUND : KEEP_MISSING)) {
    return old ?? fallback;
  }

  const key = `${game.systemId}/${game.title}`;
  let lookup = inflight.get(key);
  if (!lookup) {
    lookup = (async () => {
      const listed = launchBoxGame(gameId);
      const names = [naturalName(game.name), ...(listed ? [naturalName(listed.name)] : [])];
      const page = await findPage(
        game.systemId,
        [...new Set(names)],
        articleName(listed?.wiki),
        facts.year,
      );
      const item = page?.pageprops?.wikibase_item;
      const complete = facts.developer && facts.publisher && facts.genre;
      const article: Article | null = page && {
        title: page.title,
        text: brief(page.extract!),
        url: page.fullurl ?? null,
        source: 'Wikipedia',
        // these are a bonus: show the article even if they can't be fetched
        critics: criticScores(await wikitext(page).catch(() => ''), game.systemId),
        facts: {
          ...(item && !complete ? await wikidataFacts(item).catch(() => ({})) : {}),
          firstReleased: yearOf(page),
        },
      };
      db.prepare(
        `INSERT INTO game_articles (system_id, title, data, fetched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(system_id, title) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
      ).run(game.systemId, game.title, article && JSON.stringify(article), Date.now());
      return article;
    })().finally(() => inflight.delete(key));
    inflight.set(key, lookup);
  }
  try {
    return (await lookup) ?? fallback;
  } catch (err) {
    if (old ?? fallback) return old ?? fallback;
    throw err;
  }
}
