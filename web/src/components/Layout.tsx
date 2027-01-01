import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { api, AppStatus, HealthIssue, System } from '../api';
import { useEscape, usePoll } from '../hooks';
import { CollectingProvider } from './Collecting';
import { SystemLogo } from './SystemArt';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  /** also highlighted, with its sub-pages listed, on these paths */
  match?: RegExp;
  children?: { to: string; label: string }[];
}

const NAV: NavItem[] = [
  { to: '/', label: 'Library', icon: '🕹️' },
  { to: '/collections', label: 'Collections', icon: '🎒', match: /^\/collections\// },
  { to: '/bios', label: 'BIOS Files', icon: '💾' },
  { to: '/wanted', label: 'Wanted', icon: '🔖' },
  { to: '/activity', label: 'Activity', icon: '⏬' },
  { to: '/history', label: 'History', icon: '🕘' },
  {
    to: '/settings',
    label: 'Settings',
    icon: '⚙️',
    match: /^\/settings/,
    children: [
      { to: '/settings/media', label: 'Media Management' },
      { to: '/settings/indexers', label: 'Indexers' },
      { to: '/settings/clients', label: 'Download Clients' },
      { to: '/settings/ui', label: 'UI' },
    ],
  },
  {
    to: '/system/status',
    label: 'System',
    icon: '🖥️',
    // /system/<console> is a library page, so list these by name
    match: /^\/system\/(status|tasks|logs)$/,
    children: [
      { to: '/system/status', label: 'Status' },
      { to: '/system/tasks', label: 'Tasks' },
      { to: '/system/logs', label: 'Logs' },
    ],
  },
];

const TITLES: [RegExp, string][] = [
  [/^\/$/, 'Library'],
  [/^\/system\//, 'System'],
  [/^\/collections/, 'Collections'],
  [/^\/bios/, 'BIOS Files'],
  [/^\/wanted/, 'Wanted'],
  [/^\/activity/, 'Activity'],
  [/^\/history/, 'History'],
  [/^\/settings/, 'Settings'],
];

export default function Layout() {
  const location = useLocation();
  const [status, setStatus] = useState<AppStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const s = await api.status();
        if (alive) setStatus(s);
      } catch {
        /* server restarting */
      }
    };
    tick();
    const interval = setInterval(tick, 5000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, []);

  // sidebar shortcuts: refresh when moving between pages and when a scan ends
  const [systems, setSystems] = useState<System[]>([]);
  const scanning = status?.scan.running ?? false;
  useEffect(() => {
    api.systems().then(setSystems).catch(() => {});
  }, [location.pathname, scanning]);

  // number of health problems, shown on the System link
  const [issues, setIssues] = useState<HealthIssue[]>([]);
  usePoll(() => api.health().then(setIssues), 60000);

  // phones: the sidebar is a slide-out menu
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [location]);
  useEscape(() => setMenuOpen(false), menuOpen);

  const systemId = location.pathname.match(/^\/system\/([^/]+)/)?.[1];
  // a long list of systems scrolls, so bring the open one into view
  const systemsNav = useRef<HTMLElement>(null);
  const systemsLoaded = systems.length > 0;
  useEffect(() => {
    systemsNav.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [systemId, systemsLoaded, menuOpen]);
  const title =
    systems.find((s) => s.id === systemId)?.name ??
    TITLES.find(([re]) => re.test(location.pathname))?.[1] ?? 'ROMicle';

  return (
    <div className="app">
      {menuOpen && <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />}
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <Link to="/" className="brand">
          <img className="mark" src="/logo.svg" alt="" />
          <img className="name" src="/wordmark.webp" alt="ROMicle" width={640} height={113} />
        </Link>
        {systems.length > 0 && (
          <nav className="nav-systems" aria-label="My systems" ref={systemsNav}>
            <div className="nav-heading">My systems</div>
            {systems.map((s) => (
              <NavLink key={s.id} to={`/system/${s.id}`} className="nav-system" title={s.name}>
                <span className="name">
                  <SystemLogo id={s.id} name={s.name} />
                </span>
                <span className="count">{s.have}</span>
              </NavLink>
            ))}
          </nav>
        )}
        <nav className="nav-main" aria-label="Menu">
          {NAV.map((item) => {
            const open = item.match?.test(location.pathname) ?? false;
            return (
              <Fragment key={item.to}>
                <NavLink
                  to={item.to}
                  end
                  className={({ isActive }) => (isActive || open ? 'active' : '')}
                >
                  <span className="icon">{item.icon}</span>
                  {item.label}
                  {item.label === 'System' && issues.length > 0 && (
                    <span
                      className={`nav-alert ${issues.some((x) => x.level === 'error') ? 'error' : ''}`}
                      title={`${issues.length} health ${issues.length === 1 ? 'issue' : 'issues'}`}
                    >
                      {issues.length}
                    </span>
                  )}
                </NavLink>
                {open &&
                  item.children?.map((child) => (
                    <NavLink key={child.to} to={child.to} className="nav-child">
                      {child.label}
                    </NavLink>
                  ))}
              </Fragment>
            );
          })}
        </nav>
        <div className="foot">ROMicle v{status?.version ?? '…'}</div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="menu-btn" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            ☰
          </button>
          <h1>{title}</h1>
          <div className="spacer" />
          {status?.scan.running && (
            <span className="scan-badge">
              <span className="spinner" />
              Scanning {status.scan.currentSystem ?? '…'} ({status.scan.filesScanned} files)
            </span>
          )}
          {status && !status.romsDirExists && (
            <span className="error-text">ROM folder not found: {status.romsDir}</span>
          )}
        </header>
        <CollectingProvider>
          <main className="content">
            <Outlet context={{ status }} />
          </main>
        </CollectingProvider>
      </div>
    </div>
  );
}
