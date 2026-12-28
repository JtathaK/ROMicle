/**
 * Which systems use BIOS files, and which files matter for each. The
 * fingerprints themselves come from libretro's System.dat (see bios.ts).
 */

export interface BiosSlot {
  label: string;
  /** usual file name, as listed in System.dat */
  file: string;
  /** other listed files that do the same job */
  alt?: string[];
  /** any version for this region will do */
  region?: string;
  /** only needed for some games or hardware */
  optional?: boolean;
}

export interface BiosDef {
  systemId: string;
  /** section names in System.dat */
  headings: string[];
  /** can the system's emulators generally run without one? */
  need: 'required' | 'optional';
  about: string;
  /** one file per region, and you only need the ones for your games */
  perRegion?: boolean;
  slots: BiosSlot[];
}

const EUROPE = 'Europe / Australia';

const THREE_DO = [
  'panafz1j.bin', 'panafz10-norsa.bin', 'panafz10e-anvil.bin', 'panafz10e-anvil-norsa.bin',
  'panafz1j-norsa.bin', 'goldstar.bin', 'sanyotry.bin', '3do_arcade_saot.bin',
];
const NEO_GEO_CD = [
  'neocd_f.rom', 'neocd_sf.rom', 'front-sp1.bin', 'neocd_t.rom', 'neocd_st.rom', 'top-sp1.bin',
  'neocd_z.rom', 'neocd_sz.rom', 'uni-bioscd.rom',
];

export const BIOS_DEFS: BiosDef[] = [
  {
    systemId: 'psx',
    perRegion: true,
    headings: ['Sony - PlayStation'],
    need: 'required',
    about: "Use the one that matches your games' region. Any version for that region usually works.",
    slots: [
      { label: 'USA', file: 'scph5501.bin', region: 'USA' },
      { label: EUROPE, file: 'scph5502.bin', region: 'Europe' },
      { label: 'Japan', file: 'scph5500.bin', region: 'Japan' },
    ],
  },
  {
    systemId: 'ps2',
    perRegion: true,
    headings: ['Sony - PlayStation 2'],
    need: 'required',
    about: "Use the one that matches your games' region. The emulator doesn't mind what it's called.",
    slots: [
      { label: 'USA', file: 'ps2-0230a-20080220.bin', region: 'USA' },
      { label: EUROPE, file: 'ps2-0230e-20080220.bin', region: 'Europe' },
      { label: 'Japan', file: 'ps2-0230j-20080220.bin', region: 'Japan' },
    ],
  },
  {
    systemId: 'ps3',
    headings: ['Sony - PlayStation 3'],
    need: 'required',
    about: "The console's system software, which Sony offers as a free download. One file covers every region, and newer is better.",
    slots: [{ label: 'System software', file: 'PS3UPDAT.PUP' }],
  },
  {
    systemId: 'saturn',
    perRegion: true,
    headings: ['Sega - Saturn'],
    need: 'required',
    about: "Use the one that matches your games' region.",
    slots: [
      { label: 'USA / Europe / Australia', file: 'mpr-17933.bin' },
      { label: 'Japan', file: 'sega_101.bin', alt: ['sega_100.bin', 'sega_100a.bin'] },
    ],
  },
  {
    systemId: 'segacd',
    perRegion: true,
    headings: ['Sega - Mega CD - Sega CD'],
    need: 'required',
    about: "Use the one that matches your games' region.",
    slots: [
      { label: 'USA', file: 'bios_CD_U.bin', region: 'USA' },
      { label: EUROPE, file: 'bios_CD_E.bin', region: 'Europe' },
      { label: 'Japan', file: 'bios_CD_J.bin', region: 'Japan' },
    ],
  },
  {
    systemId: 'pcenginecd',
    headings: ['NEC - PC Engine - TurboGrafx 16 - SuperGrafx'],
    need: 'required',
    about: 'System Card 3 runs nearly all CD games.',
    slots: [
      { label: 'System Card 3', file: 'syscard3.pce', alt: ['syscard3u.pce'] },
      { label: 'System Card 2', file: 'syscard2.pce', alt: ['syscard2u.pce'], optional: true },
      { label: 'System Card 1', file: 'syscard1.pce', optional: true },
      { label: 'Game Express card', file: 'gexpress.pce', optional: true },
    ],
  },
  {
    systemId: 'pcfx',
    headings: ['NEC - PC-FX'],
    need: 'required',
    about: 'One file, the same for every game.',
    slots: [{ label: 'Console BIOS', file: 'pcfx.rom', alt: ['pcfxbios.bin', 'pcfxv101.bin'] }],
  },
  {
    systemId: '3do',
    headings: ['3DO Company, The - 3DO'],
    need: 'required',
    about: 'Any one console BIOS will do. Some Japanese games also need the font file.',
    slots: [
      { label: 'Console BIOS (any one)', file: 'panafz10.bin', alt: ['panafz1.bin', ...THREE_DO] },
      {
        label: 'Japanese font',
        file: 'panafz1j-kanji.bin',
        alt: ['panafz1-kanji.bin', 'panafz10ja-anvil-kanji.bin'],
        optional: true,
      },
    ],
  },
  {
    systemId: 'neogeo',
    headings: ['Arcade'],
    need: 'required',
    about: 'One zip that holds every Neo Geo BIOS. Keep it zipped, next to the games.',
    slots: [{ label: 'Neo Geo BIOS set', file: 'neogeo.zip' }],
  },
  {
    systemId: 'neogeocd',
    headings: ['SNK - NeoGeo CD'],
    need: 'required',
    about: 'Any one console BIOS will do.',
    slots: [
      { label: 'Console BIOS (any one)', file: 'neocd.bin', alt: NEO_GEO_CD },
      { label: 'Zoom table', file: '000-lo.lo', alt: ['ng-lo.rom'], optional: true },
    ],
  },
  {
    systemId: 'cdi',
    headings: ['Philips - CD-i'],
    need: 'required',
    about: 'A MAME set. Keep it zipped.',
    slots: [
      { label: 'CD-i Mono-I', file: 'cdimono1.zip' },
      { label: 'CD-i Mono-II', file: 'cdimono2.zip', optional: true },
      { label: 'CD-i 910', file: 'cdibios.zip', optional: true },
    ],
  },
  {
    systemId: 'colecovision',
    headings: ['Coleco - ColecoVision'],
    need: 'required',
    about: 'One file, the same for every game.',
    slots: [{ label: 'Console BIOS', file: 'colecovision.rom' }],
  },
  {
    systemId: 'intellivision',
    headings: ['Mattel - Intellivision'],
    need: 'required',
    about: 'Both files are needed.',
    slots: [
      { label: 'Executive ROM', file: 'exec.bin' },
      { label: 'Graphics ROM', file: 'grom.bin' },
    ],
  },
  {
    systemId: 'odyssey2',
    headings: ['Magnavox - Odyssey2'],
    need: 'required',
    about: 'The Odyssey 2 file is enough for most games. The rest are for other Videopac models.',
    slots: [
      { label: 'Odyssey 2 / G7000', file: 'o2rom.bin' },
      { label: 'Videopac+ G7400', file: 'g7400.bin', optional: true },
      { label: 'French G7000', file: 'c52.bin', optional: true },
      { label: 'French G7400', file: 'jopac.bin', optional: true },
    ],
  },
  {
    systemId: 'lynx',
    headings: ['Atari - Lynx'],
    need: 'required',
    about: 'Needed by Mednafen / Beetle Lynx. The Handy emulator can do without it.',
    slots: [{ label: 'Boot ROM', file: 'lynxboot.img' }],
  },
  {
    systemId: 'xbox',
    headings: ['Microsoft - Xbox'],
    need: 'required',
    about: 'Both files are needed. The xemu emulator also wants a hard disk image, which its site provides.',
    slots: [
      { label: 'Boot ROM', file: 'mcpx_1.0.bin' },
      { label: 'Flash BIOS', file: 'Complex_4627v1.03.bin' },
    ],
  },
  {
    systemId: 'dreamcast',
    headings: ['Sega - Dreamcast'],
    need: 'optional',
    about: 'Flycast has its own replacement. The real one can fix some games and adds the start-up menu.',
    slots: [
      { label: 'Console BIOS', file: 'dc_boot.bin' },
      { label: 'Flash settings', file: 'flash.bin', optional: true },
    ],
  },
  {
    systemId: 'gamecube',
    perRegion: true,
    headings: ['Nintendo - GameCube'],
    need: 'optional',
    about: 'Dolphin runs games without it. It only adds the start-up animation.',
    slots: [
      { label: 'USA / Japan', file: 'gc-ntsc-12.bin', alt: ['gc-ntsc-11.bin', 'gc-ntsc-10.bin'] },
      { label: EUROPE, file: 'gc-pal-12.bin', alt: ['gc-pal-11.bin', 'gc-pal-10.bin'] },
    ],
  },
  {
    systemId: 'gba',
    headings: ['Nintendo - Game Boy Advance'],
    need: 'optional',
    about: 'mGBA has its own replacement, but gpSP needs the real one.',
    slots: [{ label: 'Console BIOS', file: 'gba_bios.bin' }],
  },
  {
    systemId: 'nds',
    headings: ['Nintendo - Nintendo DS'],
    need: 'optional',
    about: 'melonDS and DeSmuME run most games without them.',
    slots: [
      { label: 'ARM7 BIOS', file: 'bios7.bin' },
      { label: 'ARM9 BIOS', file: 'bios9.bin' },
      { label: 'Firmware', file: 'firmware.bin' },
    ],
  },
  {
    systemId: 'gb',
    headings: ['Nintendo - Gameboy'],
    need: 'optional',
    about: 'Only adds the start-up logo.',
    slots: [{ label: 'Boot ROM', file: 'gb_bios.bin', alt: ['dmg0_rom.bin'] }],
  },
  {
    systemId: 'gbc',
    headings: ['Nintendo - Gameboy Color'],
    need: 'optional',
    about: 'Only adds the start-up logo.',
    slots: [{ label: 'Boot ROM', file: 'gbc_bios.bin', alt: ['cgb0_boot.bin', 'cgb_agb_boot.bin'] }],
  },
  {
    systemId: 'nes',
    headings: ['Nintendo - Famicom Disk System'],
    need: 'optional',
    about: 'Only for Famicom Disk System games (.fds files).',
    slots: [{ label: 'Disk System BIOS', file: 'disksys.rom' }],
  },
  {
    systemId: 'snes',
    headings: ['Nintendo - Satellaview', 'Nintendo - SuFami Turbo', 'Nintendo - Super Game Boy'],
    need: 'optional',
    about: 'Only for these add-ons. Ordinary games run without them.',
    slots: [
      { label: 'Satellaview', file: 'BS-X.bin', alt: ['BS-X (En).bin', 'BS-X (En) (DRM-Free).bin'] },
      { label: 'SuFami Turbo', file: 'STBIOS.bin' },
      { label: 'Super Game Boy', file: 'SGB1.sfc', alt: ['SGB2.sfc'] },
    ],
  },
  {
    systemId: 'n64',
    headings: ['Nintendo - Nintendo 64DD'],
    need: 'optional',
    about: 'Only for 64DD disk games.',
    slots: [{ label: '64DD BIOS', file: '64DD_IPL.bin', alt: ['IPL.n64'] }],
  },
  {
    systemId: 'pokemini',
    headings: ['Nintendo - Pokemon Mini'],
    need: 'optional',
    about: 'PokeMini has its own replacement.',
    slots: [{ label: 'Console BIOS', file: 'bios.min' }],
  },
  {
    systemId: 'mastersystem',
    perRegion: true,
    headings: ['Sega - Master System - Mark III'],
    need: 'optional',
    about: 'Only adds the start-up screen.',
    slots: [
      { label: 'USA / Europe / Australia', file: 'bios_U.sms', alt: ['bios_E.sms'] },
      { label: 'Japan', file: 'bios_J.sms' },
    ],
  },
  {
    systemId: 'gamegear',
    headings: ['Sega - Game Gear'],
    need: 'optional',
    about: 'Only adds the start-up screen.',
    slots: [{ label: 'Boot ROM', file: 'bios.gg' }],
  },
  {
    systemId: 'genesis',
    headings: ['Sega - Mega Drive - Genesis'],
    need: 'optional',
    about: 'Only adds the start-up screen.',
    slots: [{ label: 'Boot ROM', file: 'bios_MD.bin' }],
  },
  {
    systemId: 'sega32x',
    headings: ['Sega - 32X'],
    need: 'optional',
    about: 'PicoDrive runs games without them.',
    slots: [
      { label: '68000 boot ROM', file: '32X_G_BIOS.bin' },
      { label: 'Master SH-2 boot ROM', file: '32X_M_BIOS.bin' },
      { label: 'Slave SH-2 boot ROM', file: '32X_S_BIOS.bin' },
    ],
  },
  {
    systemId: 'atari5200',
    headings: ['Atari - 5200'],
    need: 'optional',
    about: 'Some emulators have their own replacement.',
    slots: [{ label: 'Console BIOS', file: '5200.rom' }],
  },
  {
    systemId: 'atari7800',
    headings: ['Atari - 7800'],
    need: 'optional',
    about: 'Games run without it.',
    slots: [{ label: 'Console BIOS', file: '7800 BIOS (U).rom', alt: ['7800 BIOS (E).rom'] }],
  },
  {
    systemId: 'jaguar',
    headings: ['Atari - Jaguar'],
    need: 'optional',
    about: 'Cartridge games run without it. The CD file is for Jaguar CD games.',
    slots: [
      { label: 'Boot ROM', file: 'jagboot.rom', alt: ['jagboot_m.rom'] },
      { label: 'Jaguar CD', file: '[BIOS] Atari Jaguar CD (World).j64' },
    ],
  },
];

const byHeading = new Map(BIOS_DEFS.flatMap((d) => d.headings.map((h) => [h, d] as const)));
const byId = new Map(BIOS_DEFS.map((d) => [d.systemId, d]));

export const biosDefForHeading = (heading: string) => byHeading.get(heading);
export const biosDefForSystem = (systemId: string) => byId.get(systemId);

/**
 * Genuine PlayStation versions that System.dat leaves out: [name, crc32].
 * Listed by both psx-spx (consoledev.net) and FreePSXBoot.
 */
export const EXTRA_PS1: [string, string][] = [
  ['scph1001.bin', '55847d8c'], // 2.0 USA
  ['scph1001.bin', 'aff00f2f'], // 2.1 USA
  ['scph1002.bin', '86c30531'], // 2.1 Europe
  ['scph1002.bin', '1e26792f'], // 2.2 Europe
  ['scph5000.bin', '24fc7e17'], // 2.2 Japan
  ['scph7000.bin', 'ec541cd0'], // 4.0 Japan
  ['scph7500.bin', 'ec541cd0'],
  ['scph9000.bin', 'ec541cd0'],
  ['scph7000w.bin', 'b7c43dad'], // 4.1 Asia
  ['scph101.bin', '6a0e22a0'], // 4.4 USA
];

/** Version and region for files that don't say so themselves. Keyed by lower-case name. */
export const KNOWN_DETAILS: Record<string, { version?: string; region?: string }> = {
  'scph1000.bin': { version: '1.0', region: 'Japan' },
  'mpr-17933.bin': { version: '1.01', region: 'USA / Europe' },
  'sega_100.bin': { version: '1.00', region: 'Japan' },
  'sega_100a.bin': { version: '1.00a', region: 'Japan' },
  'sega_101.bin': { version: '1.01', region: 'Japan' },
  'bios_cd_u.bin': { region: 'USA' },
  'bios_cd_e.bin': { region: 'Europe' },
  'bios_cd_j.bin': { region: 'Japan' },
  'bios_u.sms': { region: 'USA / Europe' },
  'bios_j.sms': { region: 'Japan' },
  'syscard1.pce': { version: '1', region: 'Japan' },
  'syscard2.pce': { version: '2', region: 'Japan' },
  'syscard2u.pce': { version: '2', region: 'USA' },
  'syscard3.pce': { version: '3', region: 'Japan' },
  'syscard3u.pce': { version: '3', region: 'USA' },
  'pcfxv101.bin': { version: '1.01', region: 'Japan' },
  'gc-ntsc-10.bin': { version: '1.0', region: 'USA / Japan' },
  'gc-ntsc-11.bin': { version: '1.1', region: 'USA / Japan' },
  'gc-ntsc-12.bin': { version: '1.2', region: 'USA / Japan' },
  'gc-pal-10.bin': { version: '1.0', region: 'Europe' },
  'gc-pal-11.bin': { version: '1.1', region: 'Europe' },
  'gc-pal-12.bin': { version: '1.2', region: 'Europe' },
  'mcpx_1.0.bin': { version: '1.0' },
  'complex_4627v1.03.bin': { version: '4627 (modified, 1.03)' },
  '7800 bios (u).rom': { region: 'USA' },
  '7800 bios (e).rom': { region: 'Europe' },
};

/** Files that legitimately differ from one copy to the next, so a mismatch means nothing. */
export const VARYING_FILES: Record<string, string> = {
  'firmware.bin': "Every console stores its own settings in this file, so it can't be checked",
  'flash.bin': "Every console stores its own settings in this file, so it can't be checked",
};
export const MAME_SET_NOTE =
  "The contents of this set change between MAME versions, so it can't be checked";
