<p align="center"><img src="docs/logo.svg" width="260" alt="ROMicle"></p>

# ROMicle

An **arr-style ROM library manager** — Sonarr/Radarr, but for your ROM collection.

ROMicle scans a folder-per-system ROM library, shows every system and game with box
art, tracks which games you're **missing** against complete No-Intro/Redump game
lists, and — just like the other arr apps — lets you mark games as **Wanted**, search
your Newznab/Torznab indexers, and send grabs to **SABnzbd** (usenet) or
**qBittorrent** (torrents). Finished downloads are imported into the right system
folder automatically, renamed to their canonical No-Intro name.

## Screenshots

**Library:** every system, and how much of it you have

![ROMicle library page showing 17 systems with progress bars](docs/screenshots/library.webp)

**System page:** box art for every game, with region, have/missing and wanted filters

![ROMicle Super Nintendo page showing game covers](docs/screenshots/super-nintendo.webp)

## Features

- **Library scan** — point it at a ROM folder with one folder per system
  (`roms/snes`, `roms/n64`, `roms/psx`, …). ~45 systems recognized out of the box —
  everything through the PS3 generation (NES → PS3, Xbox 360, Wii) — with
  per-folder overrides for unusual names.
- **Add System** — systems are auto-detected from folders, or added manually from
  the Library page; ROMicle creates the folder and pulls the game database.
- **Accurate matching** — ROMs are matched to the No-Intro/Redump database by CRC32
  first (including inside `.zip` files, read from the zip directory without
  decompressing), falling back to smart filename matching.
- **Box art** — scraped automatically from libretro-thumbnails. No API keys, no
  accounts. Art is cached in `/config`.
- **Have / Missing / All toggle** — every system view can flip between the games you
  have, the full canonical game list, and what's missing.
- **Tidy lists** — each game appears once, using the version you have or the best one for
  your region. Demos, prototypes, pirates, homebrew and modern re-releases are hidden.
  One setting brings every version back.
- **Quick navigation** — A–Z jump bar (or just press a letter), continuous scrolling,
  system shortcuts in the sidebar, find and sort boxes, adjustable cover size.
- **Wanted list** — bookmark missing games (or "Want all missing"), then run a manual
  interactive search per game, exactly like Sonarr's release search.
- **Indexers** — any Newznab or Torznab endpoint, including Prowlarr / Jackett /
  NZBHydra proxied indexers.
- **Download clients** — SABnzbd (NZB) and qBittorrent (torrents), with live queue
  progress in the Activity page and automatic import + rename on completion.
- **BIOS files** — see which systems need one, which you have, and each file's version and
  region, worked out from its contents rather than its name.
- **System page** — health checks, live CPU and memory use, disk space, uptime, version,
  scheduled tasks and logs.
- **Single container** — SQLite database, no external services required.

## Data sources (no keys required)

| What | Source |
| --- | --- |
| Canonical game lists | [libretro-database](https://github.com/libretro/libretro-database) (No-Intro / Redump DATs) |
| Known BIOS files | [libretro-database](https://github.com/libretro/libretro-database) (System.dat), plus a few PlayStation versions it leaves out |
| Box art | [libretro-thumbnails](https://github.com/libretro-thumbnails), with [GameTDB](https://www.gametdb.com) serial-based covers filling gaps on modern systems (PS3) |
| System console icons | [retroarch-assets](https://github.com/libretro/retroarch-assets) |

## Running on unRAID

The image is published automatically to GitHub Container Registry:
**`ghcr.io/jtathak/romicle:latest`**

### Easiest install (template)

1. Open the unRAID terminal (the **>_** icon at the top right of the web UI) and run:
   ```sh
   mkdir -p /boot/config/plugins/community.applications/private/ROMicle && wget -O /boot/config/plugins/community.applications/private/ROMicle/ROMicle.xml https://raw.githubusercontent.com/JtathaK/ROMicle/main/unraid-template.xml
   ```
2. **Apps** tab → **Private Apps** → **ROMicle** → **Install**. (Needs the Community
   Applications plugin. Refresh the page if it isn't listed yet.)
3. Set the three paths:
   - **/config** → `/mnt/user/appdata/romicle`
   - **/roms** → your ROM share (one folder per system)
   - **/downloads** → the *same* completed-downloads share your SABnzbd/qBittorrent
     containers write to
4. Apply, then open `http://<unraid-ip>:8484`. The library scans on startup; game
   lists (DATs) download automatically per detected system.
5. Add indexers under **Settings → Indexers**, download clients under
   **Settings → Download Clients**, and set your **default region** under
   **Settings → UI**.
6. If your download clients report different paths than ROMicle sees (common across
   containers), add a **remote path mapping** under **Settings → Media Management**.

Anyone else (hi, friend 👋) can install it the same way. No account or login needed.

### docker-compose

```yaml
services:
  romicle:
    image: ghcr.io/jtathak/romicle:latest
    ports: ["8484:8484"]
    environment: [PUID=99, PGID=100, TZ=Etc/UTC]
    volumes:
      - ./config:/config
      - /mnt/user/roms:/roms
      - /mnt/user/downloads:/downloads
    restart: unless-stopped
```

### Building from source

```bash
docker build -t romicle:latest .
```

Images are built and pushed by GitHub Actions on every push to `main`
(`.github/workflows/docker.yml`).

## Folder layout expected

```
roms/
├── snes/          ← folder name can be snes, SNES, "Super Nintendo", sfc, ...
│   ├── Super Mario World (USA).sfc
│   └── Chrono Trigger (USA).zip
├── nes/
├── gba/
├── psx/
└── bios/          ← BIOS files for any system (optional)
```

Folder names are matched case-insensitively against a list of aliases per system.
Anything unrecognized can be mapped manually via **Settings → Media Management →
System folders**.

### BIOS files

Put BIOS files in `roms/bios` (or choose another folder under **Settings → Media
Management**). They're also recognised next to the games, e.g. in `roms/psx`.
The **BIOS Files** page identifies each one by:

1. **Fingerprint** — an exact match with a known good copy, whatever the file is called.
2. **Version text inside the file** — for PlayStation, PlayStation 2, PlayStation 3,
   Sega CD and some GameCube files, even when that exact copy isn't on the list.
3. **File name** — a last resort. If the contents don't match, the page says so.

ROMicle doesn't search for or download BIOS files. They're copyrighted, so copy them
from your own console.

## Development

```bash
npm install
npm run dev:server   # API on :8484 (uses ./dev/roms as the library)
npm run dev:web      # UI on :5173 (proxies /api to :8484)

node dev/make-sample-roms.mjs   # generate a fake test library
node dev/mock-services.mjs      # mock Newznab/Torznab/SABnzbd/qBittorrent on :9999
```

- **Backend**: Node 24, Fastify, built-in `node:sqlite` (no native deps)
- **Frontend**: React + Vite

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8484` | WebUI/API port |
| `CONFIG_DIR` | `/config` | Database, settings, cached art |
| `ROMS_DIR` | `/roms` | ROM library root |
| `PUID` / `PGID` | `99` / `100` | Runtime user (docker) |

## Legal note

ROMicle manages files you already have and fetches openly published metadata.
Downloading commercial game ROMs you don't own may be illegal in your country —
use the search/download features responsibly.
