"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processNewTrades = processNewTrades;
const blockScanner_1 = require("./blockScanner");
const marketMapper_1 = require("./marketMapper");
const walletTracker_1 = require("./walletTracker");
const alertService_1 = require("./alertService");
const supabase_1 = require("../db/supabase");
const walletHistoryScanner_1 = require("./walletHistoryScanner");
async function processNewTrades(whaleTrades) {
    const processed = [];
    if (whaleTrades.length === 0)
        return processed;
    console.log(`[TradeProcessor] Processing ${whaleTrades.length} whale trades`);
    // Group trades by block to batch timestamp lookups
    const blockNumbers = [...new Set(whaleTrades.map(t => t.blockNumber))];
    const timestamps = new Map();
    for (const bn of blockNumbers) {
        timestamps.set(bn, await (0, blockScanner_1.getBlockTimestampCached)(bn));
    }
    for (const trade of whaleTrades) {
        try {
            trade.timestamp = timestamps.get(trade.blockNumber) ?? Math.floor(Date.now() / 1000);
            // Resolve market metadata
            const market = await (0, marketMapper_1.resolveMarket)(trade.tokenId);
            const marketId = market?.id;
            const marketQuestion = market?.question;
            // Determine which outcome this trade is for
            let outcome;
            if (market && market.token_ids && market.outcomes) {
                const tokenIndex = market.token_ids.indexOf(trade.tokenId);
                if (tokenIndex >= 0 && tokenIndex < market.outcomes.length) {
                    outcome = market.outcomes[tokenIndex];
                }
            }
            // Get current price for insider detection snapshot
            let priceAtTrade;
            if (market?.outcome_prices) {
                const tokenIndex = market.token_ids.indexOf(trade.tokenId);
                if (tokenIndex >= 0 && tokenIndex < market.outcome_prices.length) {
                    priceAtTrade = market.outcome_prices[tokenIndex];
                }
            }
            const tradeId = await (0, supabase_1.insertTrade)({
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
                await (0, supabase_1.insertPriceSnapshot)({
                    trade_id: tradeId,
                    token_id: trade.tokenId,
                    price_at_trade: priceAtTrade,
                });
            }
            // Update wallet statistics
            await (0, walletTracker_1.updateWalletStats)(trade.maker, trade.usdAmount);
            // If this is a new wallet we haven't seen, scan their FULL on-chain history
            // so we can immediately classify them as smart/degen/insider
            if (!(0, walletHistoryScanner_1.isWalletScanned)(trade.maker)) {
                try {
                    console.log(`[TradeProcessor] New wallet spotted — scanning full history for ${trade.maker}`);
                    await (0, walletHistoryScanner_1.scanWalletHistory)(trade.maker);
                }
                catch (err) {
                    console.error(`[TradeProcessor] History scan failed for ${trade.maker}:`, err.message);
                }
            }
            const result = {
                ...trade,
                marketId,
                marketQuestion,
                outcome,
            };
            processed.push(result);
            // Send alerts — wallet is now classified from full history
            const wallet = await (0, supabase_1.getWallet)(trade.maker);
            await (0, alertService_1.sendTradeAlert)(result, wallet);
        }
        catch (err) {
            console.error(`[TradeProcessor] Error processing trade ${trade.orderHash}:`, err.message);
        }
    }
    console.log(`[TradeProcessor] Successfully processed ${processed.length} trades`);
    return processed;
}
//# sourceMappingURL=tradeProcessor.js.map