import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, BiosFile, BiosOverview, BiosSystem, formatBytes } from '../api';
import { usePoll, useStored } from '../hooks';

const STATUS: Record<BiosFile['status'], { label: string; tone: string; title: string }> = {
  verified: {
    label: '✓ Good copy',
    tone: 'green',
    title: 'Its contents are identical to a known good copy',
  },
  unlisted: {
    label: 'Version read',
    tone: 'blue',
    title: 'The version is written inside the file, but this exact copy is not on the list',
  },
  unchecked: { label: "Can't check", tone: '', title: 'Identified by its name only' },
  mismatch: {
    label: "⚠ Doesn't match",
    tone: 'orange',
    title: 'It has the name of a BIOS, but not the contents',
  },
  unknown: { label: 'Not recognised', tone: '', title: 'Not a BIOS that ROMicle knows' },
};

/** One-look answer to "do I have what this system needs?" */
export function biosState(system: BiosSystem): { label: string; tone: string } {
  const wanted = system.slots.filter((s) => !s.optional);
  const have = wanted.filter((s) => s.filled);
  if (have.length === wanted.length) return { label: 'ready', tone: 'green' };
  if (have.length > 0 && system.perRegion) {
    return { label: `ready for ${have.map((s) => s.label).join(', ')}`, tone: 'green' };
  }
  if (system.need === 'optional') {
    return have.length > 0 ? { label: 'some files', tone: 'blue' } : { label: 'optional', tone: 'none' };
  }
  return have.length > 0
    ? { label: 'incomplete', tone: 'orange' }
    : { label: 'missing', tone: 'orange' };
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

export default function Bios() {
  const [data, setData] = useState<BiosOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useStored('bios.showAll', false);
  const load = () =>
    api.bios().then(
      (d) => {
        setData(d);
        setError(null);
      },
      (err) => setError(err instanceof Error ? err.message : String(err)),
    );
  usePoll(load, data?.checking ? 1000 : 10000, data?.checking);

  // links from a console's page point at its section
  const { hash } = useLocation();
  const target = decodeURIComponent(hash.slice(1));
  const jumped = useRef('');
  useEffect(() => {
    if (!data || !target || jumped.current === target) return;
    jumped.current = target;
    document.getElementById(`bios-${target}`)?.scrollIntoView();
  }, [data, target]);

  const check = async () => {
    try {
      await api.runTask('bios');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!data) {
    return error ? (
      <p className="error-text">⚠ {error}</p>
    ) : (
      <div className="empty">
        <span className="spinner" />
      </div>
    );
  }

  const mine = data.systems.filter((s) => s.inLibrary || s.files.length > 0 || s.id === target);
  const shown = showAll ? data.systems : mine;
  const noBios = data.noBiosNeeded.filter((s) => showAll || s.inLibrary);

  return (
    <>
      <section className="panel bios-intro">
        <div>
          <p>
            Some emulators need a copy of the console's own start-up software, called a BIOS. Put
            yours in this folder, and ROMicle works out what each file is from its contents.
          </p>
          <p className="mono break" style={{ marginTop: 8 }}>
            {data.folder}
            {!data.folderExists && <span className="muted"> (doesn't exist yet)</span>}
          </p>
          <p className="hint" style={{ marginTop: 8 }}>
            ROMicle only checks files you already have. They're copyrighted, so copy them from your
            own console.{' '}
            <Link className="link" to="/settings/media">
              Change folder
            </Link>
          </p>
        </div>
        <div className="bios-actions">
          <select
            className="compact"
            aria-label="Systems to show"
            value={showAll ? 'all' : 'mine'}
            onChange={(e) => setShowAll(e.target.value === 'all')}
          >
            <option value="mine">My systems</option>
            <option value="all">All systems</option>
          </select>
          <button className="tbtn" onClick={check} disabled={data.checking}>
            {data.checking ? <span className="spinner" /> : '🔄'} Check again
          </button>
        </div>
      </section>

      {error && <p className="error-text">⚠ {error}</p>}
      {data.listError && (
        <p className="error-text" style={{ marginBottom: 12 }}>
          ⚠ The list of known BIOS files couldn't be downloaded, so files can't be checked yet:{' '}
          {data.listError}
        </p>
      )}

      {shown.length === 0 && (
        <div className="empty">None of the systems in your library use a BIOS.</div>
      )}
      {shown.map((system) => (
        <SystemSection key={system.id} system={system} />
      ))}

      {data.other.length > 0 && (
        <section className="panel">
          <h2>Other systems</h2>
          <p className="muted">Known files for systems that ROMicle doesn't manage.</p>
          <FileTable files={data.other} showSystem />
        </section>
      )}
      {data.unknown.length > 0 && (
        <details className="panel">
          <summary>
            {data.unknown.length} other {data.unknown.length === 1 ? 'file' : 'files'} in the BIOS
            folder not recognised
          </summary>
          <ul style={{ listStyle: 'none', marginTop: 10 }}>
            {data.unknown.slice(0, 200).map((f) => (
              <li key={f.id} className="mono break" style={{ padding: '3px 0' }}>
                {f.path} <span className="muted">({formatBytes(f.size)})</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {noBios.length > 0 && (
        <p className="hint">Don't normally need a BIOS: {noBios.map((s) => s.name).join(', ')}.</p>
      )}
    </>
  );
}

function SystemSection({ system }: { system: BiosSystem }) {
  const state = biosState(system);
  return (
    <section className="panel bios-system" id={`bios-${system.id}`}>
      <h2>
        {system.name}
        <span className={`badge ${state.tone}`}>{capital(state.label)}</span>
      </h2>
      <p className="muted">{system.about}</p>
      <ul className="bios-slots">
        {system.slots.map((slot) => (
          <li key={slot.label} className={slot.filled ? '' : 'empty-slot'}>
            {slot.filled ? (
              <span className="success-text" aria-label="Found">
                ✓
              </span>
            ) : (
              <span aria-label="Not found">○</span>
            )}
            <span>
              {slot.label}
              {slot.optional && <span className="muted"> (optional)</span>}
              {!slot.filled && (
                <div className="mono" title="Usual file name">
                  {slot.file}
                </div>
              )}
            </span>
          </li>
        ))}
      </ul>
      {system.files.length > 0 && <FileTable files={system.files} />}
    </section>
  );
}

function FileTable({ files, showSystem = false }: { files: BiosFile[]; showSystem?: boolean }) {
  return (
    <div className="table-wrap bios-files">
      <table>
        <thead>
          <tr>
            <th>File</th>
            <th>Check</th>
            {showSystem && <th>System</th>}
            <th>Version</th>
            <th>Region</th>
            <th title="Build date written inside the file">Dated</th>
          </tr>
        </thead>
        <tbody>
          {files.map((f) => {
            const status = STATUS[f.status];
            return (
              <tr key={f.id}>
                <td>
                  <span title={f.path} className="break">
                    {f.filename}
                  </span>
                  {f.besideGames && (
                    <div className="note">
                      Next to your games: <span className="mono break">{f.path}</span>
                    </div>
                  )}
                  {f.models.length > 0 && <div className="note">From {f.models.join(', ')}</div>}
                  {f.usualNames.length > 0 && (
                    <div className="note">
                      Emulators may look for it as{' '}
                      <span className="mono">{f.usualNames.join(' or ')}</span>
                    </div>
                  )}
                  {f.note && <div className="note">{f.note}.</div>}
                </td>
                <td className="nowrap">
                  <span className={`badge ${status.tone}`} title={status.title}>
                    {status.label}
                  </span>
                </td>
                {showSystem && <td>{f.heading}</td>}
                <td className="nowrap">{f.version ?? '—'}</td>
                <td className="nowrap">{f.region ?? '—'}</td>
                <td className="nowrap">
                  {f.released
                    ? new Date(`${f.released}T00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' })
                    : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
