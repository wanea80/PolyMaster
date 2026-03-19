import type { Market } from '../services/api';

interface Props {
  market: Market;
}

export function MarketTag({ market }: Props) {
  return (
    <div style={tagStyle}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
        {market.question}
      </div>
      <div style={{ display: 'flex', gap: 12, fontSize: 12, color: '#888' }}>
        {market.outcomes.map((outcome, i) => (
          <span key={outcome}>
            {outcome}: {market.outcome_prices?.[i] != null
              ? `$${market.outcome_prices[i].toFixed(3)}`
              : '—'}
          </span>
        ))}
        {market.resolved && (
          <span style={{ color: '#22c55e', fontWeight: 600 }}>
            Resolved: {market.winning_outcome}
          </span>
        )}
      </div>
    </div>
  );
}

const tagStyle: React.CSSProperties = {
  background: '#15151e',
  border: '1px solid #222',
  borderRadius: 6,
  padding: 10,
};
