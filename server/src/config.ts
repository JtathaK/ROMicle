import path from 'node:path';
import fs from 'node:fs';

function firstExisting(candidates: string[], fallback: string): string {
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return fallback;
}

const isDocker = fs.existsSync('/.dockerenv') || process.env.ROMICLE_DOCKER === '1';

export const config = {
  isDocker,
  port: Number(process.env.PORT ?? 8484),
  host: process.env.HOST ?? '0.0.0.0',
  configDir:
    process.env.CONFIG_DIR ?? (isDocker ? '/config' : path.resolve(process.cwd(), '..', 'config')),
  romsDir:
    process.env.ROMS_DIR ??
    (isDocker
      ? '/roms'
      : firstExisting(
          [path.resolve(process.cwd(), '..', 'dev', 'roms')],
          path.resolve(process.cwd(), '..', 'dev', 'roms'),
        )),
  /** network folders of shared collections */
  collectionsDir: process.env.COLLECTIONS_DIR ?? '',
  /** each folder in here is a drive plugged into the server */
  usbDir: process.env.USB_DIR ?? '/usb',
  libretroDbBase:
    process.env.LIBRETRO_DB_BASE ??
    'https://raw.githubusercontent.com/libretro/libretro-database/master',
  launchboxUrl: process.env.LAUNCHBOX_URL ?? 'https://gamesdb.launchbox-app.com/Metadata.zip',
  /** GitHub org holding one box-art repo per system (primary source) */
  thumbnailsGithubBase:
    process.env.THUMBNAILS_GITHUB_BASE ?? 'https://raw.githubusercontent.com/libretro-thumbnails',
  /** libretro's thumbnail site — same images, used when GitHub has no match */
  thumbnailsBase: process.env.THUMBNAILS_BASE ?? 'https://thumbnails.libretro.com',
};

// inside the ROM folder unless told otherwise, as links only work within one share
config.collectionsDir ||= path.join(config.romsDir, '_collections');

export function ensureDirs() {
  fs.mkdirSync(config.configDir, { recursive: true });
  fs.mkdirSync(path.join(config.configDir, 'mediacover'), { recursive: true });
}
