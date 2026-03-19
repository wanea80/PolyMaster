"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSupabase = getSupabase;
exports.getLastBlock = getLastBlock;
exports.setLastBlock = setLastBlock;
exports.upsertMarket = upsertMarket;
exports.getMarketByTokenId = getMarketByTokenId;
exports.getUnresolvedMarkets = getUnresolvedMarkets;
exports.resetCorruptedMarkets = resetCorruptedMarkets;
exports.getMarketsWithPendingTrades = getMarketsWithPendingTrades;
exports.getTradesWithoutMarket = getTradesWithoutMarket;
exports.insertTrade = insertTrade;
exports.getTradesByWallet = getTradesByWallet;
exports.getTradesByMarket = getTradesByMarket;
exports.updateTradeResult = updateTradeResult;
exports.getPendingTradesForMarket = getPendingTradesForMarket;
exports.upsertWallet = upsertWallet;
exports.getWallet = getWallet;
exports.getTopWallets = getTopWallets;
exports.getTrackedWallets = getTrackedWallets;
exports.getWalletsForMarket = getWalletsForMarket;
exports.insertPriceSnapshot = insertPriceSnapshot;
exports.getUncheckedSnapshots = getUncheckedSnapshots;
exports.updatePriceSnapshot = updatePriceSnapshot;
const supabase_js_1 = require("@supabase/supabase-js");
const env_1 = require("../config/env");
let supabase;
function getSupabase() {
    if (!supabase) {
        supabase = (0, supabase_js_1.createClient)(env_1.env.SUPABASE_URL, env_1.env.SUPABASE_SERVICE_KEY);
    }
    return supabase;
}
// --- Scanner State ---
async function getLastBlock(contractAddress) {
    const db = getSupabase();
    const { data } = await db
        .from('scanner_state')
        .select('last_block_number')
        .eq('contract_address', contractAddress.toLowerCase())
        .single();
    return data?.last_block_number ?? 0;
}
async function setLastBlock(contractAddress, blockNumber) {
    const db = getSupabase();
    await db
        .from('scanner_state')
        .upsert({
        contract_address: contractAddress.toLowerCase(),
        last_block_number: blockNumber,
        updated_at: new Date().toISOString(),
    });
}
async function upsertMarket(market) {
    const db = getSupabase();
    const { data, error } = await db
        .from('markets')
        .upsert({ ...market, updated_at: new Date().toISOString() }, { onConflict: 'condition_id' })
        .select('id')
        .single();
    if (error)
        throw error;
    return data.id;
}
async function getMarketByTokenId(tokenId) {
    const db = getSupabase();
    const { data } = await db
        .from('markets')
        .select('*')
        .contains('token_ids', [tokenId])
        .single();
    return data;
}
async function getUnresolvedMarkets() {
    const db = getSupabase();
    const { data } = await db
        .from('markets')
        .select('*')
        .eq('resolved', false);
    return data ?? [];
}
async function resetCorruptedMarkets() {
    const db = getSupabase();
    // Reset ALL markets to unresolved so they get re-checked with the fixed winner extraction
    // This is safe because the resolution job will re-resolve them properly
    const { data } = await db
        .from('markets')
        .select('id')
        .eq('resolved', true);
    if (!data || data.length === 0)
        return 0;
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
async function getMarketsWithPendingTrades() {
    const db = getSupabase();
    // Get markets that have PENDING trades — these are the ones we need to resolve
    const { data: tradeData } = await db
        .from('trades')
        .select('market_id')
        .eq('result', 'PENDING')
        .not('market_id', 'is', null);
    if (!tradeData || tradeData.length === 0)
        return [];
    const marketIds = [...new Set(tradeData.map(t => t.market_id))];
    const { data } = await db
        .from('markets')
        .select('*')
        .in('id', marketIds)
        .eq('resolved', false);
    return data ?? [];
}
async function getTradesWithoutMarket(limit = 200) {
    const db = getSupabase();
    const { data } = await db
        .from('trades')
        .select('*')
        .is('market_id', null)
        .order('usd_amount', { ascending: false })
        .limit(limit);
    return data ?? [];
}
async function insertTrade(trade) {
    const db = getSupabase();
    const { data, error } = await db
        .from('trades')
        .upsert(trade, { onConflict: 'order_hash,block_number' })
        .select('id')
        .single();
    if (error) {
        if (error.code === '23505')
            return null; // duplicate
        throw error;
    }
    return data.id;
}
async function getTradesByWallet(walletAddress, limit = 50) {
    const db = getSupabase();
    const { data } = await db
        .from('trades')
        .select('*, markets(*)')
        .eq('maker', walletAddress.toLowerCase())
        .order('timestamp', { ascending: false })
        .limit(limit);
    return data ?? [];
}
async function getTradesByMarket(marketId) {
    const db = getSupabase();
    const { data } = await db
        .from('trades')
        .select('*')
        .eq('market_id', marketId);
    return data ?? [];
}
async function updateTradeResult(tradeId, result) {
    const db = getSupabase();
    await db.from('trades').update({ result }).eq('id', tradeId);
}
async function getPendingTradesForMarket(marketId) {
    const db = getSupabase();
    const { data } = await db
        .from('trades')
        .select('*')
        .eq('market_id', marketId)
        .eq('result', 'PENDING');
    return data ?? [];
}
async function upsertWallet(wallet) {
    const db = getSupabase();
    await db
        .from('wallets')
        .upsert({ ...wallet, updated_at: new Date().toISOString() });
}
async function getWallet(address) {
    const db = getSupabase();
    const { data } = await db
        .from('wallets')
        .select('*')
        .eq('address', address.toLowerCase())
        .single();
    return data;
}
async function getTopWallets(limit = 20) {
    const db = getSupabase();
    const { data } = await db
        .from('wallets')
        .select('*')
        .order('score', { ascending: false })
        .limit(limit);
    return data ?? [];
}
async function getTrackedWallets() {
    const db = getSupabase();
    const { data } = await db
        .from('wallets')
        .select('*')
        .eq('tracked', true);
    return data ?? [];
}
async function getWalletsForMarket(marketId) {
    const db = getSupabase();
    const { data } = await db
        .from('trades')
        .select('maker')
        .eq('market_id', marketId);
    const unique = [...new Set((data ?? []).map(d => d.maker))];
    return unique;
}
async function insertPriceSnapshot(snap) {
    const db = getSupabase();
    await db.from('price_snapshots').insert(snap);
}
async function getUncheckedSnapshots(field) {
    const db = getSupabase();
    const { data } = await db
        .from('price_snapshots')
        .select('*, trades(maker, side, token_id)')
        .eq(field, false)
        .limit(100);
    return data ?? [];
}
async function updatePriceSnapshot(id, updates) {
    const db = getSupabase();
    await db.from('price_snapshots').update(updates).eq('id', id);
}
//# sourceMappingURL=supabase.js.map