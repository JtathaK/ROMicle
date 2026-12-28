import { useState } from 'react';

export interface LivePoint {
  time: number;
  /** 0–100 */
  value: number;
  lines: { value: string; label: string }[];
}

const HEIGHT = 72;

/** Small live line chart (0–100%) with a crosshair readout; arrow keys work too. */
export default function LiveChart({
  points,
  slots,
  label,
}: {
  points: LivePoint[];
  /** how many points fill the full width */
  slots: number;
  label: string;
}) {
  const [picked, setPicked] = useState<number | null>(null); // counted back from the newest
  const last = points.length - 1;
  // newest point sits at the right edge
  const x = (i: number) => 100 - ((last - i) / (slots - 1)) * 100;
  const y = (value: number) => 100 - value;

  const index = picked === null ? null : Math.max(0, last - picked);
  const active = index === null ? undefined : points[index];

  const pick = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const fromRight = 1 - (e.clientX - box.left) / box.width;
    setPicked(Math.min(last, Math.max(0, Math.round(fromRight * (slots - 1)))));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    setPicked((p) => Math.min(last, Math.max(0, (p ?? 0) + step)));
  };

  const line = points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ');
  const marker = active ?? points[last];
  const markerX = x(index ?? last);

  return (
    <div
      className="live-chart"
      style={{ height: HEIGHT }}
      role="img"
      aria-label={
        marker ? `${label}: ${marker.lines.map((l) => `${l.label} ${l.value}`).join(', ')}` : label
      }
      tabIndex={0}
      onPointerMove={pick}
      onPointerLeave={() => setPicked(null)}
      onFocus={() => setPicked((p) => p ?? 0)}
      onBlur={() => setPicked(null)}
      onKeyDown={onKey}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {[0, 50, 100].map((v) => (
          <line key={v} className="grid" x1="0" x2="100" y1={y(v)} y2={y(v)} />
        ))}
        {points.length > 1 && (
          <>
            <polygon className="wash" points={`${x(0)},100 ${line} 100,100`} />
            <polyline className="line" points={line} />
          </>
        )}
        {active && <line className="crosshair" x1={markerX} x2={markerX} y1="0" y2="100" />}
      </svg>
      {marker && (
        <span className="dot" style={{ left: `${markerX}%`, top: `${y(marker.value)}%` }} />
      )}
      {active && (
        <div className={`chart-tip ${markerX > 50 ? 'flip' : ''}`} style={{ left: `${markerX}%` }}>
          {active.lines.map((l) => (
            <div key={l.label}>
              <strong>{l.value}</strong> {l.label}
            </div>
          ))}
          <div className="muted">{new Date(active.time).toLocaleTimeString()}</div>
        </div>
      )}
    </div>
  );
}
