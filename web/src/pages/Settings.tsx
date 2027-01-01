import { useEffect, useState } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import {
  api,
  DownloadClient,
  GameFilter,
  Indexer,
  Settings as SettingsData,
} from '../api';
import { useStored } from '../hooks';
import { TABS } from './SystemDetail';

const SECTIONS = [
  {
    tab: 'media',
    label: 'Media Management',
    about: 'ROM and BIOS folders, rescans, imports, and which folder belongs to which system',
  },
  { tab: 'indexers', label: 'Indexers', about: 'Newznab and Torznab sites to search' },
  { tab: 'clients', label: 'Download Clients', about: 'SABnzbd and qBittorrent connections' },
  { tab: 'ui', label: 'UI', about: 'Default region, and how game lists look and open' },
];

export default function Settings() {
  const { tab } = useParams();
  if (!SECTIONS.some((section) => section.tab === tab)) {
    return (
      <div className="settings-index">
        {SECTIONS.map((section) => (
          <Link key={section.tab} to={`/settings/${section.tab}`} className="panel">
            <h2>{section.label}</h2>
            <p className="muted">{section.about}</p>
          </Link>
        ))}
      </div>
    );
  }
  return (
    <>
      <div className="tabs">
        {SECTIONS.map((section) => (
          <NavLink key={section.tab} to={`/settings/${section.tab}`}>
            {section.label}
          </NavLink>
        ))}
      </div>
      {tab === 'media' && <MediaTab />}
      {tab === 'indexers' && <IndexersTab />}
      {tab === 'clients' && <ClientsTab />}
      {tab === 'ui' && <UiTab />}
    </>
  );
}

/** Loads the settings; save() sends only the named fields. */
function useSettings(fields: (keyof SettingsData)[]) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .settings()
      .then(setSettings)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  const save = async () => {
    if (!settings) return;
    setError(null);
    try {
      await api.saveSettings(Object.fromEntries(fields.map((f) => [f, settings[f]])));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveBar = (
    <div style={{ marginTop: 20, display: 'flex', gap: 12, alignItems: 'center' }}>
      <button className="tbtn primary" onClick={save}>
        Save
      </button>
      {saved && <span className="success-text">Saved ✓</span>}
      {error && <span className="error-text">⚠ {error}</span>}
    </div>
  );
  const pending = error ? (
    <p className="error-text">⚠ {error}</p>
  ) : (
    <div className="empty">
      <span className="spinner" />
    </div>
  );
  return { settings, setSettings, saveBar, pending };
}

// ------------------------------------------------------------------ media

const SCAN_OPTIONS: [number, string][] = [
  [0, 'Only when ROMicle starts'],
  [1, 'Every hour'],
  [6, 'Every 6 hours'],
  [12, 'Every 12 hours'],
  [24, 'Every day'],
  [168, 'Every week'],
];

function MediaTab() {
  const { settings, setSettings, saveBar, pending } = useSettings([
    'downloadsDir',
    'biosDir',
    'renameImports',
    'scanIntervalHours',
    'folderOverrides',
    'remotePathMappings',
  ]);

  if (!settings) return pending;

  return (
    <div className="panel" style={{ maxWidth: 720 }}>
      <h2>Library</h2>
      <div className="form-row">
        <label>ROM folder</label>
        <div style={{ flex: 1 }}>
          <input value={settings.romsDir} disabled />
          <div className="hint">
            Set by the ROMS_DIR environment variable / the /roms volume mapping in Docker.
          </div>
        </div>
      </div>
      <div className="form-row">
        <label htmlFor="scan-interval">Rescan library</label>
        <div style={{ flex: 1 }}>
          <select
            id="scan-interval"
            value={settings.scanIntervalHours}
            onChange={(e) => setSettings({ ...settings, scanIntervalHours: Number(e.target.value) })}
          >
            {SCAN_OPTIONS.map(([hours, label]) => (
              <option key={hours} value={hours}>
                {label}
              </option>
            ))}
          </select>
          <div className="hint">
            Finds games you add or remove yourself. Each scan reads the ROM folder, which can wake
            sleeping disks. Imported downloads are always picked up straight away.
          </div>
        </div>
      </div>

      <div className="form-row">
        <label htmlFor="bios-dir">BIOS folder</label>
        <div style={{ flex: 1 }}>
          <input
            id="bios-dir"
            value={settings.biosDir}
            placeholder={`${settings.romsDir.replace(/[\\/]+$/, '')}/bios`}
            onChange={(e) => setSettings({ ...settings, biosDir: e.target.value })}
          />
          <div className="hint">
            Leave empty to use the folder called "bios" in your ROM folder. In Docker, anywhere else
            needs its own volume mapping. BIOS files next to the games are found either way.
          </div>
        </div>
      </div>

      <h2 style={{ marginTop: 24 }}>System folders</h2>
      <p className="hint" style={{ marginBottom: 12 }}>
        ROMicle works out each folder's system from its name. Choose one yourself if it's wrong or
        not recognised.
      </p>
      <FolderMappings
        overrides={settings.folderOverrides}
        onChange={(folderOverrides) => setSettings({ ...settings, folderOverrides })}
      />

      <h2 style={{ marginTop: 24 }}>Importing</h2>
      <div className="form-row">
        <label>Completed downloads folder</label>
        <div style={{ flex: 1 }}>
          <input
            value={settings.downloadsDir}
            onChange={(e) => setSettings({ ...settings, downloadsDir: e.target.value })}
          />
          <div className="hint">
            Where ROMicle finds finished downloads to import — mount your SABnzbd/qBittorrent
            completed folder here (e.g. /downloads).
          </div>
        </div>
      </div>
      <div className="form-row">
        <label htmlFor="rename-imports">Rename games</label>
        <div style={{ flex: 1 }}>
          <div className="checkbox-row">
            <input
              id="rename-imports"
              type="checkbox"
              checked={settings.renameImports}
              onChange={(e) => setSettings({ ...settings, renameImports: e.target.checked })}
            />
            <span>Use the game's official name for imported files</span>
          </div>
          <div className="hint">
            Recommended: with this off, a file with an unusual name may show up as unmatched.
          </div>
        </div>
      </div>

      <h2 style={{ marginTop: 24 }}>Remote path mappings</h2>
      <p className="hint" style={{ marginBottom: 12 }}>
        If a download client reports paths that differ from ROMicle's mounts (e.g. it says
        /data/complete but ROMicle sees /downloads), map them here.
      </p>
      {settings.remotePathMappings.map((m, i) => (
        <div className="form-row" key={i}>
          <input
            placeholder="Remote path (as the client sees it)"
            value={m.remote}
            onChange={(e) => {
              const next = [...settings.remotePathMappings];
              next[i] = { ...m, remote: e.target.value };
              setSettings({ ...settings, remotePathMappings: next });
            }}
          />
          <input
            placeholder="Local path (as ROMicle sees it)"
            value={m.local}
            onChange={(e) => {
              const next = [...settings.remotePathMappings];
              next[i] = { ...m, local: e.target.value };
              setSettings({ ...settings, remotePathMappings: next });
            }}
          />
          <button
            className="tbtn"
            onClick={() =>
              setSettings({
                ...settings,
                remotePathMappings: settings.remotePathMappings.filter((_, j) => j !== i),
              })
            }
          >
            ✕
          </button>
        </div>
      ))}
      <button
        className="tbtn"
        onClick={() =>
          setSettings({
            ...settings,
            remotePathMappings: [...settings.remotePathMappings, { remote: '', local: '' }],
          })
        }
      >
        + Add mapping
      </button>

      {saveBar}
    </div>
  );
}

function FolderMappings({
  overrides,
  onChange,
}: {
  overrides: Record<string, string>;
  onChange: (overrides: Record<string, string>) => void;
}) {
  const [folders, setFolders] = useState<{ folder: string; detected: string | null }[] | null>(
    null,
  );
  const [defs, setDefs] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    api.folders().then(setFolders).catch(() => setFolders([]));
    api.systemDefs().then(setDefs).catch(() => {});
  }, []);

  if (!folders) return <span className="spinner" />;
  if (folders.length === 0) return <p className="muted">No folders found in the ROM folder.</p>;

  const nameOf = (id: string | null) => defs.find((d) => d.id === id)?.name ?? id;
  const choose = (folder: string, value: string) => {
    const next = { ...overrides };
    if (value) next[folder] = value;
    else delete next[folder];
    onChange(next);
  };

  return (
    <div className="folder-list">
      {folders.map(({ folder, detected }) => (
        <div className="form-row" key={folder}>
          <span className="mono break">{folder}</span>
          <select
            aria-label={`System for folder ${folder}`}
            value={overrides[folder] ?? ''}
            onChange={(e) => choose(folder, e.target.value)}
          >
            <option value="">
              {detected ? `Automatic: ${nameOf(detected)}` : 'Not recognised — choose a system'}
            </option>
            <option value="ignore">Ignore this folder</option>
            {defs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      ))}
    </div>
  );
}

// --------------------------------------------------------------------- ui

function UiTab() {
  const { settings, setSettings, saveBar, pending } = useSettings(['defaultRegion', 'oneEntryPerGame']);
  const [defaultTab, setDefaultTab] = useStored<GameFilter>('defaultTab', 'have');
  const [view, setView] = useStored<'posters' | 'table'>('gameView', 'posters');
  const [posterSize, setPosterSize] = useStored('posterSize', 150);

  if (!settings) return pending;

  return (
    <>
      <div className="panel" style={{ maxWidth: 720 }}>
        <h2>For everyone</h2>
        <div className="form-row">
          <label>Default region</label>
          <div style={{ flex: 1 }}>
            <select
              value={settings.defaultRegion}
              onChange={(e) => setSettings({ ...settings, defaultRegion: e.target.value })}
            >
              <option value="">All regions</option>
              {['Australia', 'Europe', 'USA', 'Japan', 'World', 'Canada', 'Korea', 'China', 'Brazil', 'Asia'].map(
                (r) => (
                  <option key={r} value={r}>
                    {r === 'Australia' ? 'Australia + Europe' : r}
                  </option>
                ),
              )}
            </select>
            <div className="hint">
              Game lists open on this region. "World" releases are always shown, and a game you
              own never counts as missing, whichever region your copy is from. Australia includes European releases, because nearly every game sold in
              Australia was the European copy and is only labelled Europe.
              You can still switch regions on any system page.
            </div>
          </div>
        </div>
        <div className="form-row">
          <label htmlFor="one-entry">Tidy game lists</label>
          <div style={{ flex: 1 }}>
            <div className="checkbox-row">
              <input
                id="one-entry"
                type="checkbox"
                checked={settings.oneEntryPerGame}
                onChange={(e) => setSettings({ ...settings, oneEntryPerGame: e.target.checked })}
              />
              <span>Show each game once</span>
            </div>
            <div className="hint">
              Shows the version you have, or else the latest one for your region. Also hides demos,
              prototypes, pirates, homebrew and modern re-releases, unless you have or want them.
              Turn off to see every version.
            </div>
          </div>
        </div>
        {saveBar}
      </div>

      <div className="panel" style={{ maxWidth: 720 }}>
        <h2>This browser</h2>
        <p className="hint" style={{ marginBottom: 12 }}>
          These apply straight away, and only in the browser you're using now.
        </p>
        <div className="form-row">
          <label htmlFor="default-tab">Open systems on</label>
          <select
            id="default-tab"
            value={defaultTab}
            onChange={(e) => setDefaultTab(e.target.value as GameFilter)}
          >
            {TABS.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor="game-view">Show games as</label>
          <select
            id="game-view"
            value={view}
            onChange={(e) => setView(e.target.value as 'posters' | 'table')}
          >
            <option value="posters">Covers</option>
            <option value="table">List</option>
          </select>
        </div>
        <div className="form-row">
          <label htmlFor="cover-size">Cover size</label>
          <input
            id="cover-size"
            type="range"
            className="size-slider"
            min={100}
            max={280}
            step={10}
            value={posterSize}
            onChange={(e) => setPosterSize(Number(e.target.value))}
          />
        </div>
      </div>
    </>
  );
}

// --------------------------------------------------------------- indexers

const EMPTY_INDEXER = {
  id: 0,
  name: '',
  type: 'newznab' as 'newznab' | 'torznab',
  url: '',
  api_key: '',
  categories: '',
  enabled: 1,
};

function IndexersTab() {
  const [indexers, setIndexers] = useState<Indexer[]>([]);
  const [editing, setEditing] = useState<typeof EMPTY_INDEXER | null>(null);
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [error, setError] = useState<string | null>(null);

  const load = () => api.indexers().then(setIndexers);
  useEffect(() => {
    load();
  }, []);

  const open = (indexer?: Indexer) => {
    setError(null);
    setTestState('idle');
    setEditing(
      indexer
        ? {
            id: indexer.id,
            name: indexer.name,
            type: indexer.type,
            url: indexer.url,
            api_key: indexer.api_key ?? '',
            categories: indexer.categories ?? '',
            enabled: indexer.enabled,
          }
        : { ...EMPTY_INDEXER },
    );
  };

  const test = async () => {
    if (!editing) return;
    setTestState('testing');
    setError(null);
    try {
      await api.testIndexer({ name: editing.name, type: editing.type, url: editing.url, apiKey: editing.api_key });
      setTestState('ok');
    } catch (err) {
      setTestState('fail');
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const save = async () => {
    if (!editing) return;
    setError(null);
    try {
      await api.saveIndexer({
        id: editing.id || undefined,
        name: editing.name,
        type: editing.type,
        url: editing.url,
        apiKey: editing.api_key || null,
        categories: editing.categories || null,
        enabled: editing.enabled,
      } as Partial<Indexer> & { apiKey?: string | null });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const remove = async () => {
    if (!editing?.id) return;
    await api.deleteIndexer(editing.id);
    setEditing(null);
    load();
  };

  return (
    <>
      <p className="hint" style={{ marginBottom: 12 }}>
        Add any Newznab (usenet) or Torznab (torrent) compatible indexer — including ones
        proxied through Prowlarr, Jackett or NZBHydra.
      </p>
      <div className="card-row">
        {indexers.map((indexer) => (
          <div className="mini-card" key={indexer.id} onClick={() => open(indexer)}>
            <div className="name">
              {indexer.name}{' '}
              {!indexer.enabled && <span className="badge">disabled</span>}
            </div>
            <div className="detail">
              <span className={`badge ${indexer.type === 'newznab' ? 'blue' : 'green'}`}>
                {indexer.type}
              </span>{' '}
              {indexer.url}
            </div>
          </div>
        ))}
        <div className="mini-card add" onClick={() => open()}>
          +
        </div>
      </div>

      {editing && (
        <div className="modal-overlay" onClick={() => setEditing(null)}>
          <div className="modal narrow" onClick={(e) => e.stopPropagation()}>
            <header>
              {editing.id ? 'Edit Indexer' : 'Add Indexer'}
              <button className="close" onClick={() => setEditing(null)}>
                ✕
              </button>
            </header>
            <div className="body">
              <div className="form-row">
                <label>Name</label>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label>Type</label>
                <select
                  value={editing.type}
                  onChange={(e) =>
                    setEditing({ ...editing, type: e.target.value as 'newznab' | 'torznab' })
                  }
                >
                  <option value="newznab">Newznab (usenet → SABnzbd)</option>
                  <option value="torznab">Torznab (torrents → qBittorrent)</option>
                </select>
              </div>
              <div className="form-row">
                <label>URL</label>
                <div style={{ flex: 1 }}>
                  <input
                    placeholder="http://host:port/path"
                    value={editing.url}
                    onChange={(e) => setEditing({ ...editing, url: e.target.value })}
                  />
                  <div className="hint">Base URL — /api is appended automatically.</div>
                </div>
              </div>
              <div className="form-row">
                <label>API key</label>
                <input
                  value={editing.api_key}
                  onChange={(e) => setEditing({ ...editing, api_key: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label>Categories</label>
                <div style={{ flex: 1 }}>
                  <input
                    placeholder="e.g. 1000,4050"
                    value={editing.categories}
                    onChange={(e) => setEditing({ ...editing, categories: e.target.value })}
                  />
                  <div className="hint">Optional comma-separated category ids to limit searches.</div>
                </div>
              </div>
              <div className="form-row">
                <label>Enabled</label>
                <div className="checkbox-row" style={{ flex: 1 }}>
                  <input
                    type="checkbox"
                    checked={!!editing.enabled}
                    onChange={(e) => setEditing({ ...editing, enabled: e.target.checked ? 1 : 0 })}
                  />
                </div>
              </div>
              {error && <p className="error-text">⚠ {error}</p>}
              {testState === 'ok' && <p className="success-text">Connection OK ✓</p>}
            </div>
            <footer>
              {!!editing.id && (
                <button className="tbtn" style={{ color: 'var(--danger)', marginRight: 'auto' }} onClick={remove}>
                  Delete
                </button>
              )}
              <button className="tbtn" onClick={test} disabled={testState === 'testing'}>
                {testState === 'testing' ? 'Testing…' : 'Test'}
              </button>
              <button className="tbtn primary" onClick={save}>
                Save
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- clients

const EMPTY_CLIENT = {
  id: 0,
  name: '',
  type: 'sabnzbd' as 'sabnzbd' | 'qbittorrent',
  host: '',
  api_key: '',
  username: '',
  password: '',
  category: 'romicle',
  enabled: 1,
};

function ClientsTab() {
  const [clients, setClients] = useState<DownloadClient[]>([]);
  const [editing, setEditing] = useState<typeof EMPTY_CLIENT | null>(null);
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [error, setError] = useState<string | null>(null);

  const load = () => api.clients().then(setClients);
  useEffect(() => {
    load();
  }, []);

  const open = (client?: DownloadClient) => {
    setError(null);
    setTestState('idle');
    setEditing(
      client
        ? {
            id: client.id,
            name: client.name,
            type: client.type,
            host: client.host,
            api_key: client.api_key ?? '',
            username: client.username ?? '',
            password: client.password ?? '',
            category: client.category ?? 'romicle',
            enabled: client.enabled,
          }
        : { ...EMPTY_CLIENT },
    );
  };

  const test = async () => {
    if (!editing) return;
    setTestState('testing');
    setError(null);
    try {
      await api.testClient({
        name: editing.name,
        type: editing.type,
        host: editing.host,
        apiKey: editing.api_key,
        username: editing.username,
        password: editing.password,
      });
      setTestState('ok');
    } catch (err) {
      setTestState('fail');
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const save = async () => {
    if (!editing) return;
    setError(null);
    try {
      await api.saveClient({
        id: editing.id || undefined,
        name: editing.name,
        type: editing.type,
        host: editing.host,
        apiKey: editing.api_key || null,
        username: editing.username || null,
        password: editing.password || null,
        category: editing.category || 'romicle',
        enabled: editing.enabled,
      } as Partial<DownloadClient> & { apiKey?: string | null });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const remove = async () => {
    if (!editing?.id) return;
    await api.deleteClient(editing.id);
    setEditing(null);
    load();
  };

  const isSab = editing?.type === 'sabnzbd';

  return (
    <>
      <p className="hint" style={{ marginBottom: 12 }}>
        SABnzbd handles usenet (NZB) grabs; qBittorrent handles torrents. Downloads complete
        into the folder configured under Settings → Media Management, then get imported into your ROM
        library automatically.
      </p>
      <div className="card-row">
        {clients.map((client) => (
          <div className="mini-card" key={client.id} onClick={() => open(client)}>
            <div className="name">
              {client.name} {!client.enabled && <span className="badge">disabled</span>}
            </div>
            <div className="detail">
              <span className={`badge ${client.type === 'sabnzbd' ? 'blue' : 'green'}`}>
                {client.type}
              </span>{' '}
              {client.host}
            </div>
          </div>
        ))}
        <div className="mini-card add" onClick={() => open()}>
          +
        </div>
      </div>

      {editing && (
        <div className="modal-overlay" onClick={() => setEditing(null)}>
          <div className="modal narrow" onClick={(e) => e.stopPropagation()}>
            <header>
              {editing.id ? 'Edit Download Client' : 'Add Download Client'}
              <button className="close" onClick={() => setEditing(null)}>
                ✕
              </button>
            </header>
            <div className="body">
              <div className="form-row">
                <label>Name</label>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label>Type</label>
                <select
                  value={editing.type}
                  onChange={(e) =>
                    setEditing({ ...editing, type: e.target.value as 'sabnzbd' | 'qbittorrent' })
                  }
                >
                  <option value="sabnzbd">SABnzbd</option>
                  <option value="qbittorrent">qBittorrent</option>
                </select>
              </div>
              <div className="form-row">
                <label>Host</label>
                <div style={{ flex: 1 }}>
                  <input
                    placeholder="http://192.168.1.10:8080"
                    value={editing.host}
                    onChange={(e) => setEditing({ ...editing, host: e.target.value })}
                  />
                </div>
              </div>
              {isSab ? (
                <div className="form-row">
                  <label>API key</label>
                  <input
                    value={editing.api_key}
                    onChange={(e) => setEditing({ ...editing, api_key: e.target.value })}
                  />
                </div>
              ) : (
                <>
                  <div className="form-row">
                    <label>Username</label>
                    <input
                      value={editing.username}
                      onChange={(e) => setEditing({ ...editing, username: e.target.value })}
                    />
                  </div>
                  <div className="form-row">
                    <label>Password</label>
                    <input
                      type="password"
                      value={editing.password}
                      onChange={(e) => setEditing({ ...editing, password: e.target.value })}
                    />
                  </div>
                </>
              )}
              <div className="form-row">
                <label>Category</label>
                <div style={{ flex: 1 }}>
                  <input
                    value={editing.category}
                    onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                  />
                  <div className="hint">Downloads are tagged with this category in the client.</div>
                </div>
              </div>
              <div className="form-row">
                <label>Enabled</label>
                <div className="checkbox-row" style={{ flex: 1 }}>
                  <input
                    type="checkbox"
                    checked={!!editing.enabled}
                    onChange={(e) => setEditing({ ...editing, enabled: e.target.checked ? 1 : 0 })}
                  />
                </div>
              </div>
              {error && <p className="error-text">⚠ {error}</p>}
              {testState === 'ok' && <p className="success-text">Connection OK ✓</p>}
            </div>
            <footer>
              {!!editing.id && (
                <button
                  className="tbtn"
                  style={{ color: 'var(--danger)', marginRight: 'auto' }}
                  onClick={remove}
                >
                  Delete
                </button>
              )}
              <button className="tbtn" onClick={test} disabled={testState === 'testing'}>
                {testState === 'testing' ? 'Testing…' : 'Test'}
              </button>
              <button className="tbtn primary" onClick={save}>
                Save
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}
