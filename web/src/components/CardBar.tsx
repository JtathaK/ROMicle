import { Collection, formatCard } from '../api';

/** How full the card is. */
export default function CardBar({
  collection: c,
}: {
  collection: Pick<Collection, 'bytes' | 'cardBytes' | 'usableBytes'>;
}) {
  if (c.cardBytes === null || c.usableBytes === null) {
    return <div className="card-bar num">{formatCard(c.bytes)}</div>;
  }
  const left = c.usableBytes - c.bytes;
  const share = Math.min(100, (c.bytes / c.usableBytes) * 100);
  return (
    <div className="card-bar">
      <div className={`meter ${left < 0 ? 'danger' : share > 90 ? 'warn' : ''}`}>
        <div style={{ width: `${share}%` }} />
      </div>
      <div className="numbers num" title="2% of the card is kept free, as formatting uses some of it">
        {formatCard(c.bytes)} of {formatCard(c.cardBytes)}
        <span className={left < 0 ? 'error-text' : 'muted'}>
          {left < 0 ? ` · ${formatCard(-left)} too much` : ` · ${formatCard(left)} left`}
        </span>
      </div>
    </div>
  );
}
