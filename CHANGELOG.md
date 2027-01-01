# Changelog

## 0.3.2 (2027-01-01)

### Changed

- Your systems are now at the top of the sidebar, with the menu underneath. A long list of
  systems scrolls on its own, so the menu always stays on screen.

## 0.3.1 (2027-01-01)

### Changed

- New ROMicle name logo at the top of the sidebar.

### Fixed

- **Popular + hidden gems** suggestions keep to three well-known games for every hidden gem
  from the top of the list. Before, short lists had too many hidden gems.

## 0.3.0 (2027-01-01)

### Added

- **Collections:** pick games for a handheld, up to the size of its SD card, with a bar
  showing how full it is. ROMicle can also suggest games: most popular, highest rated, hidden
  gems, or a mix.
- **Getting collections onto a device:** a folder on your network, a USB drive plugged into
  the server, or a ZIP download. Folders have the names EmuDeck and ES-DE use.
- **Game pages:** click a game for a write-up, release date, developer, genre, screenshots
  and your files, with the download search underneath.
- **Ratings:** player scores from the LaunchBox Games Database, and Metacritic or GameRankings
  scores where known.
- **Sorting:** order a system's games by name, rating, popularity, release year or recently
  added. By year, the A–Z bar becomes a list of years.
- **System pictures:** a photo and logo for every system.

### Changed

- Game lists open on Australia + Europe. Change it under Settings → UI.
- A scheduled task that fails is tried again within 6 hours.

### Fixed

- The region list on a system's page can be changed on every tab, including Have.
- A game with brackets in its name no longer adds a made-up region to that list.

### When updating

- Ratings are downloaded after the first start, and then weekly (about 115 MB each time).
- To copy collections to USB, add a `/usb` path to the container. See
  [Optional setup for collections](README.md#optional-setup-for-collections).

## 0.2.0 (2026-12-28)

First public version: library scan, game lists with missing and wanted games, indexer search,
SABnzbd and qBittorrent downloads, BIOS files, and the System and Settings pages.
