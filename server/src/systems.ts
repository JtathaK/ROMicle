export interface SystemDef {
  id: string;
  name: string;
  /** libretro playlist name — used for both DAT filename and thumbnail directory */
  libretroName: string;
  /** folder-name aliases (normalized: lowercase alphanumerics only) */
  aliases: string[];
  /** rom file extensions (lowercase, no dot). zip/7z always accepted. */
  extensions: string[];
}

export const SYSTEM_DEFS: SystemDef[] = [
  {
    id: 'nes',
    name: 'Nintendo Entertainment System',
    libretroName: 'Nintendo - Nintendo Entertainment System',
    aliases: ['nes', 'famicom', 'fc', 'nintendoentertainmentsystem', 'nintendo'],
    extensions: ['nes', 'fds', 'unf', 'unif'],
  },
  {
    id: 'snes',
    name: 'Super Nintendo',
    libretroName: 'Nintendo - Super Nintendo Entertainment System',
    aliases: ['snes', 'supernintendo', 'supernes', 'sfc', 'superfamicom', 'supernintendoentertainmentsystem'],
    extensions: ['sfc', 'smc', 'fig', 'swc'],
  },
  {
    id: 'n64',
    name: 'Nintendo 64',
    libretroName: 'Nintendo - Nintendo 64',
    aliases: ['n64', 'nintendo64'],
    extensions: ['n64', 'z64', 'v64', 'ndd'],
  },
  {
    id: 'gb',
    name: 'Game Boy',
    libretroName: 'Nintendo - Game Boy',
    aliases: ['gb', 'gameboy'],
    extensions: ['gb'],
  },
  {
    id: 'gbc',
    name: 'Game Boy Color',
    libretroName: 'Nintendo - Game Boy Color',
    aliases: ['gbc', 'gameboycolor', 'gameboycolour'],
    extensions: ['gbc'],
  },
  {
    id: 'gba',
    name: 'Game Boy Advance',
    libretroName: 'Nintendo - Game Boy Advance',
    aliases: ['gba', 'gameboyadvance'],
    extensions: ['gba'],
  },
  {
    id: 'nds',
    name: 'Nintendo DS',
    libretroName: 'Nintendo - Nintendo DS',
    aliases: ['nds', 'ds', 'nintendods'],
    extensions: ['nds'],
  },
  {
    id: '3ds',
    name: 'Nintendo 3DS',
    libretroName: 'Nintendo - Nintendo 3DS',
    aliases: ['3ds', 'n3ds', 'nintendo3ds'],
    extensions: ['3ds', 'cia', 'cxi'],
  },
  {
    id: 'gamecube',
    name: 'GameCube',
    libretroName: 'Nintendo - GameCube',
    aliases: ['gamecube', 'gc', 'ngc', 'nintendogamecube'],
    extensions: ['iso', 'gcm', 'gcz', 'rvz', 'ciso'],
  },
  {
    id: 'wii',
    name: 'Wii',
    libretroName: 'Nintendo - Wii',
    aliases: ['wii', 'nintendowii'],
    extensions: ['iso', 'wbfs', 'rvz', 'wad'],
  },
  {
    id: 'virtualboy',
    name: 'Virtual Boy',
    libretroName: 'Nintendo - Virtual Boy',
    aliases: ['virtualboy', 'vb'],
    extensions: ['vb'],
  },
  {
    id: 'genesis',
    name: 'Sega Genesis / Mega Drive',
    libretroName: 'Sega - Mega Drive - Genesis',
    aliases: ['genesis', 'megadrive', 'md', 'segagenesis', 'segamegadrive', 'gen'],
    extensions: ['md', 'gen', 'bin', 'smd'],
  },
  {
    id: 'mastersystem',
    name: 'Sega Master System',
    libretroName: 'Sega - Master System - Mark III',
    aliases: ['mastersystem', 'sms', 'segamastersystem'],
    extensions: ['sms'],
  },
  {
    id: 'gamegear',
    name: 'Sega Game Gear',
    libretroName: 'Sega - Game Gear',
    aliases: ['gamegear', 'gg', 'segagamegear'],
    extensions: ['gg'],
  },
  {
    id: 'sega32x',
    name: 'Sega 32X',
    libretroName: 'Sega - 32X',
    aliases: ['32x', 'sega32x'],
    extensions: ['32x', 'bin'],
  },
  {
    id: 'segacd',
    name: 'Sega CD',
    libretroName: 'Sega - Mega-CD - Sega CD',
    aliases: ['segacd', 'megacd', 'segamegacd'],
    extensions: ['cue', 'chd', 'iso', 'bin'],
  },
  {
    id: 'saturn',
    name: 'Sega Saturn',
    libretroName: 'Sega - Saturn',
    aliases: ['saturn', 'segasaturn'],
    extensions: ['cue', 'chd', 'iso', 'bin'],
  },
  {
    id: 'dreamcast',
    name: 'Sega Dreamcast',
    libretroName: 'Sega - Dreamcast',
    aliases: ['dreamcast', 'dc', 'segadreamcast'],
    extensions: ['gdi', 'chd', 'cdi', 'cue', 'bin'],
  },
  {
    id: 'psx',
    name: 'PlayStation',
    libretroName: 'Sony - PlayStation',
    aliases: ['psx', 'ps1', 'playstation', 'sonyplaystation'],
    extensions: ['cue', 'chd', 'iso', 'bin', 'pbp', 'img', 'ecm'],
  },
  {
    id: 'ps2',
    name: 'PlayStation 2',
    libretroName: 'Sony - PlayStation 2',
    aliases: ['ps2', 'playstation2', 'sonyplaystation2'],
    extensions: ['iso', 'chd', 'cso', 'bin', 'mdf'],
  },
  {
    id: 'psp',
    name: 'PlayStation Portable',
    libretroName: 'Sony - PlayStation Portable',
    aliases: ['psp', 'playstationportable', 'sonyplaystationportable'],
    extensions: ['iso', 'cso', 'chd', 'pbp'],
  },
  {
    id: 'pcengine',
    name: 'PC Engine / TurboGrafx-16',
    libretroName: 'NEC - PC Engine - TurboGrafx 16',
    aliases: ['pcengine', 'turbografx', 'turbografx16', 'tg16', 'pce'],
    extensions: ['pce', 'sgx'],
  },
  {
    id: 'atari2600',
    name: 'Atari 2600',
    libretroName: 'Atari - 2600',
    aliases: ['atari2600', '2600'],
    extensions: ['a26', 'bin'],
  },
  {
    id: 'atari5200',
    name: 'Atari 5200',
    libretroName: 'Atari - 5200',
    aliases: ['atari5200', '5200'],
    extensions: ['a52', 'bin'],
  },
  {
    id: 'atari7800',
    name: 'Atari 7800',
    libretroName: 'Atari - 7800',
    aliases: ['atari7800', '7800'],
    extensions: ['a78', 'bin'],
  },
  {
    id: 'lynx',
    name: 'Atari Lynx',
    libretroName: 'Atari - Lynx',
    aliases: ['lynx', 'atarilynx'],
    extensions: ['lnx'],
  },
  {
    id: 'jaguar',
    name: 'Atari Jaguar',
    libretroName: 'Atari - Jaguar',
    aliases: ['jaguar', 'atarijaguar'],
    extensions: ['j64', 'jag', 'rom', 'bin'],
  },
  {
    id: 'ngp',
    name: 'Neo Geo Pocket',
    libretroName: 'SNK - Neo Geo Pocket',
    aliases: ['ngp', 'neogeopocket'],
    extensions: ['ngp'],
  },
  {
    id: 'ngpc',
    name: 'Neo Geo Pocket Color',
    libretroName: 'SNK - Neo Geo Pocket Color',
    aliases: ['ngpc', 'neogeopocketcolor'],
    extensions: ['ngc', 'ngpc'],
  },
  {
    id: 'wonderswan',
    name: 'WonderSwan',
    libretroName: 'Bandai - WonderSwan',
    aliases: ['wonderswan', 'ws'],
    extensions: ['ws'],
  },
  {
    id: 'wonderswancolor',
    name: 'WonderSwan Color',
    libretroName: 'Bandai - WonderSwan Color',
    aliases: ['wonderswancolor', 'wsc'],
    extensions: ['wsc'],
  },
  {
    id: 'colecovision',
    name: 'ColecoVision',
    libretroName: 'Coleco - ColecoVision',
    aliases: ['colecovision', 'coleco'],
    extensions: ['col'],
  },
  {
    id: 'intellivision',
    name: 'Intellivision',
    libretroName: 'Mattel - Intellivision',
    aliases: ['intellivision', 'intv'],
    extensions: ['int', 'bin'],
  },
  {
    id: 'vectrex',
    name: 'Vectrex',
    libretroName: 'GCE - Vectrex',
    aliases: ['vectrex'],
    extensions: ['vec', 'bin'],
  },
  {
    id: 'sg1000',
    name: 'Sega SG-1000',
    libretroName: 'Sega - SG-1000',
    aliases: ['sg1000', 'sg'],
    extensions: ['sg'],
  },
  {
    id: 'ps3',
    name: 'PlayStation 3',
    libretroName: 'Sony - PlayStation 3',
    aliases: ['ps3', 'playstation3', 'sonyplaystation3'],
    extensions: ['iso', 'pkg'],
  },
  {
    id: 'xbox',
    name: 'Xbox',
    libretroName: 'Microsoft - Xbox',
    aliases: ['xbox', 'microsoftxbox'],
    extensions: ['iso', 'xiso'],
  },
  {
    id: 'xbox360',
    name: 'Xbox 360',
    libretroName: 'Microsoft - Xbox 360',
    aliases: ['xbox360', 'x360', 'microsoftxbox360'],
    extensions: ['iso', 'xex', 'god'],
  },
  {
    id: 'pcenginecd',
    name: 'TurboGrafx-CD / PC Engine CD',
    libretroName: 'NEC - PC Engine CD - TurboGrafx-CD',
    aliases: ['pcenginecd', 'pcecd', 'turbografxcd', 'tgcd', 'tg16cd'],
    extensions: ['cue', 'chd', 'iso', 'bin'],
  },
  {
    id: 'pcfx',
    name: 'PC-FX',
    libretroName: 'NEC - PC-FX',
    aliases: ['pcfx', 'necpcfx'],
    extensions: ['cue', 'chd', 'iso', 'bin'],
  },
  {
    id: '3do',
    name: '3DO',
    libretroName: 'The 3DO Company - 3DO',
    aliases: ['3do', 'panasonic3do'],
    extensions: ['cue', 'chd', 'iso', 'bin'],
  },
  {
    id: 'cdi',
    name: 'Philips CD-i',
    libretroName: 'Philips - CD-i',
    aliases: ['cdi', 'philipscdi'],
    extensions: ['cue', 'chd', 'iso', 'bin'],
  },
  {
    id: 'neogeo',
    name: 'Neo Geo',
    libretroName: 'SNK - Neo Geo',
    aliases: ['neogeo', 'neogeoaes', 'neogeomvs'],
    extensions: ['neo'],
  },
  {
    id: 'neogeocd',
    name: 'Neo Geo CD',
    libretroName: 'SNK - Neo Geo CD',
    aliases: ['neogeocd', 'ngcd'],
    extensions: ['cue', 'chd', 'iso', 'bin'],
  },
  {
    id: 'odyssey2',
    name: 'Magnavox Odyssey 2',
    libretroName: 'Magnavox - Odyssey2',
    aliases: ['odyssey2', 'odyssey', 'o2', 'videopac'],
    extensions: ['bin'],
  },
  {
    id: 'pokemini',
    name: 'Pokemon Mini',
    libretroName: 'Nintendo - Pokemon Mini',
    aliases: ['pokemonmini', 'pokemini'],
    extensions: ['min'],
  },
];

export const ARCHIVE_EXTENSIONS = ['zip', '7z'];

export function normalizeFolderName(folder: string): string {
  return folder.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const aliasMap = new Map<string, SystemDef>();
for (const def of SYSTEM_DEFS) {
  for (const alias of def.aliases) aliasMap.set(alias, def);
  aliasMap.set(normalizeFolderName(def.name), def);
  aliasMap.set(normalizeFolderName(def.libretroName), def);
  aliasMap.set(def.id, def);
}

export function systemForFolder(folder: string): SystemDef | undefined {
  return aliasMap.get(normalizeFolderName(folder));
}

export function systemById(id: string): SystemDef | undefined {
  return SYSTEM_DEFS.find((s) => s.id === id);
}

/** candidate DAT paths within libretro-database, tried in order */
export function datPathCandidates(def: SystemDef): string[] {
  const file = `${def.libretroName}.dat`;
  return [
    `metadat/no-intro/${file}`,
    `metadat/redump/${file}`,
    `dat/${file}`,
  ];
}
