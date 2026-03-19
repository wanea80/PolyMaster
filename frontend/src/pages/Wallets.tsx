import { useEffect, useState } from 'react';
import { fetchTopWallets, fetchWalletsByLabel } from '../services/api';
import type { Wallet } from '../services/api';
import { WalletCard } from '../components/WalletCard';

type FilterLabel = 'all' | 'smart' | 'degen' | 'insider' | 'unknown';

export function Wallets() {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [filter, setFilter] = useState<FilterLabel>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadWallets();
  }, [filter]);

  async function loadWallets() {
    setLoading(true);
    try {
      const data = filter === 'all'
        ? await fetchTopWallets(50)
        : await fetchWalletsByLabel(filter);
      setWallets(data);
    } catch (err) {
      console.error('Failed to load wallets:', err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h1 style={titleStyle}>Wallet Explorer</h1>

      <div style={filterBar}>
        {(['all', 'smart', 'insider', 'degen', 'unknown'] as const).map(label => (
          <button
            key={label}
            onClick={() => setFilter(label)}
            style={{
              ...filterBtn,
              background: filter === label ? '#333' : 'transparent',
              color: filter === label ? '#fff' : '#888',
            }}
          >
            {label === 'all' ? 'All' : label === 'smart' ? '🟢 Smart' : label === 'insider' ? '🟡 Insider' : label === 'degen' ? '🔴 Degen' : '⚪ Unknown'}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#666' }}>Loading...</div>
      ) : (
        <div>
          <div style={{ fontSize: 13, color: '#666', marginBottom: 12 }}>
            {wallets.length} wallet{wallets.length !== 1 ? 's' : ''}
          </div>
          {wallets.map(w => (
            <WalletCard key={w.address} wallet={w} />
          ))}
          {wallets.length === 0 && (
            <div style={{ color: '#666', textAlign: 'center', padding: 40 }}>
              No wallets found with this filter
            </div>
          )}
        </div>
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
};

const filterBtn: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: 6,
  border: '1px solid #333',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 500,
};
