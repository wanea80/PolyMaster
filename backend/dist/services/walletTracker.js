"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateWalletStats = updateWalletStats;
exports.recalculateWalletFromTrades = recalculateWalletFromTrades;
exports.getWalletEmoji = getWalletEmoji;
exports.formatWalletLabel = formatWalletLabel;
const supabase_1 = require("../db/supabase");
const MIN_RESOLVED_TRADES = 5;
async function updateWalletStats(address, newTradeUsd) {
    const addr = address.toLowerCase();
    const existing = await (0, supabase_1.getWallet)(addr);
    const totalVolume = (existing?.total_volume ?? 0) + newTradeUsd;
    const tradeCount = (existing?.trade_count ?? 0) + 1;
    const avgBetSize = totalVolume / tradeCount;
    const wallet = {
        address: addr,
        total_volume: totalVolume,
        trade_count: tradeCount,
        wins: existing?.wins ?? 0,
        losses: existing?.losses ?? 0,
        pending_trades: (existing?.pending_trades ?? 0) + 1,
        win_rate: existing?.win_rate ?? 0,
        roi: existing?.roi ?? 0,
        total_profit: existing?.total_profit ?? 0,
        avg_bet_size: avgBetSize,
        label: existing?.label ?? 'unknown',
        score: existing?.score ?? 0,
        tracked: existing?.tracked ?? false,
        early_mover_count: existing?.early_mover_count ?? 0,
        last_active: new Date().toISOString(),
    };
    await (0, supabase_1.upsertWallet)(wallet);
    return wallet;
}
async function recalculateWalletFromTrades(address) {
    const addr = address.toLowerCase();
    const trades = await (0, supabase_1.getTradesByWallet)(addr, 1000);
    let totalVolume = 0;
    let wins = 0;
    let losses = 0;
    let pending = 0;
    let totalProfit = 0;
    for (const t of trades) {
        totalVolume += t.usd_amount;
        if (t.result === 'WIN') {
            wins++;
            // Profit = payout - cost. Winner gets $1/share, cost = usd_amount
            totalProfit += (t.shares_amount - t.usd_amount);
        }
        else if (t.result === 'LOSS') {
            losses++;
            totalProfit -= t.usd_amount;
        }
        else {
            pending++;
        }
    }
    const resolved = wins + losses;
    const winRate = resolved > 0 ? wins / resolved : 0;
    const roi = totalVolume > 0 ? totalProfit / totalVolume : 0;
    const tradeCount = trades.length;
    const avgBetSize = tradeCount > 0 ? totalVolume / tradeCount : 0;
    const existing = await (0, supabase_1.getWallet)(addr);
    const earlyMoverCount = existing?.early_mover_count ?? 0;
    const label = classifyWallet(winRate, roi, resolved, avgBetSize, earlyMoverCount);
    const score = computeScore(winRate, roi);
    const wallet = {
        address: addr,
        total_volume: totalVolume,
        trade_count: tradeCount,
        wins,
        losses,
        pending_trades: pending,
        win_rate: winRate,
        roi,
        total_profit: totalProfit,
        avg_bet_size: avgBetSize,
        label,
        score,
        tracked: label === 'insider' || (existing?.tracked ?? false),
        early_mover_count: earlyMoverCount,
        last_active: existing?.last_active ?? new Date().toISOString(),
    };
    await (0, supabase_1.upsertWallet)(wallet);
    return wallet;
}
function computeScore(winRate, roi) {
    const normalizedROI = Math.max(-1, Math.min(1, roi));
    return (winRate * 0.6) + (((normalizedROI + 1) / 2) * 0.4);
}
function classifyWallet(winRate, roi, resolvedTrades, avgBetSize, earlyMoverCount) {
    if (resolvedTrades < MIN_RESOLVED_TRADES) {
        return 'unknown';
    }
    // Insider: very high accuracy + large bets + bets before odds move
    if (winRate >= 0.80 && avgBetSize > 10000 && earlyMoverCount >= 3) {
        return 'insider';
    }
    // Smart Money: high win rate + positive ROI + consistent
    if (winRate >= 0.65 && roi > 0) {
        return 'smart';
    }
    // Degen: low win rate
    if (winRate < 0.40) {
        return 'degen';
    }
    return 'unknown';
}
function getWalletEmoji(label) {
    switch (label) {
        case 'smart': return '🟢';
        case 'degen': return '🔴';
        case 'insider': return '🟡';
        default: return '⚪';
    }
}
function formatWalletLabel(label) {
    switch (label) {
        case 'smart': return 'Smart Money';
        case 'degen': return 'Degen / Gambler';
        case 'insider': return 'Possible Insider';
        default: return 'Unknown';
    }
}
//# sourceMappingURL=walletTracker.js.map