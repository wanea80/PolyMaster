import { useEffect, useState } from 'react';
import { fetchRecentTrades } from '../services/api';
import type { Trade } from '../services/api';
import { TradesFeed } from '../components/TradesFeed';

type SideFilter = 'all' | 'BUY' | 'SELL';

export function Trades() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [sideFilter, setSideFilter] = useState<SideFilter>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadTrades();
    const interval = setInterval(loadTrades, 30_000);
    return () => clearInterval(interval);
  }, []);

  async function loadTrades() {
    try {
      const data = await fetchRecentTrades(100);
      setTrades(data);
    } catch (err) {
      console.error('Failed to load trades:', err);
    } finally {
      setLoading(false);
    }
  }

  const filtered = sideFilter === 'all'
    ? trades
    : trades.filter(t => t.side === sideFilter);

  return (
    <div>
      <h1 style={titleStyle}>Whale Trades</h1>

      <div style={filterBar}>
        {(['all', 'BUY', 'SELL'] as const).map(f => (
          <button
            key={f}
            onClick={() => setSideFilter(f)}
            style={{
              ...filterBtn,
              background: sideFilter === f ? '#333' : 'transparent',
              color: sideFilter === f ? '#fff' : '#888',
            }}
          >
            {f === 'all' ? 'All' : f === 'BUY' ? '🟢 Buy' : '🔴 Sell'}
          </button>
        ))}
        <span style={{ marginLeft: 'auto', fontSize: 13, color: '#666' }}>
          {filtered.length} trade{filtered.length !== 1 ? 's' : ''} (auto-refreshes every 30s)
        </span>
      </div>

      {loading ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#666' }}>Loading...</div>
      ) : (
        <TradesFeed trades={filtered} />
      )}
    </div>
  );
}

const titleStyle: React.CSSProperties = {
  fontSize: 24,
  fontWeight: 700,
  marginBottom: 20,
};

const filterBar: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  marginBottom: 20,
  alignItems: 'center',
};

const filterBtn: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: 6,
  border: '1px solid #333',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 500,
};
