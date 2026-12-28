/**
 * Parser for ClrMamePro-style DAT files, the format used throughout
 * libretro-database. Structure is nested `key ( ... )` blocks with
 * quoted or bare values, e.g.:
 *
 *   game (
 *     name "Super Mario World (USA)"
 *     rom ( name "Super Mario World (USA).sfc" size 524288 crc B19ED489 )
 *   )
 */

export interface DatRom {
  name?: string;
  size?: number;
  crc?: string;
}

export interface DatGame {
  name: string;
  serial?: string;
  roms: DatRom[];
}

type Token = { type: 'lparen' | 'rparen' | 'value'; text: string };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;
  while (i < len) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
    } else if (ch === '(') {
      tokens.push({ type: 'lparen', text: '(' });
      i++;
    } else if (ch === ')') {
      tokens.push({ type: 'rparen', text: ')' });
      i++;
    } else if (ch === '"') {
      let j = i + 1;
      let out = '';
      while (j < len && input[j] !== '"') {
        if (input[j] === '\\' && j + 1 < len && (input[j + 1] === '"' || input[j + 1] === '\\')) {
          out += input[j + 1];
          j += 2;
        } else {
          out += input[j];
          j++;
        }
      }
      tokens.push({ type: 'value', text: out });
      i = j + 1;
    } else {
      let j = i;
      while (j < len && !' \t\r\n()"'.includes(input[j])) j++;
      tokens.push({ type: 'value', text: input.slice(i, j) });
      i = j;
    }
  }
  return tokens;
}

/** Parse a DAT file, returning all `game` entries. */
export function parseDat(content: string): DatGame[] {
  const tokens = tokenize(content);
  const games: DatGame[] = [];
  let i = 0;

  function parseBlock(): Record<string, unknown> {
    // assumes current token is lparen; consumes through matching rparen
    i++; // consume (
    const obj: Record<string, unknown> = {};
    while (i < tokens.length && tokens[i].type !== 'rparen') {
      const key = tokens[i].text.toLowerCase();
      i++;
      if (i >= tokens.length) break;
      if (tokens[i].type === 'lparen') {
        const child = parseBlock();
        const existing = obj[key];
        if (existing === undefined) obj[key] = child;
        else if (Array.isArray(existing)) existing.push(child);
        else obj[key] = [existing, child];
      } else if (tokens[i].type === 'value') {
        obj[key] = tokens[i].text;
        i++;
      } else {
        // stray rparen handled by loop condition
      }
    }
    i++; // consume )
    return obj;
  }

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.type === 'value' && tok.text.toLowerCase() === 'game' && tokens[i + 1]?.type === 'lparen') {
      i++;
      const block = parseBlock();
      const name = typeof block.name === 'string' ? block.name : undefined;
      if (!name) continue;
      const romsRaw = block.rom === undefined ? [] : Array.isArray(block.rom) ? block.rom : [block.rom];
      const roms: DatRom[] = romsRaw
        .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
        .map((r) => ({
          name: typeof r.name === 'string' ? r.name : undefined,
          size: typeof r.size === 'string' ? Number(r.size) : undefined,
          crc: typeof r.crc === 'string' ? r.crc.toLowerCase().padStart(8, '0') : undefined,
        }));
      games.push({
        name,
        serial: typeof block.serial === 'string' ? block.serial : undefined,
        roms,
      });
    } else {
      // skip non-game top-level blocks (e.g. clrmamepro header)
      if (tok.type === 'value' && tokens[i + 1]?.type === 'lparen') {
        i++;
        parseBlock();
      } else {
        i++;
      }
    }
  }
  return games;
}

/** Extract the region tag from a No-Intro name, e.g. "Game (USA) (Rev 1)" → "USA" */
export function extractRegion(name: string): string | null {
  const m = name.match(/\(([^)]+)\)/);
  if (!m) return null;
  const KNOWN =
    /USA|Europe|Japan|World|Australia|Canada|France|Germany|Italy|Spain|Korea|China|Brazil|Netherlands|Sweden|UK|Asia|Unknown/i;
  return KNOWN.test(m[1]) ? m[1] : null;
}
