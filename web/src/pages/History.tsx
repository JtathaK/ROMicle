import { useEffect, useState } from 'react';
import { api, HistoryItem } from '../api';

const EVENT_BADGE: Record<string, { label: string; cls: string }> = {
  grabbed: { label: 'Grabbed', cls: 'blue' },
  imported: { label: 'Imported', cls: 'green' },
  downloadFailed: { label: 'Failed', cls: 'red' },
};

export default function History() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);

  useEffect(() => {
    api.history().then(setItems).catch(() => setItems([]));
  }, []);

  if (items === null) {
    return (
      <div className="empty">
        <span className="spinner" /> Loading…
      </div>
    );
  }

  return (
    <>
      <div className="toolbar">
        <strong>History</strong>
        <span className="muted">{items.length} events</span>
      </div>

      {items.length === 0 ? (
        <div className="empty">
          <div className="big">🕘</div>
          <p>No history yet — grabs and imports will show up here.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Game</th>
                <th>System</th>
                <th>Details</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const badge = EVENT_BADGE[item.event] ?? { label: item.event, cls: '' };
                let detail = '';
                try {
                  const data = item.data ? JSON.parse(item.data) : null;
                  detail = data?.title ?? data?.error ?? '';
                } catch {
                  /* ignore */
                }
                return (
                  <tr key={item.id}>
                    <td>
                      <span className={`badge ${badge.cls}`}>{badge.label}</span>
                    </td>
                    <td>{item.game_name ?? '—'}</td>
                    <td className="muted">{item.system_id ?? '—'}</td>
                    <td className="muted" style={{ maxWidth: 380, wordBreak: 'break-all' }}>
                      {detail}
                    </td>
                    <td className="muted">{new Date(item.created_at).toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
