import fsp from 'node:fs/promises';

/** What a BIOS file says about itself. */
export interface BiosText {
  systemId: string;
  version: string;
  region: string | null;
  /** yyyy-mm-dd */
  released: string | null;
}

const PS1_REGIONS: Record<string, string> = {
  A: 'USA',
  E: 'Europe',
  J: 'Japan',
  I: 'Japan',
};

// letters as used by PCSX2 (pcsx2/ps2/BiosTools.cpp)
const PS2_REGIONS: Record<string, string> = {
  J: 'Japan',
  A: 'USA',
  E: 'Europe',
  H: 'Asia',
  C: 'China',
  K: 'Korea',
  R: 'Russia',
};

const DIR_ENTRY = 16;
const PS2_DIR_START = Buffer.from('RESET\0\0\0\0\0', 'latin1');

/**
 * PlayStation 2: the ROM starts with a directory of its parts (name[10],
 * extra size, size). ROMVER holds e.g. "0160EC20011004".
 */
function readPs2(buf: Buffer): BiosText | null {
  // the directory's first entry is always RESET, on a 16-byte boundary
  let start = buf.indexOf(PS2_DIR_START);
  while (start >= 0 && start % DIR_ENTRY !== 0) start = buf.indexOf(PS2_DIR_START, start + 1);
  if (start < 0) return null;
  let offset = 0;
  for (let p = start; p + DIR_ENTRY <= buf.length && buf[p] !== 0; p += DIR_ENTRY) {
    const name = buf.toString('latin1', p, p + 10).replace(/\0.*$/s, '');
    const size = buf.readUInt32LE(p + 12);
    if (name === 'ROMVER') {
      const m = buf
        .toString('latin1', offset, offset + 14)
        .match(/^(\d\d)(\d\d)([A-Z])([A-Z])(\d{4})(\d\d)(\d\d)$/);
      if (!m) return null;
      const region = PS2_REGIONS[m[3]] ?? null;
      return {
        systemId: 'ps2',
        version: `${Number(m[1])}.${m[2]}${m[4] === 'D' ? ' (developer)' : ''}`,
        region,
        released: `${m[5]}-${m[6]}-${m[7]}`,
      };
    }
    offset += Math.ceil(size / DIR_ENTRY) * DIR_ENTRY;
  }
  return null;
}

/** PlayStation: "System ROM Version 3.0 11/18/96 A" (all but the very first, 1.0). */
function readPs1(buf: Buffer): BiosText | null {
  const at = buf.indexOf('System ROM Version ', 0, 'latin1');
  if (at < 0) return null;
  const m = buf
    .toString('latin1', at, at + 48)
    .match(/^System ROM Version (\d\.\d) (\d\d)\/(\d\d)\/(\d\d)(?: ([A-Z]))?/);
  if (!m) return null;
  const century = Number(m[4]) >= 90 ? '19' : '20';
  return {
    systemId: 'psx',
    version: m[1],
    // 1.1 has no letter, and was only sold in Japan
    region: m[5] ? PS1_REGIONS[m[5]] ?? null : 'Japan',
    released: `${century}${m[4]}-${m[2]}-${m[3]}`,
  };
}

/** Mega-CD: a normal Mega Drive header, with the version at the end of the serial. */
function readSegaCd(buf: Buffer): BiosText | null {
  if (buf.length !== 128 * 1024 || buf.toString('latin1', 0x100, 0x104) !== 'SEGA') return null;
  const version = buf.toString('latin1', 0x180, 0x190).match(/^BR .*-(\d\.\d\d\w?)/);
  if (!version) return null;
  const region = { U: 'USA', E: 'Europe', J: 'Japan' }[String.fromCharCode(buf[0x1f0])];
  return { systemId: 'segacd', version: version[1], region: region ?? null, released: null };
}

/** GameCube: "PAL  Revision 1.0" in the unscrambled copyright text. */
function readGameCube(buf: Buffer): BiosText | null {
  const text = buf.toString('latin1', 0, 0x100);
  if (!text.includes('Nintendo') || !text.includes('ArtX')) return null;
  const m = text.match(/(PAL|MPAL|NTSC)\s+Revision (\d\.\d)/);
  if (!m) return null;
  return {
    systemId: 'gamecube',
    version: m[2],
    region: m[1] === 'NTSC' ? 'USA / Japan' : m[1] === 'PAL' ? 'Europe' : 'Brazil',
    released: null,
  };
}

/** Looks for a version written inside the file. */
export function readBiosText(buf: Buffer): BiosText | null {
  // PS2 first: it contains a PlayStation BIOS too
  return readPs2(buf) ?? readPs1(buf) ?? readSegaCd(buf) ?? readGameCube(buf);
}

/** PlayStation 3 update package: entry 0x100 is a small text file such as "4.91". */
export async function readPs3Version(filePath: string): Promise<BiosText | null> {
  const handle = await fsp.open(filePath, 'r');
  try {
    const head = Buffer.alloc(48 + 32 * 64);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    if (bytesRead < 48 || head.toString('latin1', 0, 8) !== 'SCEUF\0\0\0') return null;
    const count = Math.min(Number(head.readBigUInt64BE(24)), 64);
    for (let i = 0, p = 48; i < count && p + 32 <= bytesRead; i++, p += 32) {
      if (head.readBigUInt64BE(p) !== 0x100n) continue;
      const text = Buffer.alloc(16);
      await handle.read(text, 0, text.length, Number(head.readBigUInt64BE(p + 8)));
      const m = text.toString('latin1').match(/^\d\.\d\d/);
      return m && { systemId: 'ps3', version: m[0], region: null, released: null };
    }
    return null;
  } finally {
    await handle.close();
  }
}
