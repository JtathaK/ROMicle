/** Critic scores from the "Video game reviews" table in a Wikipedia article. */
export interface CriticScore {
  site: 'Metacritic' | 'GameRankings';
  /** out of 100 */
  score: number;
}

/** how those tables abbreviate each system */
const LABELS: Record<string, string[]> = {
  nes: ['NES'],
  snes: ['SNES', 'Super NES'],
  n64: ['N64', 'Nintendo 64'],
  gb: ['GB', 'Game Boy'],
  gbc: ['GBC', 'Game Boy Color'],
  gba: ['GBA', 'Game Boy Advance'],
  nds: ['DS', 'NDS', 'Nintendo DS'],
  '3ds': ['3DS', 'Nintendo 3DS'],
  gamecube: ['NGC', 'GCN', 'GC', 'GameCube'],
  wii: ['Wii'],
  genesis: ['SMD', 'GEN', 'MD', 'Genesis', 'Sega Genesis', 'Mega Drive'],
  segacd: ['SCD', 'MCD', 'Sega CD'],
  saturn: ['SSAT', 'SAT', 'SS', 'Saturn', 'Sega Saturn'],
  dreamcast: ['SDC', 'DC', 'Dreamcast'],
  psx: ['PS', 'PS1', 'PSX', 'PSone', 'PlayStation'],
  ps2: ['PS2', 'PlayStation 2'],
  ps3: ['PS3', 'PlayStation 3'],
  psp: ['PSP', 'PlayStation Portable'],
  xbox: ['Xbox', 'XB'],
  xbox360: ['X360', '360', 'Xbox 360'],
  '3do': ['3DO'],
  jaguar: ['JAG', 'Jaguar'],
  ngpc: ['NGPC', 'NGP'],
};

/** Metacritic began with these; its score in an older game's article is for a re-release */
const ON_METACRITIC = new Set(
  'n64 psx dreamcast ps2 xbox gamecube gba nds psp ps3 xbox360 wii 3ds'.split(' '),
);

/** Text of the template that starts at `start`, and its parameters. */
function parameters(wikitext: string, start: number): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = start;
  for (let i = start; i < wikitext.length; i++) {
    const two = wikitext.slice(i, i + 2);
    if (two === '{{' || two === '[[') {
      depth++;
      i++;
    } else if (two === '}}' || two === ']]') {
      depth--;
      i++;
      if (depth === 0) {
        parts.push(wikitext.slice(from, i - 1));
        return parts.slice(1);
      }
    } else if (wikitext[i] === '|' && depth === 1) {
      parts.push(wikitext.slice(from, i));
      from = i + 1;
    }
  }
  return []; // never closed
}

const plainText = (value: string) =>
  value
    .replace(/\{\{(?:abbr|nowrap|small|tooltip|nobold)\|([^{}|]*)[^{}]*\}\}/gi, '$1')
    .replace(/\{\{[^{}|]*\|/g, '') // lists: keep the items
    .replace(/\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/<br\s*\/?>|[|*]/gi, '\n')
    .replace(/<[^>]*>|'{2,}|&nbsp;/g, ' ');

/** Scores for this system. One that's only given for other systems doesn't count. */
export function criticScores(wikitext: string, systemId: string): CriticScore[] {
  const text = wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^<>]*\/>/gi, '')
    .replace(/<ref[\s\S]*?<\/ref>/gi, '')
    .replace(/\{\{\s*(efn|refn|sfn|notetag|cn|citation needed)\b[^{}]*(\{\{[^{}]*\}\}[^{}]*)*\}\}/gi, '');
  // usually one table, sometimes one per release
  const tables = [
    ...text.matchAll(/\{\{\s*(video game (multiple console )?reviews|vg reviews)\b/gi),
  ].map((m) => parameters(text, m.index));
  const mine = new Set((LABELS[systemId] ?? []).map((l) => l.toLowerCase()));

  const found: CriticScore[] = [];
  for (const [code, site] of [['MC', 'Metacritic'], ['GR', 'GameRankings']] as const) {
    if (site === 'Metacritic' && !ON_METACRITIC.has(systemId)) continue;
    let general: number | undefined;
    let own: number | undefined;
    for (const [table, param] of tables.flatMap((t, i) => t.map((p) => [i, p] as const))) {
      const m = param.match(/^\s*(?:(\w+)_)?(MC|GR)(?:_(\w+))?\s*=([\s\S]*)$/);
      if (!m || m[2] !== code) continue;
      for (const line of plainText(m[4]).split('\n')) {
        const s = line.match(
          /^\s*(?:\(?([A-Za-z0-9][A-Za-z0-9 .&/]*?)\)?\s*:?\s+|\(?([A-Za-z0-9 ]+)\)?:\s*)?(\d{1,3}(?:\.\d+)?)\s*(%|\/\s*100\b|\/\s*10\b)/,
        );
        if (!s) continue;
        const score = Math.round(Number(s[3]) * (/10$/.test(s[4]) && !/100/.test(s[4]) ? 10 : 1));
        if (score > 100) continue;
        const label = (m[1] ?? m[3] ?? s[1] ?? s[2])?.trim().toLowerCase();
        // later tables are for remakes and the like
        if (!label) general ??= table === 0 ? score : undefined;
        else if (label.split(/\s*[/&]\s*/).some((l) => mine.has(l))) own ??= score;
      }
    }
    const score = own ?? general;
    if (score !== undefined) found.push({ site, score });
  }
  return found;
}
