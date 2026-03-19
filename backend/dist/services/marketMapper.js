"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveMarket = resolveMarket;
exports.refreshMarketPrices = refreshMarketPrices;
exports.checkMarketResolution = checkMarketResolution;
const contracts_1 = require("../config/contracts");
const supabase_1 = require("../db/supabase");
// In-memory cache with size limits to prevent OOM
const tokenToMarketCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;
const FAILED_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_SIZE = 500;
const cacheTimes = new Map();
const failedTokenIds = new Set();
function evictOldCacheEntries() {
    if (tokenToMarketCache.size <= MAX_CACHE_SIZE)
        return;
    // Remove oldest entries
    const entries = [...cacheTimes.entries()].sort((a, b) => a[1] - b[1]);
    const toRemove = entries.slice(0, entries.length - MAX_CACHE_SIZE);
    for (const [key] of toRemove) {
        tokenToMarketCache.delete(key);
        cacheTimes.delete(key);
        failedTokenIds.delete(key);
    }
}
async function resolveMarket(tokenId) {
    // Check in-memory cache (use longer TTL for known failures)
    const cachedTime = cacheTimes.get(tokenId);
    const ttl = failedTokenIds.has(tokenId) ? FAILED_CACHE_TTL_MS : CACHE_TTL_MS;
    if (cachedTime && Date.now() - cachedTime < ttl) {
        return tokenToMarketCache.get(tokenId) ?? null;
    }
    // Check database
    const dbMarket = await (0, supabase_1.getMarketByTokenId)(tokenId);
    if (dbMarket) {
        evictOldCacheEntries();
        tokenToMarketCache.set(tokenId, dbMarket);
        cacheTimes.set(tokenId, Date.now());
        return dbMarket;
    }
    // Fetch from Polymarket APIs
    const market = await fetchMarketFromAPIs(tokenId);
    if (market) {
        const id = await (0, supabase_1.upsertMarket)(market);
        const result = { ...market, id };
        evictOldCacheEntries();
        tokenToMarketCache.set(tokenId, result);
        cacheTimes.set(tokenId, Date.now());
        return result;
    }
    tokenToMarketCache.set(tokenId, null);
    cacheTimes.set(tokenId, Date.now());
    failedTokenIds.add(tokenId);
    return null;
}
async function fetchMarketFromAPIs(tokenId) {
    const gammaResult = await fetchFromGammaAPI(tokenId);
    if (gammaResult)
        return gammaResult;
    if (!failedTokenIds.has(tokenId)) {
        console.warn(`[MarketMapper] Could not resolve market for tokenId: ${tokenId}`);
    }
    return null;
}
async function fetchFromGammaAPI(tokenId) {
    try {
        const url = `${contracts_1.POLYMARKET_GAMMA_URL}/markets?clob_token_ids=${tokenId}`;
        const resp = await fetch(url);
        if (!resp.ok)
            return null;
        const markets = (await resp.json());
        if (!markets || markets.length === 0)
            return null;
        return parseGammaMarket(markets[0]);
    }
    catch (err) {
        console.error('[MarketMapper] Gamma API error:', err.message);
        return null;
    }
}
function parseGammaMarket(m) {
    const tokenIds = [];
    const outcomes = [];
    const outcomePrices = [];
    if (m.clobTokenIds) {
        const ids = typeof m.clobTokenIds === 'string' ? JSON.parse(m.clobTokenIds) : m.clobTokenIds;
        tokenIds.push(...ids);
    }
    if (m.outcomes) {
        const outs = typeof m.outcomes === 'string' ? JSON.parse(m.outcomes) : m.outcomes;
        outcomes.push(...outs);
    }
    if (m.outcomePrices) {
        const prices = typeof m.outcomePrices === 'string' ? JSON.parse(m.outcomePrices) : m.outcomePrices;
        outcomePrices.push(...prices.map(Number));
    }
    const isClosed = m.closed === true || m.resolved === true;
    const isResolved = isClosed && !!m.resolvedBy;
    // Extract winning outcome from prices — the outcome with price ~1.0 is the winner
    let winningOutcome = null;
    if (isResolved && outcomes.length > 0 && outcomePrices.length === outcomes.length) {
        const maxPrice = Math.max(...outcomePrices);
        if (maxPrice >= 0.99) {
            const winnerIdx = outcomePrices.indexOf(maxPrice);
            if (winnerIdx >= 0) {
                winningOutcome = outcomes[winnerIdx];
            }
        }
    }
    return {
        condition_id: m.conditionId ?? m.condition_id ?? null,
        question: m.question ?? m.title ?? 'Unknown Market',
        slug: m.slug ?? null,
        outcomes,
        outcome_prices: outcomePrices,
        token_ids: tokenIds,
        resolved: isResolved && winningOutcome !== null,
        winning_outcome: winningOutcome,
        volume: m.volume ? Number(m.volume) : 0,
        end_date: m.endDate ?? m.end_date_iso ?? null,
    };
}
async function fetchFromClobAPI(tokenId) {
    try {
        // CLOB API doesn't support direct token_id lookup, so we search
        // by fetching recent markets and matching
        const url = `${contracts_1.POLYMARKET_CLOB_URL}/markets?limit=100`;
        const resp = await fetch(url);
        if (!resp.ok)
            return null;
        const result = await resp.json();
        const markets = result.data ?? result;
        if (!Array.isArray(markets))
            return null;
        for (const m of markets) {
            const tokens = m.tokens ?? [];
            for (const token of tokens) {
                if (token.token_id === tokenId) {
                    return parseClobMarket(m);
                }
            }
        }
        return null;
    }
    catch (err) {
        console.error('[MarketMapper] CLOB API error:', err.message);
        return null;
    }
}
function parseClobMarket(m) {
    const tokens = m.tokens ?? [];
    const tokenIds = tokens.map((t) => t.token_id);
    const outcomes = tokens.map((t) => t.outcome);
    const outcomePrices = tokens.map((t) => Number(t.price ?? 0));
    return {
        condition_id: m.condition_id ?? null,
        question: m.question ?? 'Unknown Market',
        slug: m.market_slug ?? null,
        outcomes,
        outcome_prices: outcomePrices,
        token_ids: tokenIds,
        resolved: m.closed === true,
        winning_outcome: tokens.find((t) => t.winner === true)?.outcome ?? null,
        volume: m.volume ? Number(m.volume) : 0,
        end_date: m.end_date_iso ?? null,
    };
}
async function refreshMarketPrices(tokenId) {
    try {
        const url = `${contracts_1.POLYMARKET_GAMMA_URL}/markets?clob_token_ids=${tokenId}`;
        const resp = await fetch(url);
        if (!resp.ok)
            return null;
        const markets = (await resp.json());
        if (!markets || markets.length === 0)
            return null;
        const m = markets[0];
        const prices = typeof m.outcomePrices === 'string'
            ? JSON.parse(m.outcomePrices)
            : m.outcomePrices;
        const tokenIds = typeof m.clobTokenIds === 'string'
            ? JSON.parse(m.clobTokenIds)
            : m.clobTokenIds;
        const idx = tokenIds?.indexOf(tokenId);
        if (idx !== undefined && idx >= 0 && prices) {
            return Number(prices[idx]);
        }
        return null;
    }
    catch {
        return null;
    }
}
async function checkMarketResolution(conditionId) {
    try {
        const url = `${contracts_1.POLYMARKET_GAMMA_URL}/markets?condition_id=${conditionId}`;
        const resp = await fetch(url);
        if (!resp.ok)
            return null;
        const markets = (await resp.json());
        if (!markets || markets.length === 0)
            return null;
        const m = markets[0];
        // A market is resolved if it's closed AND has a resolvedBy address
        const resolved = m.closed === true && !!m.resolvedBy;
        let winningOutcome;
        if (resolved) {
            const outcomes = typeof m.outcomes === 'string' ? JSON.parse(m.outcomes) : m.outcomes;
            const prices = typeof m.outcomePrices === 'string' ? JSON.parse(m.outcomePrices) : m.outcomePrices;
            if (outcomes && prices && outcomes.length === prices.length) {
                // The winning outcome has price "1" (or close to it), loser has "0"
                const numPrices = prices.map(Number);
                const maxPrice = Math.max(...numPrices);
                if (maxPrice >= 0.99) {
                    const winnerIdx = numPrices.indexOf(maxPrice);
                    if (winnerIdx >= 0) {
                        winningOutcome = outcomes[winnerIdx];
                    }
                }
                // If all prices are 0 (very old markets), we can't determine the winner
            }
        }
        return { resolved, winningOutcome };
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=marketMapper.js.map