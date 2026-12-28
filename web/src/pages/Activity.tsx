import { useEffect, useState } from 'react';
import { api, formatBytes, QueueItem } from '../api';

const STATUS_BADGE: Record<string, string> = {
  queued: 'blue',
  downloading: 'blue',
  completed: 'orange',
  imported: 'green',
  failed: 'red',
};

export default function Activity() {
  const [queue, setQueue] = useState<QueueItem[] | null>(null);

  const load = () => api.queue().then(setQueue).catch(() => setQueue([]));

  useEffect(() => {
    load();
    const interval = setInterval(load, 4000);
    return () => clearInterval(interval);
  }, []);

  const remove = async (id: number) => {
    await api.removeQueueItem(id);
    load();
  };

  if (queue === null) {
    return (
      <div className="empty">
        <span className="spinner" /> Loading…
      </div>
    );
  }

  return (
    <>
      <div className="toolbar">
        <strong>Queue</strong>
        <span className="muted">{queue.length} items</span>
        <div className="spacer" />
        <button className="tbtn" onClick={load}>
          🔄 Refresh
        </button>
      </div>

      {queue.length === 0 ? (
        <div className="empty">
          <div className="big">⏬</div>
          <p>The download queue is empty. Grab a release from a game's search results.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Game</th>
                <th>Protocol</th>
                <th>Size</th>
                <th style={{ width: 180 }}>Progress</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {queue.map((item) => (
                <tr key={item.id}>
                  <td style={{ maxWidth: 340, wordBreak: 'break-all' }}>{item.title}</td>
                  <td className="muted">{item.gameName ?? '—'}</td>
                  <td>
                    <span className={`badge ${item.protocol === 'usenet' ? 'blue' : 'green'}`}>
                      {item.protocol}
                    </span>
                  </td>
                  <td>{formatBytes(item.size)}</td>
                  <td>
                    <div className="progress">
                      <div style={{ width: `${Math.min(100, item.progress)}%` }} />
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${STATUS_BADGE[item.status] ?? ''}`}>{item.status}</span>
                    {item.error && (
                      <div className="error-text" style={{ fontSize: 11, marginTop: 4 }}>
                        {item.error}
                      </div>
                    )}
                  </td>
                  <td>
                    <button className="tbtn" title="Remove from queue view" onClick={() => remove(item.id)}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
