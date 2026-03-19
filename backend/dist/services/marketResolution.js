"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.runMarketResolutionCheck = runMarketResolutionCheck;
const supabase_1 = require("../db/supabase");
const marketMapper_1 = require("./marketMapper");
const walletTracker_1 = require("./walletTracker");
const contracts_1 = require("../config/contracts");
let hasRunCleanup = false;
async function runMarketResolutionCheck() {
    if (!hasRunCleanup) {
        const resetCount = await (0, supabase_1.resetCorruptedMarkets)();
        if (resetCount > 0) {
            console.log(`[MarketResolution] Reset ${resetCount} markets for re-checking`);
        }
        hasRunCleanup = true;
    }
    // Phase 1: Resolve orphaned trades (no market_id)
    await resolveOrphanedTrades();
    // Phase 2: Check markets with pending trades (highest priority)
    const marketsWithTrades = await (0, supabase_1.getMarketsWithPendingTrades)();
    let resolvedCount = 0;
    if (marketsWithTrades.length > 0) {
        console.log(`[MarketResolution] Checking ${marketsWithTrades.length} markets with pending trades`);
        resolvedCount += await resolveMarketsByTokenId(marketsWithTrades);
    }
    // Phase 3: Other unresolved markets
    const allUnresolved = await (0, supabase_1.getUnresolvedMarkets)();
    const checked = new Set(marketsWithTrades.map(m => m.id));
    const remaining = allUnresolved.filter(m => !checked.has(m.id));
    if (remaining.length > 0) {
        console.log(`[MarketResolution] Checking ${remaining.length} other unresolved markets`);
        resolvedCount += await resolveMarketsByTokenId(remaining);
    }
    if (resolvedCount > 0) {
        console.log(`[MarketResolution] Resolved ${resolvedCount} markets this cycle`);
    }
    return resolvedCount;
}
async function resolveMarketsByTokenId(markets) {
    let resolvedCount = 0;
    // Limit to 30 per cycle to reduce DB pressure
    const batch = markets.slice(0, 30);
    for (const market of batch) {
        // Use the first token_id to look up fresh data from Gamma API
        const tokenId = market.token_ids?.[0];
        if (!tokenId)
            continue;
        try {
            const freshData = await fetchFreshMarketData(tokenId);
            if (!freshData || !freshData.resolved || !freshData.winningOutcome)
                continue;
            console.log(`[MarketResolution] Market resolved: "${market.question}" -> ${freshData.winningOutcome}`);
            await (0, supabase_1.upsertMarket)({
                ...market,
                resolved: true,
                winning_outcome: freshData.winningOutcome,
                outcome_prices: freshData.outcomePrices,
            });
            // Update all pending trades
            const pendingTrades = await (0, supabase_1.getPendingTradesForMarket)(market.id);
            let updatedTrades = 0;
            for (const trade of pendingTrades) {
                const result = determineTradeResult(trade.side, trade.outcome, freshData.winningOutcome);
                if (result) {
                    await (0, supabase_1.updateTradeResult)(trade.id, result);
                    updatedTrades++;
                }
            }
            // Recalculate wallet stats
            const walletAddresses = await (0, supabase_1.getWalletsForMarket)(market.id);
            for (const addr of walletAddresses) {
                await (0, walletTracker_1.recalculateWalletFromTrades)(addr);
            }
            if (updatedTrades > 0) {
                console.log(`[MarketResolution] Updated ${updatedTrades} trades, recalculated ${walletAddresses.length} wallets`);
            }
            resolvedCount++;
            await sleep(200);
        }
        catch (err) {
            console.error(`[MarketResolution] Error resolving market:`, err.message?.slice(0, 100));
        }
    }
    return resolvedCount;
}
async function fetchFreshMarketData(tokenId) {
    try {
        const url = `${contracts_1.POLYMARKET_GAMMA_URL}/markets?clob_token_ids=${tokenId}`;
        const resp = await fetch(url);
        if (!resp.ok)
            return null;
        const markets = (await resp.json());
        if (!markets || markets.length === 0)
            return null;
        const m = markets[0];
        const isClosed = m.closed === true;
        const isResolved = isClosed && !!m.resolvedBy;
        const outcomes = typeof m.outcomes === 'string' ? JSON.parse(m.outcomes) : (m.outcomes ?? []);
        const prices = (typeof m.outcomePrices === 'string' ? JSON.parse(m.outcomePrices) : (m.outcomePrices ?? [])).map(Number);
        let winningOutcome = null;
        if (isResolved && outcomes.length > 0 && prices.length === outcomes.length) {
            const maxPrice = Math.max(...prices);
            if (maxPrice >= 0.99) {
                winningOutcome = outcomes[prices.indexOf(maxPrice)];
            }
        }
        return {
            resolved: isResolved && winningOutcome !== null,
            winningOutcome,
            outcomePrices: prices,
        };
    }
    catch {
        return null;
    }
}
async function resolveOrphanedTrades() {
    const orphans = await (0, supabase_1.getTradesWithoutMarket)(30);
    if (orphans.length === 0)
        return;
    console.log(`[MarketResolution] Resolving ${orphans.length} orphaned trades`);
    const tokenIdsSeen = new Set();
    let fixed = 0;
    for (const trade of orphans) {
        if (tokenIdsSeen.has(trade.token_id))
            continue;
        tokenIdsSeen.add(trade.token_id);
        try {
            const market = await (0, marketMapper_1.resolveMarket)(trade.token_id);
            if (!market)
                continue;
            let outcome;
            let result = 'PENDING';
            const tokenIndex = market.token_ids.indexOf(trade.token_id);
            if (tokenIndex >= 0 && tokenIndex < market.outcomes.length) {
                outcome = market.outcomes[tokenIndex];
            }
            if (market.resolved && market.winning_outcome && outcome) {
                const won = outcome.toLowerCase().trim() === market.winning_outcome.toLowerCase().trim();
                result = trade.side === 'BUY' ? (won ? 'WIN' : 'LOSS') : (won ? 'LOSS' : 'WIN');
            }
            const { getSupabase } = await Promise.resolve().then(() => __importStar(require('../db/supabase')));
            const db = getSupabase();
            await db
                .from('trades')
                .update({ market_id: market.id, outcome, result })
                .eq('token_id', trade.token_id)
                .is('market_id', null);
            fixed++;
            await sleep(100);
        }
        catch {
            // skip
        }
    }
    if (fixed > 0) {
        console.log(`[MarketResolution] Fixed ${fixed} orphaned token IDs`);
    }
}
function determineTradeResult(side, tradeOutcome, winningOutcome) {
    if (!tradeOutcome)
        return null;
    const outcomeNorm = tradeOutcome.toLowerCase().trim();
    const winnerNorm = winningOutcome.toLowerCase().trim();
    if (side === 'BUY')
        return outcomeNorm === winnerNorm ? 'WIN' : 'LOSS';
    return outcomeNorm !== winnerNorm ? 'WIN' : 'LOSS';
}
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
//# sourceMappingURL=marketResolution.js.map