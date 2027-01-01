<p align="center"><img src="docs/logo.svg" width="260" alt="ROMicle"></p>

# ROMicle

An **arr-style ROM library manager** — Sonarr/Radarr, but for your ROM collection.

ROMicle scans a folder-per-system ROM library, shows every system and game with box
art, tracks which games you're **missing** against complete No-Intro/Redump game
lists, and — just like the other arr apps — lets you mark games as **Wanted**, search
your Newznab/Torznab indexers, and send grabs to **SABnzbd** (usenet) or
**qBittorrent** (torrents). Finished downloads are imported into the right system
folder automatically, renamed to their canonical No-Intro name.

You can also pick **collections** of games that fit an SD card, and get them onto a Steam
Deck or other handheld over your network, by USB or as a ZIP.

**[Screenshots](#screenshots)** · **[Features](#features)** · **[Install on unRAID](#running-on-unraid)** ·
**[Updating](#updating)** · **[Collections](#collections)** · **[Steam Deck](#on-a-steam-deck-with-emudeck)** ·
**[Changelog](CHANGELOG.md)**

## Screenshots

*Taken with a demo library.*

**Library:** every system, and how much of it you have

![Library page showing nine systems, each with a photo, logo and progress bar](docs/screenshots/library.webp)

**System page:** covers, years and ratings, sorted by popularity here

![Super Nintendo page showing game covers with have and missing filters, a region list and a sort list](docs/screenshots/super-nintendo.webp)

**Game page:** ratings, a write-up, details and screenshots

![Super Metroid page with critic and player ratings, a write-up, release details and screenshots](docs/screenshots/game-page.webp)

**Collections:** a set of games sized for an SD card, ready to share, copy or download

![Collection of 238 games using 96 GB of a 128 GB card, with network folder, USB drive and ZIP download options](docs/screenshots/collection.webp)

<details>
<summary><b>More screenshots:</b> suggested games, adding games, and on a phone</summary>

**Suggested games:** popular games and hidden gems that fit the space you have

![Suggest games window with four kinds of suggestion, a system filter and a list of games to tick](docs/screenshots/suggest.webp)

**Adding games:** the bar at the bottom shows how full the card is

![PlayStation page with ticks on the games in the collection and a bar showing 96 GB of 128 GB used](docs/screenshots/adding.webp)

**On a phone**

<img src="docs/screenshots/phone-system.webp" width="300" alt="Super Nintendo page on a phone"> <img src="docs/screenshots/phone-collection.webp" width="300" alt="Collection page on a phone">

</details>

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
- **System pictures** — a photo and logo for every system, downloaded once and cached
  in `/config`.
- **Regions** — lists open on Australia + Europe; pick any other region (or all) on a
  system page, or change the default under Settings → UI.
- **Have / Missing / All toggle** — every system view can flip between the games you
  have, the full canonical game list, and what's missing.
- **Tidy lists** — each game appears once, using the version you have or the best one for
  your region. Demos, prototypes, pirates, homebrew and modern re-releases are hidden.
  One setting brings every version back.
- **Game pages** — click a game for a short write-up, release date, developer, genre,
  screenshots and the files you have, with the download search underneath.
- **Ratings and sorting** — sort any system by name, rating, popularity, release year or
  recently added. Game pages also show Metacritic or GameRankings scores where known.
- **Collections** — pick games for a handheld, up to the size of its SD card, or have
  ROMicle suggest some. Share them on your network, copy them to USB or download a ZIP.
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

See the [changelog](CHANGELOG.md) for what's new in each version.

## Data sources (no keys required)

| What | Source |
| --- | --- |
| Canonical game lists | [libretro-database](https://github.com/libretro/libretro-database) (No-Intro / Redump DATs) |
| Known BIOS files | [libretro-database](https://github.com/libretro/libretro-database) (System.dat), plus a few PlayStation versions it leaves out |
| Box art | [libretro-thumbnails](https://github.com/libretro-thumbnails), with [GameTDB](https://www.gametdb.com) serial-based covers filling gaps on modern systems (PS3) |
| Release dates, developers, genres | [libretro-database](https://github.com/libretro/libretro-database), then [Wikidata](https://www.wikidata.org) |
| Player ratings, other names, missing facts | [LaunchBox Games Database](https://gamesdb.launchbox-app.com), refreshed weekly |
| Critic scores | Metacritic and GameRankings scores, as listed on [Wikipedia](https://en.wikipedia.org) |
| Game write-ups | [Wikipedia](https://en.wikipedia.org) (CC BY-SA), looked up the first time a game is opened, then libretro-database |
| Screenshots | [libretro-thumbnails](https://github.com/libretro-thumbnails) |
| System photos | [Carbon theme](https://github.com/fabricecaruso/es-theme-carbon) for EmulationStation, CC BY-NC-SA |
| System logos | [Art Book Next theme](https://github.com/anthonycaccese/art-book-next-es-de) by Anthony Caccese, [CC BY-NC-SA 2.0](https://creativecommons.org/licenses/by-nc-sa/2.0/) |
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

### Updating

1. **Docker** tab → **Check for Updates**.
2. Click **apply update** next to ROMicle.
3. The bottom left corner of ROMicle shows the new version. The
   [changelog](CHANGELOG.md) says what's different.

Your settings, collections and ROMs are kept. If unRAID says **not available** instead of
checking, make sure the container's **Repository** is exactly `ghcr.io/jtathak/romicle:latest`.

### Optional setup for collections

- **Network folder:** in unRAID under **Settings → Global Share Settings**, *Tunable (support
  Hard Links)* should be **Yes** (the default). Without it, ROMicle makes copies, which take up
  space.
- **USB drives:** edit the container and add a **Path**: container path `/usb`, host path
  `/mnt/disks`, access mode **Read/Write - Slave**. This needs the *Unassigned Devices* plugin.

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

## Collections

A collection is a set of games from your library, made to fit an SD card. Folders inside it
have the names that EmuDeck and ES-DE use (`snes`, `gc`, `n3ds`, …). Games on several discs
always go in together. BIOS files and saves aren't included.

**Choosing games**

- **Add games** opens your library with a + on every game you have, and a bar showing how
  full the card is. Games that don't fit are refused.
- **Suggest games** fills the space for you: most popular, highest rated, hidden gems, or a
  mix of popular games and hidden gems, from all systems or the ones you pick. Popularity and
  ratings come from LaunchBox players. Nothing is added until you've seen the list.

**Getting them onto a device**

| Way | Good for |
| --- | --- |
| Network folder | Playing over Wi-Fi without copying. Takes no extra space and follows changes. |
| USB drive | Filling a card or stick plugged into the server |
| ZIP | Smaller collections, on the computer you're using |

The network folder is `_collections/<name>` inside your ROM share, for example
`\\TOWER\roms\_collections\Deck`. ROMicle doesn't open anything to the internet: the share's own
SMB settings in unRAID decide who on your network can see it. Read-only access is best, as
these are links to the same files as your library.

### On a Steam Deck with EmuDeck

> These steps haven't been tried on a real Steam Deck yet. If something doesn't work, please
> [open an issue](https://github.com/JtathaK/ROMicle/issues). Copying by USB or ZIP is the
> simpler choice.

Name the collection without spaces (here `Deck`), share it, then in Desktop Mode create
`/etc/systemd/system/home-deck-romicle.mount`:

```ini
[Unit]
After=network-online.target
Wants=network-online.target

[Mount]
What=//TOWER/roms/_collections/Deck
Where=/home/deck/romicle
Type=cifs
Options=ro,guest,uid=1000,gid=1000,nofail

[Install]
WantedBy=multi-user.target
```

If TOWER isn't found, use the server's IP address. If the share needs a login, replace `guest`
with `credentials=/home/deck/.smb`, a file with `username=` and `password=` lines. Then mount
it and link each system into EmuDeck's folders (change the path if yours is on an SD card):

```sh
sudo systemctl enable --now home-deck-romicle.mount
for d in /home/deck/romicle/*/; do
  ln -sfn "$d" "/home/deck/Emulation/roms/$(basename "$d")/romicle"
done
```

The games show up in ES-DE after a restart. Run the loop again after adding a new system.

On a Windows handheld, map the network folder as a drive. Most Android emulators can't
open network folders, so use USB or ZIP there.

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
| `COLLECTIONS_DIR` | `/roms/_collections` | Where shared collections go. Anywhere outside `/roms`, they're copies |
| `USB_DIR` | `/usb` | Folder that holds the server's USB drives |
| `PUID` / `PGID` | `99` / `100` | Runtime user (docker) |

## Legal note

ROMicle manages files you already have and fetches openly published metadata.
Downloading commercial game ROMs you don't own may be illegal in your country —
use the search/download features responsibly.
