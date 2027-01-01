import { useState } from 'react';
import { api, Collection, CopyJob, Drives, formatCard } from '../api';
import { usePoll, useStored } from '../hooks';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function NetworkFolder({ collection: c, onChange }: { collection: Collection; onChange: () => void }) {
  const [shareName, setShareName] = useStored('romShareName', 'roms');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const share = c.share;

  const set = async (shared: boolean) => {
    setBusy(true);
    setError(null);
    await api.updateCollection(c.id, { shared }).catch((err) => setError(errorText(err)));
    setBusy(false);
    onChange();
  };

  const address =
    share?.inRoms != null
      ? ['', '', location.hostname, shareName || 'roms', ...share.inRoms.split('/'), share.folder].join('\\')
      : null;
  const copy = async () => {
    // only works on https or this computer, so the address can always be selected too
    await navigator.clipboard?.writeText(address!).then(() => setCopied(true), () => {});
  };

  return (
    <section className="panel way">
      <h2>🌐 Network folder</h2>
      {!share ? (
        <>
          <p>
            Makes a folder of just these games inside your ROM share, for devices on your home
            network to open. It uses links, so it takes no extra space.
          </p>
          <button className="tbtn primary" disabled={busy || c.games === 0} onClick={() => set(true)}>
            Share on my network
          </button>
        </>
      ) : (
        <>
          <p className="state">
            {share.updating ? (
              <>
                <span className="spinner" /> Updating{' '}
                {share.total > 0 && `${share.done.toLocaleString()} of ${share.total.toLocaleString()}`}…
              </>
            ) : share.error ? (
              <span className="error-text">⚠ {share.error}</span>
            ) : (
              <span className="success-text">✓ Ready, and kept up to date</span>
            )}
          </p>
          {address ? (
            <>
              <code className="address">{address}</code>
              <div className="inline">
                {navigator.clipboard && (
                  <button className="tbtn" onClick={copy}>
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                )}
                <label>
                  unRAID share with your ROMs
                  <input value={shareName} onChange={(e) => setShareName(e.target.value.trim())} />
                </label>
              </div>
            </>
          ) : (
            <code className="address">{share.path}</code>
          )}
          {share.mode === 'copy' && !share.updating && (
            <p className="hint">
              Links didn't work here, so these are copies and take up {formatCard(c.bytes)}.
            </p>
          )}
          {share.skipped > 0 && (
            <p className="hint">
              {share.skipped} {share.skipped === 1 ? 'file was' : 'files were'} left out, because
              something else with that name is in the folder.
            </p>
          )}
          <div className="inline">
            {share.error && (
              <button className="tbtn" disabled={busy} onClick={() => set(true)}>
                Try again
              </button>
            )}
            <button className="tbtn" disabled={busy} onClick={() => set(false)}>
              Stop sharing
            </button>
          </div>
        </>
      )}
      {error && <p className="error-text">{error}</p>}
      <p className="hint">
        The share's own settings in unRAID decide who can open it. Read-only is best: these are the
        same files as your library, so changing one changes both.
      </p>
    </section>
  );
}

function Progress({ job }: { job: CopyJob }) {
  const left = job.skipped > 0 ? `${job.skipped.toLocaleString()} were already there. ` : '';
  const conflicts =
    job.conflicts > 0
      ? `${job.conflicts.toLocaleString()} left alone, as a different file with that name is there.`
      : '';
  if (job.status === 'copying') {
    return (
      <>
        <div className="progress">
          <div style={{ width: `${job.bytes ? (job.bytesDone / job.bytes) * 100 : 0}%` }} />
        </div>
        <p className="small muted num">
          {formatCard(job.bytesDone)} of {formatCard(job.bytes)} · {job.filesDone.toLocaleString()} of{' '}
          {job.files.toLocaleString()} files
        </p>
        <p className="small muted break">{job.current}</p>
        <button className="tbtn" onClick={() => api.cancelCopy()}>
          Stop
        </button>
      </>
    );
  }
  if (job.status === 'done') {
    return (
      <p className="success-text">
        ✓ Copied {job.filesDone.toLocaleString()} files to {job.drive}. {left}
        {conflicts} Unmount the drive in unRAID before you unplug it.
      </p>
    );
  }
  return (
    <p className={job.status === 'failed' ? 'error-text' : 'muted'}>
      {job.status === 'failed' ? `⚠ ${job.error}` : 'Stopped.'} {job.filesDone.toLocaleString()} files
      were copied. Starting again carries on from there.
    </p>
  );
}

function UsbDrive({ collection: c }: { collection: Collection }) {
  const [state, setState] = useState<Drives | null>(null);
  const [drive, setDrive] = useState('');
  const [folder, setFolder] = useStored('usbFolder', 'Emulation/roms');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const load = () => api.drives().then(setState);
  const job = state?.job ?? null;
  const copying = job?.status === 'copying';
  usePoll(load, copying ? 1000 : 5000, copying);

  const selected = state?.drives.find((d) => d.name === drive) ?? state?.drives[0];
  const start = async () => {
    setError(null);
    setStarting(true);
    await api.copyToDrive(c.id, selected!.name, folder).catch((err) => setError(errorText(err)));
    await load().catch(() => {});
    setStarting(false);
  };

  return (
    <section className="panel way">
      <h2>💾 USB drive or SD card</h2>
      {state === null ? (
        <span className="spinner" />
      ) : !state.available ? (
        <>
          <p>Copies to a drive or card reader plugged into your server. To set it up once:</p>
          <ol>
            <li>
              In unRAID's <strong>Apps</strong> tab, install <strong>Unassigned Devices</strong>.
            </li>
            <li>
              Edit the ROMicle container and add a <strong>Path</strong>: container path{' '}
              <code>/usb</code>, host path <code>/mnt/disks</code>, access mode{' '}
              <strong>Read/Write - Slave</strong>.
            </li>
          </ol>
        </>
      ) : copying ? (
        <>
          <p>
            {job.collection} → {job.drive}
          </p>
          <Progress job={job} />
        </>
      ) : state.drives.length === 0 ? (
        <p>
          No drive found. Plug one into your server and press <strong>Mount</strong> next to it under
          Unassigned Devices on unRAID's Main page. It will show up here.
        </p>
      ) : (
        <>
          <p>Adds these games to a drive plugged into your server. Nothing on it gets deleted.</p>
          <div className="fields">
            <label>
              Drive
              <select value={selected?.name} onChange={(e) => setDrive(e.target.value)}>
                {state.drives.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name} {d.free !== null && `(${formatCard(d.free)} free)`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Folder on it
              <input value={folder} onChange={(e) => setFolder(e.target.value)} />
            </label>
          </div>
          <button className="tbtn primary" disabled={starting || c.games === 0} onClick={start}>
            Copy {formatCard(c.bytes)}
          </button>
          {job?.collectionId === c.id && <Progress job={job} />}
        </>
      )}
      {error && <p className="error-text">{error}</p>}
    </section>
  );
}

/** The ways to get a collection onto something else. */
export default function CollectionExport({
  collection: c,
  onChange,
}: {
  collection: Collection;
  onChange: () => void;
}) {
  return (
    <div className="ways">
      <NetworkFolder collection={c} onChange={onChange} />
      <UsbDrive collection={c} />
      <section className="panel way">
        <h2>🗜️ ZIP download</h2>
        <p>
          One file for the computer you're using now. Unzip it onto a card or USB drive, into{' '}
          <code>Emulation/roms</code> for EmuDeck.
        </p>
        {c.games > 0 ? (
          <a className="tbtn primary" href={`/api/collections/${c.id}/zip`} download>
            Download {formatCard(c.bytes)}
          </a>
        ) : (
          <button className="tbtn primary" disabled>
            Download
          </button>
        )}
        {c.bytes > 30e9 && (
          <p className="hint">
            This is a big download that has to start again if it's interrupted. The other two ways
            suit this size better.
          </p>
        )}
      </section>
    </div>
  );
}
