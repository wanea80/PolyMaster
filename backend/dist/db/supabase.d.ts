import { SupabaseClient } from '@supabase/supabase-js';
export declare function getSupabase(): SupabaseClient;
export declare function getLastBlock(contractAddress: string): Promise<number>;
export declare function setLastBlock(contractAddress: string, blockNumber: number): Promise<void>;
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
export declare function upsertMarket(market: MarketRow): Promise<string>;
export declare function getMarketByTokenId(tokenId: string): Promise<(MarketRow & {
    id: string;
}) | null>;
export declare function getUnresolvedMarkets(): Promise<(MarketRow & {
    id: string;
})[]>;
export declare function resetCorruptedMarkets(): Promise<number>;
export declare function getMarketsWithPendingTrades(): Promise<(MarketRow & {
    id: string;
})[]>;
export declare function getTradesWithoutMarket(limit?: number): Promise<any[]>;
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
export declare function insertTrade(trade: TradeRow): Promise<string | null>;
export declare function getTradesByWallet(walletAddress: string, limit?: number): Promise<any[]>;
export declare function getTradesByMarket(marketId: string): Promise<any[]>;
export declare function updateTradeResult(tradeId: string, result: 'WIN' | 'LOSS'): Promise<void>;
export declare function getPendingTradesForMarket(marketId: string): Promise<any[]>;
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
export declare function upsertWallet(wallet: WalletRow): Promise<void>;
export declare function getWallet(address: string): Promise<WalletRow | null>;
export declare function getTopWallets(limit?: number): Promise<WalletRow[]>;
export declare function getTrackedWallets(): Promise<WalletRow[]>;
export declare function getWalletsForMarket(marketId: string): Promise<string[]>;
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
export declare function insertPriceSnapshot(snap: PriceSnapshotRow): Promise<void>;
export declare function getUncheckedSnapshots(field: 'checked_5min' | 'checked_30min'): Promise<any[]>;
export declare function updatePriceSnapshot(id: string, updates: Partial<PriceSnapshotRow>): Promise<void>;
//# sourceMappingURL=supabase.d.ts.map