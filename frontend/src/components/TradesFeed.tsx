import type { Trade } from '../services/api';

interface Props {
  trades: Trade[];
}

export function TradesFeed({ trades }: Props) {
  if (trades.length === 0) {
    return <div style={{ color: '#666', padding: 20, textAlign: 'center' }}>No trades yet</div>;
  }

  return (
    <div>
      {trades.map(trade => (
        <TradeRow key={trade.id} trade={trade} />
      ))}
    </div>
  );
}

function TradeRow({ trade }: { trade: Trade }) {
  const shortMaker = `${trade.maker.slice(0, 6)}...${trade.maker.slice(-4)}`;
  const isBuy = trade.side === 'BUY';
  const sideColor = isBuy ? '#22c55e' : '#ef4444';
  const marketQuestion = trade.markets?.question ?? 'Unknown Market';
  const timeAgo = getTimeAgo(trade.timestamp);

  const resultBadge = trade.result === 'WIN' ? { text: 'WIN', color: '#22c55e' }
    : trade.result === 'LOSS' ? { text: 'LOSS', color: '#ef4444' }
    : { text: 'PENDING', color: '#6b7280' };

  return (
    <div style={rowStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ color: sideColor, fontWeight: 700, fontSize: 13 }}>{trade.side}</span>
            <span style={{ fontWeight: 700, fontSize: 16 }}>${formatNum(trade.usd_amount)}</span>
            <span style={{ ...resultBadgeStyle, color: resultBadge.color, borderColor: resultBadge.color + '44' }}>
              {resultBadge.text}
            </span>
          </div>
          <div style={{ fontSize: 13, color: '#aaa', marginBottom: 4 }}>
            {marketQuestion.length > 80 ? marketQuestion.slice(0, 77) + '...' : marketQuestion}
          </div>
          {trade.outcome && (
            <div style={{ fontSize: 12, color: '#888' }}>
              Outcome: <strong>{trade.outcome}</strong> @ ${trade.price_per_share?.toFixed(3)}/share
            </div>
          )}
        </div>
        <div style={{ textAlign: 'right', minWidth: 120 }}>
          <a
            href={`https://polygonscan.com/address/${trade.maker}`}
            target="_blank"
            rel="noreferrer"
            style={{ fontFamily: 'monospace', fontSize: 12 }}
          >
            {shortMaker}
          </a>
          <div style={{ fontSize: 11, color: '#666', marginTop: 2 }}>{timeAgo}</div>
          {trade.tx_hash && (
            <a
              href={`https://polygonscan.com/tx/${trade.tx_hash}`}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: 11, color: '#555' }}
            >
              tx
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function formatNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toFixed(0);
}

function getTimeAgo(timestamp: string): string {
  const diff = Date.now() - new Date(timestamp).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

const rowStyle: React.CSSProperties = {
  background: '#15151e',
  border: '1px solid #222',
  borderRadius: 8,
  padding: 14,
  marginBottom: 8,
};

const resultBadgeStyle: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  padding: '1px 6px',
  borderRadius: 4,
  border: '1px solid',
};
