-- PolyWhale Database Schema
-- Run this in the Supabase SQL editor to create all tables

-- Tracks the last processed block per contract to avoid re-fetching
CREATE TABLE IF NOT EXISTS scanner_state (
  contract_address TEXT PRIMARY KEY,
  last_block_number BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Caches market metadata from Polymarket APIs
CREATE TABLE IF NOT EXISTS markets (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  condition_id TEXT UNIQUE,
  question TEXT NOT NULL,
  slug TEXT,
  outcomes TEXT[] NOT NULL DEFAULT '{}',
  outcome_prices DOUBLE PRECISION[] DEFAULT '{}',
  token_ids TEXT[] NOT NULL DEFAULT '{}',
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  winning_outcome TEXT,
  volume DOUBLE PRECISION DEFAULT 0,
  end_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_markets_condition_id ON markets(condition_id);
CREATE INDEX IF NOT EXISTS idx_markets_resolved ON markets(resolved);
CREATE INDEX IF NOT EXISTS idx_markets_token_ids ON markets USING GIN(token_ids);

-- Every whale trade (>$5,000 USD)
CREATE TABLE IF NOT EXISTS trades (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  order_hash TEXT NOT NULL,
  tx_hash TEXT,
  block_number BIGINT NOT NULL,
  timestamp TIMESTAMPTZ,
  contract_address TEXT NOT NULL,
  maker TEXT NOT NULL,
  taker TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  token_id TEXT NOT NULL,
  usd_amount DOUBLE PRECISION NOT NULL,
  shares_amount DOUBLE PRECISION NOT NULL,
  price_per_share DOUBLE PRECISION,
  fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  market_id UUID REFERENCES markets(id),
  outcome TEXT,
  result TEXT CHECK (result IN ('WIN', 'LOSS', 'PENDING')),
  price_at_trade DOUBLE PRECISION,
  price_after_5min DOUBLE PRECISION,
  price_after_30min DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trades_order_hash_block ON trades(order_hash, block_number);
CREATE INDEX IF NOT EXISTS idx_trades_maker ON trades(maker);
CREATE INDEX IF NOT EXISTS idx_trades_market_id ON trades(market_id);
CREATE INDEX IF NOT EXISTS idx_trades_timestamp ON trades(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_trades_usd_amount ON trades(usd_amount DESC);
CREATE INDEX IF NOT EXISTS idx_trades_result ON trades(result);

-- Aggregated wallet stats
CREATE TABLE IF NOT EXISTS wallets (
  address TEXT PRIMARY KEY,
  total_volume DOUBLE PRECISION NOT NULL DEFAULT 0,
  trade_count INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  pending_trades INTEGER NOT NULL DEFAULT 0,
  win_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  roi DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_profit DOUBLE PRECISION NOT NULL DEFAULT 0,
  avg_bet_size DOUBLE PRECISION NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT 'unknown' CHECK (label IN ('smart', 'degen', 'insider', 'unknown')),
  score DOUBLE PRECISION NOT NULL DEFAULT 0,
  tracked BOOLEAN NOT NULL DEFAULT FALSE,
  early_mover_count INTEGER NOT NULL DEFAULT 0,
  last_active TIMESTAMPTZ,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallets_label ON wallets(label);
CREATE INDEX IF NOT EXISTS idx_wallets_score ON wallets(score DESC);
CREATE INDEX IF NOT EXISTS idx_wallets_total_volume ON wallets(total_volume DESC);
CREATE INDEX IF NOT EXISTS idx_wallets_tracked ON wallets(tracked) WHERE tracked = TRUE;
CREATE INDEX IF NOT EXISTS idx_wallets_win_rate ON wallets(win_rate DESC);

-- Price snapshots for insider detection
CREATE TABLE IF NOT EXISTS price_snapshots (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trade_id UUID REFERENCES trades(id),
  token_id TEXT NOT NULL,
  price_at_trade DOUBLE PRECISION NOT NULL,
  price_after_5min DOUBLE PRECISION,
  price_after_30min DOUBLE PRECISION,
  price_change_5min DOUBLE PRECISION,
  price_change_30min DOUBLE PRECISION,
  checked_5min BOOLEAN NOT NULL DEFAULT FALSE,
  checked_30min BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_snapshots_trade_id ON price_snapshots(trade_id);
CREATE INDEX IF NOT EXISTS idx_price_snapshots_checked ON price_snapshots(checked_5min, checked_30min);

-- Enable Row Level Security (optional, for frontend access)
ALTER TABLE markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;

-- Public read access policies (for frontend)
CREATE POLICY "Public read markets" ON markets FOR SELECT USING (true);
CREATE POLICY "Public read trades" ON trades FOR SELECT USING (true);
CREATE POLICY "Public read wallets" ON wallets FOR SELECT USING (true);
