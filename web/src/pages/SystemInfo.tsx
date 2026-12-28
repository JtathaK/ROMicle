import { useCallback, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  api,
  formatBytes,
  HealthIssue,
  LogEntry,
  LogLevel,
  Resources,
  SystemStatus,
  TaskInfo,
} from '../api';
import LiveChart from '../components/LiveChart';
import { usePoll } from '../hooks';

const PROJECT = 'https://github.com/JtathaK/ROMicle';

function duration(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m`;
  return m ? `${m}m` : `${Math.floor(seconds)}s`;
}

function interval(ms: number): string {
  if (ms === 0) return 'At startup only';
  const units: [number, string][] = [
    [86400000, 'day'],
    [3600000, 'hour'],
    [60000, 'minute'],
    [1000, 'second'],
  ];
  const [size, name] = units.find(([u]) => ms >= u) ?? units[3];
  const n = Math.round(ms / size);
  return n === 1 ? `Every ${name}` : `Every ${n} ${name}s`;
}

/** "3 minutes ago" / "in 2 hours" */
function relative(iso: string | null): string {
  if (!iso) return '—';
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(s);
  const [value, unit]: [number, Intl.RelativeTimeFormatUnit] =
    abs < 60 ? [s, 'second'] : abs < 3600 ? [s / 60, 'minute'] : abs < 86400 ? [s / 3600, 'hour'] : [s / 86400, 'day'];
  return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(Math.round(value), unit);
}

export default function SystemInfo({ tab }: { tab: 'status' | 'tasks' | 'logs' }) {
  return (
    <>
      <div className="tabs">
        <NavLink to="/system/status">Status</NavLink>
        <NavLink to="/system/tasks">Tasks</NavLink>
        <NavLink to="/system/logs">Logs</NavLink>
      </div>
      {tab === 'status' && <StatusTab />}
      {tab === 'tasks' && <TasksTab />}
      {tab === 'logs' && <LogsTab />}
    </>
  );
}

// ----------------------------------------------------------------- status

function StatusTab() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [issues, setIssues] = useState<HealthIssue[] | null>(null);
  const [resources, setResources] = useState<Resources | null>(null);

  usePoll(() => api.systemStatus().then(setStatus), 15000);
  usePoll(() => api.health().then(setIssues), 30000);
  usePoll(() => api.resources().then(setResources), 5000);

  return (
    <>
      <section className="panel">
        <h2>Health</h2>
        {issues === null ? (
          <p className="muted">
            <span className="spinner" /> Checking…
          </p>
        ) : issues.length === 0 ? (
          <p>
            <span className="success-text">✓</span> No issues found
          </p>
        ) : (
          <ul className="health-list">
            {issues.map((issue) => (
              <li key={issue.message}>
                <span className={`badge ${issue.level === 'error' ? 'red' : 'orange'}`}>
                  {issue.level === 'error' ? '✕ Error' : '⚠ Warning'}
                </span>
                <span className="message">{issue.message}</span>
                {issue.link && (
                  <Link className="tbtn" to={issue.link}>
                    Open
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ResourceTiles resources={resources} />

      <section className="panel">
        <h2>Disk space</h2>
        {status && (
          <div className="scroll-x">
            <table className="disk-table">
              <thead>
                <tr>
                  <th>Location</th>
                  <th className="num">Free</th>
                  <th className="num">Total</th>
                  <th style={{ width: '35%' }}>Used</th>
                </tr>
              </thead>
              <tbody>
                {status.disks.map((d) => {
                  const used = d.total ? Math.round((1 - (d.free ?? 0) / d.total) * 100) : 0;
                  return (
                    <tr key={d.label}>
                      <td>
                        {d.label}
                        <div className="mono muted break">{d.path}</div>
                      </td>
                      {d.free === null ? (
                        <td colSpan={3} className="muted">
                          Not available — the folder is missing or didn't respond
                        </td>
                      ) : (
                        <>
                          <td className="num">{formatBytes(d.free)}</td>
                          <td className="num">{formatBytes(d.total)}</td>
                          <td>
                            <div className="disk-used">
                              <div className={`meter ${used >= 95 ? 'danger' : used >= 85 ? 'warn' : ''}`}>
                                <div style={{ width: `${used}%` }} />
                              </div>
                              <span className="num">{used}%</span>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {status && <About status={status} cpu={resources} />}
    </>
  );
}

function ResourceTiles({ resources }: { resources: Resources | null }) {
  const now = resources?.samples[resources.samples.length - 1];
  const slots = 60;
  const total = resources?.totalMemory ?? 1;
  const minutes = resources ? Math.round((slots * resources.intervalMs) / 60000) : 5;

  return (
    <div className="stat-row">
      <section className="panel stat-tile">
        <h2>CPU</h2>
        <div className="stat-value">{now ? `${now.cpu.toFixed(0)}%` : '—'}</div>
        <div className="muted">ROMicle is using {now ? `${now.appCpu.toFixed(1)}%` : '—'}</div>
        <LiveChart
          label="CPU use"
          slots={slots}
          points={(resources?.samples ?? []).map((s) => ({
            time: s.time,
            value: s.cpu,
            lines: [
              { value: `${s.cpu.toFixed(1)}%`, label: 'whole server' },
              { value: `${s.appCpu.toFixed(1)}%`, label: 'ROMicle' },
            ],
          }))}
        />
        <div className="chart-note">Whole server, last {minutes} minutes</div>
      </section>

      <section className="panel stat-tile">
        <h2>Memory</h2>
        <div className="stat-value">
          {now ? formatBytes(now.memory) : '—'}
          <small> of {resources ? formatBytes(total) : '—'}</small>
        </div>
        <div className="muted">ROMicle is using {now ? formatBytes(now.appMemory) : '—'}</div>
        <LiveChart
          label="Memory use"
          slots={slots}
          points={(resources?.samples ?? []).map((s) => ({
            time: s.time,
            value: (s.memory / total) * 100,
            lines: [
              { value: formatBytes(s.memory), label: 'whole server' },
              { value: formatBytes(s.appMemory), label: 'ROMicle' },
            ],
          }))}
        />
        <div className="chart-note">Whole server, last {minutes} minutes</div>
      </section>
    </div>
  );
}

function About({ status, cpu }: { status: SystemStatus; cpu: Resources | null }) {
  const a = status.about;
  const rows: [string, React.ReactNode][] = [
    [
      'Version',
      <>
        {a.version}
        {a.commit && (
          <>
            {' '}
            (
            <a className="link" href={`${PROJECT}/commit/${a.commit}`} target="_blank" rel="noreferrer">
              {a.commit.slice(0, 7)}
            </a>
            )
          </>
        )}
      </>,
    ],
    ['Uptime', `${duration(a.uptime)} (since ${new Date(a.startedAt).toLocaleString()})`],
    ['Server uptime', duration(a.hostUptime)],
    [
      'Library',
      `${a.library.games.toLocaleString()} games in ${a.library.systems} systems, ` +
        `${formatBytes(a.library.size)} in ${a.library.files.toLocaleString()} files` +
        (a.library.unmatched ? ` (${a.library.unmatched.toLocaleString()} unmatched)` : ''),
    ],
    ['Database', `${formatBytes(a.databaseSize)} (SQLite ${a.sqlite})`],
    ['Running in', a.docker ? 'Docker' : 'Node.js, outside Docker'],
    ['Node.js', a.node],
    ['Operating system', a.os],
    ['Processor', cpu ? `${cpu.cpuModel ?? 'Unknown'}, ${cpu.cores} threads` : '—'],
    ['Host name', a.hostname],
    ['Time zone', a.timezone],
    ['Port', a.port],
    ['Config folder', <span className="mono break">{a.configDir}</span>],
  ];
  return (
    <>
      <section className="panel">
        <h2>About</h2>
        <dl className="about">
          {rows.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="panel">
        <h2>More info</h2>
        <dl className="about">
          <div>
            <dt>Source code</dt>
            <dd>
              <a className="link" href={PROJECT} target="_blank" rel="noreferrer">
                {PROJECT.replace('https://', '')}
              </a>
            </dd>
          </div>
          <div>
            <dt>Report a problem</dt>
            <dd>
              <a className="link" href={`${PROJECT}/issues`} target="_blank" rel="noreferrer">
                {PROJECT.replace('https://', '')}/issues
              </a>
            </dd>
          </div>
        </dl>
      </section>
    </>
  );
}

// ------------------------------------------------------------------ tasks

function TasksTab() {
  const [tasks, setTasks] = useState<TaskInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.tasks().then(setTasks), []);
  usePoll(load, 2000);

  const run = async (id: string) => {
    setError(null);
    try {
      await api.runTask(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!tasks) return <div className="empty"><span className="spinner" /></div>;

  return (
    <>
      {error && <p className="error-text">⚠ {error}</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Runs</th>
              <th>Last run</th>
              <th>Took</th>
              <th>Next run</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id}>
                <td>
                  {t.name}
                  <div className="muted small">{t.description}</div>
                  {t.error && <div className="error-text">⚠ {t.error}</div>}
                </td>
                <td className="nowrap">{t.trigger ?? interval(t.intervalMs)}</td>
                <td className="nowrap" title={t.lastRun ? new Date(t.lastRun).toLocaleString() : ''}>
                  {relative(t.lastRun)}
                </td>
                <td className="nowrap">
                  {t.durationMs === null
                    ? '—'
                    : t.durationMs < 1000
                      ? 'under 1s'
                      : duration(t.durationMs / 1000)}
                </td>
                <td className="nowrap" title={t.nextRun ? new Date(t.nextRun).toLocaleString() : ''}>
                  {t.running ? 'Running now' : relative(t.nextRun)}
                </td>
                <td className="nowrap">
                  <button className="tbtn" disabled={t.running} onClick={() => run(t.id)}>
                    {t.running ? <span className="spinner" /> : '▶'} Run now
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint" style={{ marginTop: 12 }}>
        Change how often the library is rescanned under{' '}
        <Link className="link" to="/settings/media">
          Settings → Media Management
        </Link>
        .
      </p>
    </>
  );
}

// ------------------------------------------------------------------- logs

const LEVEL_BADGE: Record<LogLevel, string> = { info: 'blue', warn: 'orange', error: 'red' };
const LEVEL_NAME: Record<LogLevel, string> = { info: 'Info', warn: 'Warning', error: 'Error' };

function LogsTab() {
  const [level, setLevel] = useState<LogLevel>('info');
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  usePoll(() => api.logs(level).then(setEntries), 5000, level);

  return (
    <>
      <div className="toolbar">
        <select
          className="compact"
          aria-label="Log level"
          value={level}
          onChange={(e) => setLevel(e.target.value as LogLevel)}
        >
          <option value="info">Everything</option>
          <option value="warn">Warnings and errors</option>
          <option value="error">Errors only</option>
        </select>
        <div className="spacer" />
        <span className="muted">Latest 1,000 messages since ROMicle started</span>
      </div>
      {entries === null ? (
        <div className="empty"><span className="spinner" /></div>
      ) : entries.length === 0 ? (
        <div className="empty">{level === 'info' ? 'Nothing logged yet.' : 'No problems logged.'}</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Level</th>
                <th>Source</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="muted nowrap">{new Date(e.time).toLocaleString()}</td>
                  <td>
                    <span className={`badge ${LEVEL_BADGE[e.level]}`}>{LEVEL_NAME[e.level]}</span>
                  </td>
                  <td className="nowrap">{e.source}</td>
                  <td className="break">{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
