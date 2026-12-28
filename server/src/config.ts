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
  libretroDbBase:
    process.env.LIBRETRO_DB_BASE ??
    'https://raw.githubusercontent.com/libretro/libretro-database/master',
  /** GitHub org holding one box-art repo per system (primary source) */
  thumbnailsGithubBase:
    process.env.THUMBNAILS_GITHUB_BASE ?? 'https://raw.githubusercontent.com/libretro-thumbnails',
  /** libretro's thumbnail site — same images, used when GitHub has no match */
  thumbnailsBase: process.env.THUMBNAILS_BASE ?? 'https://thumbnails.libretro.com',
};

export function ensureDirs() {
  fs.mkdirSync(config.configDir, { recursive: true });
  fs.mkdirSync(path.join(config.configDir, 'mediacover'), { recursive: true });
}
