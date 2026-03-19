import {
  getUnresolvedMarkets,
  getMarketsWithPendingTrades,
  getTradesWithoutMarket,
  resetCorruptedMarkets,
  upsertMarket,
  getPendingTradesForMarket,
  updateTradeResult,
  getWalletsForMarket,
} from '../db/supabase';
import { resolveMarket } from './marketMapper';
import { recalculateWalletFromTrades } from './walletTracker';
import { POLYMARKET_GAMMA_URL } from '../config/contracts';

let hasRunCleanup = false;

export async function runMarketResolutionCheck(): Promise<number> {
  if (!hasRunCleanup) {
    const resetCount = await resetCorruptedMarkets();
    if (resetCount > 0) {
      console.log(`[MarketResolution] Reset ${resetCount} markets for re-checking`);
    }
    hasRunCleanup = true;
  }

  // Phase 1: Resolve orphaned trades (no market_id)
  await resolveOrphanedTrades();

  // Phase 2: Check markets with pending trades (highest priority)
  const marketsWithTrades = await getMarketsWithPendingTrades();
  let resolvedCount = 0;

  if (marketsWithTrades.length > 0) {
    console.log(`[MarketResolution] Checking ${marketsWithTrades.length} markets with pending trades`);
    resolvedCount += await resolveMarketsByTokenId(marketsWithTrades);
  }

  // Phase 3: Other unresolved markets
  const allUnresolved = await getUnresolvedMarkets();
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

async function resolveMarketsByTokenId(markets: any[]): Promise<number> {
  let resolvedCount = 0;

  // Limit to 30 per cycle to reduce DB pressure
  const batch = markets.slice(0, 30);
  for (const market of batch) {
    // Use the first token_id to look up fresh data from Gamma API
    const tokenId = market.token_ids?.[0];
    if (!tokenId) continue;

    try {
      const freshData = await fetchFreshMarketData(tokenId);
      if (!freshData || !freshData.resolved || !freshData.winningOutcome) continue;

      console.log(`[MarketResolution] Market resolved: "${market.question}" -> ${freshData.winningOutcome}`);

      await upsertMarket({
        ...market,
        resolved: true,
        winning_outcome: freshData.winningOutcome,
        outcome_prices: freshData.outcomePrices,
      });

      // Update all pending trades
      const pendingTrades = await getPendingTradesForMarket(market.id);
      let updatedTrades = 0;
      for (const trade of pendingTrades) {
        const result = determineTradeResult(trade.side, trade.outcome, freshData.winningOutcome);
        if (result) {
          await updateTradeResult(trade.id, result);
          updatedTrades++;
        }
      }

      // Recalculate wallet stats
      const walletAddresses = await getWalletsForMarket(market.id);
      for (const addr of walletAddresses) {
        await recalculateWalletFromTrades(addr);
      }

      if (updatedTrades > 0) {
        console.log(`[MarketResolution] Updated ${updatedTrades} trades, recalculated ${walletAddresses.length} wallets`);
      }

      resolvedCount++;
      await sleep(200);
    } catch (err: any) {
      console.error(`[MarketResolution] Error resolving market:`, err.message?.slice(0, 100));
    }
  }

  return resolvedCount;
}

async function fetchFreshMarketData(tokenId: string): Promise<{
  resolved: boolean;
  winningOutcome: string | null;
  outcomePrices: number[];
} | null> {
  try {
    const url = `${POLYMARKET_GAMMA_URL}/markets?clob_token_ids=${tokenId}`;
    const resp = await fetch(url);
    if (!resp.ok) return null;

    const markets = (await resp.json()) as any[];
    if (!markets || markets.length === 0) return null;

    const m = markets[0];
    const isClosed = m.closed === true;
    const isResolved = isClosed && !!m.resolvedBy;

    const outcomes: string[] = typeof m.outcomes === 'string' ? JSON.parse(m.outcomes) : (m.outcomes ?? []);
    const prices: number[] = (typeof m.outcomePrices === 'string' ? JSON.parse(m.outcomePrices) : (m.outcomePrices ?? [])).map(Number);

    let winningOutcome: string | null = null;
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
  } catch {
    return null;
  }
}

async function resolveOrphanedTrades(): Promise<void> {
  const orphans = await getTradesWithoutMarket(30);
  if (orphans.length === 0) return;

  console.log(`[MarketResolution] Resolving ${orphans.length} orphaned trades`);

  const tokenIdsSeen = new Set<string>();
  let fixed = 0;

  for (const trade of orphans) {
    if (tokenIdsSeen.has(trade.token_id)) continue;
    tokenIdsSeen.add(trade.token_id);

    try {
      const market = await resolveMarket(trade.token_id);
      if (!market) continue;

      let outcome: string | undefined;
      let result: 'WIN' | 'LOSS' | 'PENDING' = 'PENDING';

      const tokenIndex = market.token_ids.indexOf(trade.token_id);
      if (tokenIndex >= 0 && tokenIndex < market.outcomes.length) {
        outcome = market.outcomes[tokenIndex];
      }

      if (market.resolved && market.winning_outcome && outcome) {
        const won = outcome.toLowerCase().trim() === market.winning_outcome.toLowerCase().trim();
        result = trade.side === 'BUY' ? (won ? 'WIN' : 'LOSS') : (won ? 'LOSS' : 'WIN');
      }

      const { getSupabase } = await import('../db/supabase');
      const db = getSupabase();
      await db
        .from('trades')
        .update({ market_id: market.id, outcome, result })
        .eq('token_id', trade.token_id)
        .is('market_id', null);

      fixed++;
      await sleep(100);
    } catch {
      // skip
    }
  }

  if (fixed > 0) {
    console.log(`[MarketResolution] Fixed ${fixed} orphaned token IDs`);
  }
}

function determineTradeResult(
  side: string,
  tradeOutcome: string | null,
  winningOutcome: string,
): 'WIN' | 'LOSS' | null {
  if (!tradeOutcome) return null;
  const outcomeNorm = tradeOutcome.toLowerCase().trim();
  const winnerNorm = winningOutcome.toLowerCase().trim();
  if (side === 'BUY') return outcomeNorm === winnerNorm ? 'WIN' : 'LOSS';
  return outcomeNorm !== winnerNorm ? 'WIN' : 'LOSS';
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
