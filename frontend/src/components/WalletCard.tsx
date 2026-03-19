import type { Wallet } from '../services/api';

interface Props {
  wallet: Wallet;
}

const labelConfig: Record<string, { emoji: string; color: string; text: string }> = {
  smart: { emoji: '🟢', color: '#22c55e', text: 'Smart Money' },
  degen: { emoji: '🔴', color: '#ef4444', text: 'Degen' },
  insider: { emoji: '🟡', color: '#eab308', text: 'Insider' },
  unknown: { emoji: '⚪', color: '#6b7280', text: 'Unknown' },
};

export function WalletCard({ wallet }: Props) {
  const cfg = labelConfig[wallet.label] ?? labelConfig.unknown;
  const shortAddr = `${wallet.address.slice(0, 6)}...${wallet.address.slice(-4)}`;

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <a
          href={`https://polygonscan.com/address/${wallet.address}`}
          target="_blank"
          rel="noreferrer"
          style={{ fontFamily: 'monospace', fontSize: 14 }}
        >
          {shortAddr}
        </a>
        <span style={{ ...badgeStyle, background: cfg.color + '22', color: cfg.color, border: `1px solid ${cfg.color}44` }}>
          {cfg.emoji} {cfg.text}
        </span>
      </div>

      <div style={statsGrid}>
        <StatItem label="Volume" value={`$${formatNum(wallet.total_volume)}`} />
        <StatItem label="Trades" value={String(wallet.trade_count)} />
        <StatItem label="Win Rate" value={`${(wallet.win_rate * 100).toFixed(1)}%`} highlight={wallet.win_rate >= 0.6} />
        <StatItem label="ROI" value={`${(wallet.roi * 100).toFixed(1)}%`} highlight={wallet.roi > 0} negative={wallet.roi < 0} />
        <StatItem label="Avg Bet" value={`$${formatNum(wallet.avg_bet_size)}`} />
        <StatItem label="Score" value={wallet.score.toFixed(2)} />
      </div>

      {wallet.tracked && (
        <div style={{ marginTop: 8, fontSize: 11, color: '#eab308' }}>
          Tracked (all trades monitored)
        </div>
      )}
    </div>
  );
}

function StatItem({ label, value, highlight, negative }: { label: string; value: string; highlight?: boolean; negative?: boolean }) {
  let color = '#999';
  if (highlight) color = '#22c55e';
  if (negative) color = '#ef4444';

  return (
    <div>
      <div style={{ fontSize: 11, color: '#666' }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 600, color }}>{value}</div>
    </div>
  );
}

function formatNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toFixed(0);
}

const cardStyle: React.CSSProperties = {
  background: '#15151e',
  border: '1px solid #222',
  borderRadius: 8,
  padding: 16,
  marginBottom: 12,
};

const badgeStyle: React.CSSProperties = {
  fontSize: 12,
  padding: '2px 8px',
  borderRadius: 12,
  fontWeight: 600,
};

const statsGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, 1fr)',
  gap: 12,
  marginTop: 12,
};
