import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export interface Market {
  id: string;
  condition_id: string;
  question: string;
  slug: string;
  outcomes: string[];
  outcome_prices: number[];
  token_ids: string[];
  resolved: boolean;
  winning_outcome: string | null;
  volume: number;
}

export interface Trade {
  id: string;
  order_hash: string;
  tx_hash: string;
  block_number: number;
  timestamp: string;
  contract_address: string;
  maker: string;
  taker: string;
  side: 'BUY' | 'SELL';
  token_id: string;
  usd_amount: number;
  shares_amount: number;
  price_per_share: number;
  fee: number;
  market_id: string;
  outcome: string;
  result: 'WIN' | 'LOSS' | 'PENDING';
  markets?: Market;
}

export interface Wallet {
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
  last_active: string;
  first_seen: string;
}

export async function fetchRecentTrades(limit = 50): Promise<Trade[]> {
  const { data, error } = await supabase
    .from('trades')
    .select('*, markets(*)')
    .order('timestamp', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function fetchTopWallets(limit = 20): Promise<Wallet[]> {
  const { data, error } = await supabase
    .from('wallets')
    .select('*')
    .order('score', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function fetchWalletsByLabel(label: string): Promise<Wallet[]> {
  const { data, error } = await supabase
    .from('wallets')
    .select('*')
    .eq('label', label)
    .order('total_volume', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function fetchWallet(address: string): Promise<Wallet | null> {
  const { data, error } = await supabase
    .from('wallets')
    .select('*')
    .eq('address', address.toLowerCase())
    .single();
  if (error) return null;
  return data;
}

export async function fetchWalletTrades(address: string, limit = 50): Promise<Trade[]> {
  const { data, error } = await supabase
    .from('trades')
    .select('*, markets(*)')
    .eq('maker', address.toLowerCase())
    .order('timestamp', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function fetchStats(): Promise<{
  totalTrades: number;
  totalWallets: number;
  totalVolume: number;
  smartWallets: number;
}> {
  const [tradesRes, walletsRes, smartRes] = await Promise.all([
    supabase.from('trades').select('*', { count: 'exact', head: true }),
    supabase.from('wallets').select('*', { count: 'exact', head: true }),
    supabase.from('wallets').select('*', { count: 'exact', head: true }).eq('label', 'smart'),
  ]);

  const { data: volumeData } = await supabase
    .from('wallets')
    .select('total_volume');
  const totalVolume = (volumeData ?? []).reduce((sum, w) => sum + (w.total_volume ?? 0), 0);

  return {
    totalTrades: tradesRes.count ?? 0,
    totalWallets: walletsRes.count ?? 0,
    totalVolume,
    smartWallets: smartRes.count ?? 0,
  };
}
