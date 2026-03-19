import { useEffect, useState } from 'react';
import { fetchRecentTrades, fetchTopWallets, fetchStats } from '../services/api';
import type { Trade, Wallet } from '../services/api';
import { TradesFeed } from '../components/TradesFeed';
import { WalletCard } from '../components/WalletCard';

interface Stats {
  totalTrades: number;
  totalWallets: number;
  totalVolume: number;
  smartWallets: number;
}

export function Dashboard() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 30_000);
    return () => clearInterval(interval);
  }, []);

  async function loadData() {
    try {
      const [t, w, s] = await Promise.all([
        fetchRecentTrades(10),
        fetchTopWallets(5),
        fetchStats(),
      ]);
      setTrades(t);
      setWallets(w);
      setStats(s);
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    } finally {
      setLoading(false);
    }
  }

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: '#666' }}>Loading...</div>;

  return (
    <div>
      <h1 style={titleStyle}>Dashboard</h1>

      {stats && (
        <div style={statsGridStyle}>
          <StatBox label="Total Trades" value={String(stats.totalTrades)} />
          <StatBox label="Tracked Wallets" value={String(stats.totalWallets)} />
          <StatBox label="Total Volume" value={`$${formatNum(stats.totalVolume)}`} />
          <StatBox label="Smart Wallets" value={String(stats.smartWallets)} />
        </div>
      )}

      <div style={gridStyle}>
        <div>
          <h2 style={sectionTitle}>Recent Whale Trades</h2>
          <TradesFeed trades={trades} />
        </div>
        <div>
          <h2 style={sectionTitle}>Top Wallets</h2>
          {wallets.map(w => (
            <WalletCard key={w.address} wallet={w} />
          ))}
          {wallets.length === 0 && (
            <div style={{ color: '#666', textAlign: 'center', padding: 20 }}>No wallets tracked yet</div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatBox({ label, value }: { label: string; value: string }) {
  return (
    <div style={statBoxStyle}>
      <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700 }}>{value}</div>
    </div>
  );
}

function formatNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toFixed(0);
}

const titleStyle: React.CSSProperties = {
  fontSize: 24,
  fontWeight: 700,
  marginBottom: 20,
};

const statsGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(4, 1fr)',
  gap: 16,
  marginBottom: 32,
};

const statBoxStyle: React.CSSProperties = {
  background: '#15151e',
  border: '1px solid #222',
  borderRadius: 8,
  padding: 16,
};

const gridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 24,
};

const sectionTitle: React.CSSProperties = {
  fontSize: 16,
  fontWeight: 600,
  marginBottom: 12,
  color: '#ccc',
};
