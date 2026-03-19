import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env';

let supabase: SupabaseClient;

export function getSupabase(): SupabaseClient {
  if (!supabase) {
    supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  }
  return supabase;
}

// --- Scanner State ---

export async function getLastBlock(contractAddress: string): Promise<number> {
  const db = getSupabase();
  const { data } = await db
    .from('scanner_state')
    .select('last_block_number')
    .eq('contract_address', contractAddress.toLowerCase())
    .single();
  return data?.last_block_number ?? 0;
}

export async function setLastBlock(contractAddress: string, blockNumber: number): Promise<void> {
  const db = getSupabase();
  await db
    .from('scanner_state')
    .upsert({
      contract_address: contractAddress.toLowerCase(),
      last_block_number: blockNumber,
      updated_at: new Date().toISOString(),
    });
}

// --- Markets ---

export interface MarketRow {
  id?: string;
  condition_id: string | null;
  question: string;
  slug?: string;
  outcomes: string[];
  outcome_prices?: number[];
  token_ids: string[];
  resolved: boolean;
  winning_outcome?: string | null;
  volume?: number;
  end_date?: string | null;
}

export async function upsertMarket(market: MarketRow): Promise<string> {
  const db = getSupabase();
  const { data, error } = await db
    .from('markets')
    .upsert(
      { ...market, updated_at: new Date().toISOString() },
      { onConflict: 'condition_id' }
    )
    .select('id')
    .single();
  if (error) throw error;
  return data!.id;
}

export async function getMarketByTokenId(tokenId: string): Promise<(MarketRow & { id: string }) | null> {
  const db = getSupabase();
  const { data } = await db
    .from('markets')
    .select('*')
    .contains('token_ids', [tokenId])
    .single();
  return data;
}

export async function getUnresolvedMarkets(): Promise<(MarketRow & { id: string })[]> {
  const db = getSupabase();
  const { data } = await db
    .from('markets')
    .select('*')
    .eq('resolved', false);
  return data ?? [];
}

export async function resetCorruptedMarkets(): Promise<number> {
  const db = getSupabase();
  // Reset ALL markets to unresolved so they get re-checked with the fixed winner extraction
  // This is safe because the resolution job will re-resolve them properly
  const { data } = await db
    .from('markets')
    .select('id')
    .eq('resolved', true);

  if (!data || data.length === 0) return 0;

  const ids = data.map(m => m.id);
  // Process in batches to avoid query size limits
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    await db
      .from('markets')
      .update({ resolved: false, winning_outcome: null, updated_at: new Date().toISOString() })
      .in('id', batch);
  }

  return ids.length;
}

export async function getMarketsWithPendingTrades(): Promise<(MarketRow & { id: string })[]> {
  const db = getSupabase();
  // Get markets that have PENDING trades — these are the ones we need to resolve
  const { data: tradeData } = await db
    .from('trades')
    .select('market_id')
    .eq('result', 'PENDING')
    .not('market_id', 'is', null);

  if (!tradeData || tradeData.length === 0) return [];

  const marketIds = [...new Set(tradeData.map(t => t.market_id))];
  const { data } = await db
    .from('markets')
    .select('*')
    .in('id', marketIds)
    .eq('resolved', false);

  return data ?? [];
}

export async function getTradesWithoutMarket(limit = 200): Promise<any[]> {
  const db = getSupabase();
  const { data } = await db
    .from('trades')
    .select('*')
    .is('market_id', null)
    .order('usd_amount', { ascending: false })
    .limit(limit);
  return data ?? [];
}

// --- Trades ---

export interface TradeRow {
  order_hash: string;
  tx_hash?: string;
  block_number: number;
  timestamp?: string;
  contract_address: string;
  maker: string;
  taker: string;
  side: 'BUY' | 'SELL';
  token_id: string;
  usd_amount: number;
  shares_amount: number;
  price_per_share?: number;
  fee: number;
  market_id?: string;
  outcome?: string;
  result?: 'WIN' | 'LOSS' | 'PENDING';
  price_at_trade?: number;
}

export async function insertTrade(trade: TradeRow): Promise<string | null> {
  const db = getSupabase();
  const { data, error } = await db
    .from('trades')
    .upsert(trade, { onConflict: 'order_hash,block_number' })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') return null; // duplicate
    throw error;
  }
  return data!.id;
}

export async function getTradesByWallet(walletAddress: string, limit = 50): Promise<any[]> {
  const db = getSupabase();
  const { data } = await db
    .from('trades')
    .select('*, markets(*)')
    .eq('maker', walletAddress.toLowerCase())
    .order('timestamp', { ascending: false })
    .limit(limit);
  return data ?? [];
}

export async function getTradesByMarket(marketId: string): Promise<any[]> {
  const db = getSupabase();
  const { data } = await db
    .from('trades')
    .select('*')
    .eq('market_id', marketId);
  return data ?? [];
}

export async function updateTradeResult(tradeId: string, result: 'WIN' | 'LOSS'): Promise<void> {
  const db = getSupabase();
  await db.from('trades').update({ result }).eq('id', tradeId);
}

export async function getPendingTradesForMarket(marketId: string): Promise<any[]> {
  const db = getSupabase();
  const { data } = await db
    .from('trades')
    .select('*')
    .eq('market_id', marketId)
    .eq('result', 'PENDING');
  return data ?? [];
}

// --- Wallets ---

export interface WalletRow {
  address: string;
  total_volume: number;
  trade_count: number;
  wins: number;
  losses: number;
  pending_trades: number;
  win_rate: number;
  roi: number;
  total_profit: number;
  avg_bet_size: number;
  label: 'smart' | 'degen' | 'insider' | 'unknown';
  score: number;
  tracked: boolean;
  early_mover_count: number;
  last_active?: string;
}

export async function upsertWallet(wallet: WalletRow): Promise<void> {
  const db = getSupabase();
  await db
    .from('wallets')
    .upsert({ ...wallet, updated_at: new Date().toISOString() });
}

export async function getWallet(address: string): Promise<WalletRow | null> {
  const db = getSupabase();
  const { data } = await db
    .from('wallets')
    .select('*')
    .eq('address', address.toLowerCase())
    .single();
  return data;
}

export async function getTopWallets(limit = 20): Promise<WalletRow[]> {
  const db = getSupabase();
  const { data } = await db
    .from('wallets')
    .select('*')
    .order('score', { ascending: false })
    .limit(limit);
  return data ?? [];
}

export async function getTrackedWallets(): Promise<WalletRow[]> {
  const db = getSupabase();
  const { data } = await db
    .from('wallets')
    .select('*')
    .eq('tracked', true);
  return data ?? [];
}

export async function getWalletsForMarket(marketId: string): Promise<string[]> {
  const db = getSupabase();
  const { data } = await db
    .from('trades')
    .select('maker')
    .eq('market_id', marketId);
  const unique = [...new Set((data ?? []).map(d => d.maker))];
  return unique;
}

// --- Price Snapshots ---

export interface PriceSnapshotRow {
  trade_id: string;
  token_id: string;
  price_at_trade: number;
  price_after_5min?: number;
  price_after_30min?: number;
  price_change_5min?: number;
  price_change_30min?: number;
  checked_5min?: boolean;
  checked_30min?: boolean;
}

export async function insertPriceSnapshot(snap: PriceSnapshotRow): Promise<void> {
  const db = getSupabase();
  await db.from('price_snapshots').insert(snap);
}

export async function getUncheckedSnapshots(field: 'checked_5min' | 'checked_30min'): Promise<any[]> {
  const db = getSupabase();
  const { data } = await db
    .from('price_snapshots')
    .select('*, trades(maker, side, token_id)')
    .eq(field, false)
    .limit(100);
  return data ?? [];
}

export async function updatePriceSnapshot(id: string, updates: Partial<PriceSnapshotRow>): Promise<void> {
  const db = getSupabase();
  await db.from('price_snapshots').update(updates).eq('id', id);
}
