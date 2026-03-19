import { env } from '../config/env';
import { DecodedTrade, getBlockTimestampCached } from './blockScanner';
import { resolveMarket } from './marketMapper';
import { updateWalletStats } from './walletTracker';
import { sendTradeAlert } from './alertService';
import { insertTrade, insertPriceSnapshot, getWallet } from '../db/supabase';
import { scanWalletHistory, isWalletScanned } from './walletHistoryScanner';

export interface ProcessedTrade extends DecodedTrade {
  marketId?: string;
  marketQuestion?: string;
  outcome?: string;
}

export async function processNewTrades(whaleTrades: DecodedTrade[]): Promise<ProcessedTrade[]> {
  const processed: ProcessedTrade[] = [];

  if (whaleTrades.length === 0) return processed;

  console.log(`[TradeProcessor] Processing ${whaleTrades.length} whale trades`);

  // Group trades by block to batch timestamp lookups
  const blockNumbers = [...new Set(whaleTrades.map(t => t.blockNumber))];
  const timestamps = new Map<number, number>();
  for (const bn of blockNumbers) {
    timestamps.set(bn, await getBlockTimestampCached(bn));
  }

  for (const trade of whaleTrades) {
    try {
      trade.timestamp = timestamps.get(trade.blockNumber) ?? Math.floor(Date.now() / 1000);

      // Resolve market metadata
      const market = await resolveMarket(trade.tokenId);
      const marketId = market?.id;
      const marketQuestion = market?.question;

      // Determine which outcome this trade is for
      let outcome: string | undefined;
      if (market && market.token_ids && market.outcomes) {
        const tokenIndex = market.token_ids.indexOf(trade.tokenId);
        if (tokenIndex >= 0 && tokenIndex < market.outcomes.length) {
          outcome = market.outcomes[tokenIndex];
        }
      }

      // Get current price for insider detection snapshot
      let priceAtTrade: number | undefined;
      if (market?.outcome_prices) {
        const tokenIndex = market.token_ids.indexOf(trade.tokenId);
        if (tokenIndex >= 0 && tokenIndex < market.outcome_prices.length) {
          priceAtTrade = market.outcome_prices[tokenIndex];
        }
      }

      const tradeId = await insertTrade({
        order_hash: trade.orderHash,
        tx_hash: trade.txHash,
        block_number: trade.blockNumber,
        timestamp: new Date(trade.timestamp * 1000).toISOString(),
        contract_address: trade.contractAddress,
        maker: trade.maker,
        taker: trade.taker,
        side: trade.side,
        token_id: trade.tokenId,
        usd_amount: trade.usdAmount,
        shares_amount: trade.sharesAmount,
        price_per_share: trade.pricePerShare,
        fee: trade.fee,
        market_id: marketId,
        outcome,
        result: 'PENDING',
        price_at_trade: priceAtTrade,
      });

      if (tradeId && priceAtTrade !== undefined) {
        await insertPriceSnapshot({
          trade_id: tradeId,
          token_id: trade.tokenId,
          price_at_trade: priceAtTrade,
        });
      }

      // Update wallet statistics
      await updateWalletStats(trade.maker, trade.usdAmount);

      // If this is a new wallet we haven't seen, scan their FULL on-chain history
      // so we can immediately classify them as smart/degen/insider
      if (!isWalletScanned(trade.maker)) {
        try {
          console.log(`[TradeProcessor] New wallet spotted — scanning full history for ${trade.maker}`);
          await scanWalletHistory(trade.maker);
        } catch (err: any) {
          console.error(`[TradeProcessor] History scan failed for ${trade.maker}:`, err.message);
        }
      }

      const result: ProcessedTrade = {
        ...trade,
        marketId,
        marketQuestion,
        outcome,
      };
      processed.push(result);

      // Send alerts — wallet is now classified from full history
      const wallet = await getWallet(trade.maker);
      await sendTradeAlert(result, wallet);

    } catch (err: any) {
      console.error(`[TradeProcessor] Error processing trade ${trade.orderHash}:`, err.message);
    }
  }

  console.log(`[TradeProcessor] Successfully processed ${processed.length} trades`);
  return processed;
}
