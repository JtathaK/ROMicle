// Creates a fake ROM library under dev/roms for local development.
// Filenames follow real No-Intro naming so they match the libretro DATs
// by name (the file contents are fake, so CRC matching won't apply).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'roms');

const library = {
  snes: [
    'Super Mario World (USA).sfc',
    'Chrono Trigger (USA).sfc',
    'Super Metroid (Japan, USA) (En,Ja).sfc',
    'Legend of Zelda, The - A Link to the Past (USA).sfc',
    'Donkey Kong Country (USA) (Rev 1).sfc',
    'EarthBound (USA).sfc',
    'Final Fantasy III (USA).sfc',
    'Mega Man X (USA).sfc',
    'Street Fighter II - The World Warrior (USA).sfc',
    'Some Random Homebrew Game.sfc', // intentionally unmatched
  ],
  nes: [
    'Super Mario Bros. (World).nes',
    'Super Mario Bros. 3 (USA).nes',
    'Metroid (USA).nes',
    'Mega Man 2 (USA).nes',
    'Castlevania (USA).nes',
    'Contra (USA).nes',
  ],
  gba: [
    'Metroid Fusion (USA, Australia).gba',
    'Golden Sun (USA, Europe).gba',
    'Advance Wars (USA).gba',
    'Mario Kart - Super Circuit (USA).gba',
    'Castlevania - Aria of Sorrow (USA).gba',
  ],
};

fs.rmSync(root, { recursive: true, force: true });

for (const [system, files] of Object.entries(library)) {
  const dir = path.join(root, system);
  fs.mkdirSync(dir, { recursive: true });
  for (const file of files) {
    fs.writeFileSync(path.join(dir, file), `fake rom: ${file}`);
  }
}

// one zipped rom to exercise the zip central-directory CRC reader
function makeZip(entryName, data) {
  const crc = zlib.crc32(data) >>> 0;
  const nameBuf = Buffer.from(entryName);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version
  local.writeUInt16LE(0, 8); // method: store
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  const localPart = Buffer.concat([local, nameBuf, data]);
  // central offset-of-local-header field (byte 42) stays 0 — single entry at file start
  const centralPart = Buffer.concat([central, nameBuf]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralPart.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);
  return Buffer.concat([localPart, centralPart, eocd]);
}

const zipData = Buffer.from('fake rom: Super Mario Kart');
fs.writeFileSync(
  path.join(root, 'snes', 'Super Mario Kart (USA).zip'),
  makeZip('Super Mario Kart (USA).sfc', zipData),
);

console.log('sample library created at', root);
