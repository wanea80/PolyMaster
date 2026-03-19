"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scanWalletHistory = scanWalletHistory;
exports.isWalletScanned = isWalletScanned;
const ethers_1 = require("ethers");
const env_1 = require("../config/env");
const contracts_1 = require("../config/contracts");
const supabase_1 = require("../db/supabase");
const marketMapper_1 = require("./marketMapper");
let provider;
function getProvider() {
    if (!provider) {
        provider = new ethers_1.ethers.JsonRpcProvider(env_1.env.ALCHEMY_RPC_URL);
    }
    return provider;
}
const scannedWallets = new Set();
const INITIAL_BLOCK_RANGE = 50_000;
const MIN_BLOCK_RANGE = 2_000;
const LOOKBACK_BLOCKS = 15_700_000;
const POLYGON_BLOCK_TIME_SEC = 2.1;
const MAX_TRADES_PER_WALLET = 15_000;
const MIN_TRADE_USD_HISTORY = 500;
const MAX_TOKEN_IDS_TO_RESOLVE = 500;
const MIN_RESOLVED_FOR_LABEL = 5;
function estimateTimestamp(blockNumber, currentBlock) {
    const blockDiff = currentBlock - blockNumber;
    const secondsAgo = blockDiff * POLYGON_BLOCK_TIME_SEC;
    const ts = new Date(Date.now() - secondsAgo * 1000);
    return ts.toISOString();
}
async function scanWalletHistory(walletAddress) {
    const addr = walletAddress.toLowerCase();
    if (scannedWallets.has(addr)) {
        return { totalTrades: 0, resolved: 0 };
    }
    const existing = await (0, supabase_1.getWallet)(addr);
    if (existing && existing.trade_count >= 10 && (existing.wins + existing.losses) >= MIN_RESOLVED_FOR_LABEL) {
        scannedWallets.add(addr);
        return { totalTrades: existing.trade_count, resolved: existing.wins + existing.losses };
    }
    console.log(`[HistoryScanner] Scanning full history for wallet ${addr}`);
    scannedWallets.add(addr);
    const p = getProvider();
    const currentBlock = await p.getBlockNumber();
    const startBlock = Math.max(0, currentBlock - LOOKBACK_BLOCKS);
    const makerTopic = ethers_1.ethers.zeroPadValue(addr, 32);
    // Phase 1: Fetch and decode trades in memory
    const trades = [];
    const uniqueTokenIds = new Set();
    let hitCap = false;
    for (const contractAddress of contracts_1.EXCHANGE_ADDRESSES) {
        if (hitCap)
            break;
        let fromBlock = startBlock;
        let currentRange = INITIAL_BLOCK_RANGE;
        while (fromBlock <= currentBlock) {
            if (trades.length >= MAX_TRADES_PER_WALLET) {
                hitCap = true;
                break;
            }
            const toBlock = Math.min(fromBlock + currentRange - 1, currentBlock);
            try {
                const logs = await p.getLogs({
                    address: contractAddress,
                    topics: [contracts_1.ORDER_FILLED_TOPIC, null, makerTopic],
                    fromBlock,
                    toBlock,
                });
                for (const log of logs) {
                    if (trades.length >= MAX_TRADES_PER_WALLET)
                        break;
                    const trade = decodeTrade(log, contractAddress);
                    if (trade && trade.usdAmount >= MIN_TRADE_USD_HISTORY) {
                        trades.push(trade);
                        uniqueTokenIds.add(trade.tokenId);
                    }
                }
                fromBlock = toBlock + 1;
                currentRange = Math.min(currentRange * 2, INITIAL_BLOCK_RANGE);
                await sleep(20);
            }
            catch (err) {
                const msg = err.message ?? '';
                if (msg.includes('timeout') || msg.includes('Log response size exceeded') ||
                    msg.includes('query returned more than') || msg.includes('Query timeout')) {
                    if (currentRange <= MIN_BLOCK_RANGE) {
                        console.warn(`[HistoryScanner] Chunk at min range still too large, skipping [${fromBlock}-${toBlock}]`);
                        fromBlock = toBlock + 1;
                        currentRange = MIN_BLOCK_RANGE;
                    }
                    else {
                        currentRange = Math.max(Math.floor(currentRange / 2), MIN_BLOCK_RANGE);
                    }
                }
                else {
                    console.error(`[HistoryScanner] Error scanning [${fromBlock}-${toBlock}]:`, msg.slice(0, 120));
                    fromBlock = toBlock + 1;
                }
                await sleep(50);
            }
        }
    }
    if (hitCap) {
        console.log(`[HistoryScanner] Hit ${MAX_TRADES_PER_WALLET} trade cap for ${addr} (likely market maker)`);
    }
    console.log(`[HistoryScanner] Found ${trades.length} trades across ${uniqueTokenIds.size} markets for ${addr}`);
    // Phase 2: Resolve unique token IDs (capped) — API calls only
    const tokenToMarket = new Map();
    const tokenIdsToResolve = [...uniqueTokenIds].slice(0, MAX_TOKEN_IDS_TO_RESOLVE);
    for (const tokenId of tokenIdsToResolve) {
        try {
            const market = await (0, marketMapper_1.resolveMarket)(tokenId);
            if (market) {
                tokenToMarket.set(tokenId, {
                    id: market.id,
                    outcomes: market.outcomes,
                    token_ids: market.token_ids,
                    resolved: market.resolved,
                    winning_outcome: market.winning_outcome,
                });
            }
        }
        catch {
            // skip
        }
        await sleep(50);
    }
    // Phase 3: Compute wallet stats IN MEMORY (no DB writes for individual trades)
    let totalVolume = 0;
    let wins = 0;
    let losses = 0;
    let pending = 0;
    let totalProfit = 0;
    const whaleTrades = [];
    for (const trade of trades) {
        totalVolume += trade.usdAmount;
        const market = tokenToMarket.get(trade.tokenId);
        let outcome;
        let result = 'PENDING';
        if (market) {
            const tokenIndex = market.token_ids.indexOf(trade.tokenId);
            if (tokenIndex >= 0 && tokenIndex < market.outcomes.length) {
                outcome = market.outcomes[tokenIndex];
            }
            if (market.resolved && market.winning_outcome && outcome) {
                const won = outcome.toLowerCase().trim() === market.winning_outcome.toLowerCase().trim();
                result = trade.side === 'BUY' ? (won ? 'WIN' : 'LOSS') : (won ? 'LOSS' : 'WIN');
            }
        }
        if (result === 'WIN') {
            wins++;
            totalProfit += (trade.sharesAmount - trade.usdAmount);
        }
        else if (result === 'LOSS') {
            losses++;
            totalProfit -= trade.usdAmount;
        }
        else {
            pending++;
        }
        // Only store whale trades (>= $5K) in the DB for the live feed
        if (trade.usdAmount >= env_1.env.MIN_TRADE_USD) {
            whaleTrades.push({ ...trade, market: market, outcome, result });
        }
    }
    const resolved = wins + losses;
    const winRate = resolved > 0 ? wins / resolved : 0;
    const roi = totalVolume > 0 ? totalProfit / totalVolume : 0;
    const avgBetSize = trades.length > 0 ? totalVolume / trades.length : 0;
    const earlyMoverCount = existing?.early_mover_count ?? 0;
    const label = classifyWallet(winRate, roi, resolved, avgBetSize, earlyMoverCount);
    const score = computeScore(winRate, roi);
    // Phase 4: Write wallet summary (1 DB write instead of 15,000)
    const wallet = {
        address: addr,
        total_volume: totalVolume,
        trade_count: trades.length,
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
        last_active: trades.length > 0
            ? estimateTimestamp(trades[trades.length - 1].blockNumber, currentBlock)
            : new Date().toISOString(),
    };
    await (0, supabase_1.upsertWallet)(wallet);
    // Phase 5: Only store whale trades in the DB (for dashboard feed + future resolution)
    let storedWhale = 0;
    for (const wt of whaleTrades) {
        try {
            await (0, supabase_1.insertTrade)({
                order_hash: wt.orderHash,
                tx_hash: wt.txHash,
                block_number: wt.blockNumber,
                timestamp: estimateTimestamp(wt.blockNumber, currentBlock),
                contract_address: wt.contractAddress,
                maker: wt.maker,
                taker: wt.taker,
                side: wt.side,
                token_id: wt.tokenId,
                usd_amount: wt.usdAmount,
                shares_amount: wt.sharesAmount,
                price_per_share: wt.pricePerShare,
                fee: wt.fee,
                market_id: wt.market?.id,
                outcome: wt.outcome,
                result: wt.result,
            });
            storedWhale++;
        }
        catch {
            // duplicates silently ignored
        }
    }
    console.log(`[HistoryScanner] Wallet ${addr}: ` +
        `${trades.length} trades analyzed, ${resolved} resolved, ${storedWhale} whale trades stored. ` +
        `Label: ${wallet.label}, Win Rate: ${(wallet.win_rate * 100).toFixed(1)}%, ` +
        `ROI: ${(wallet.roi * 100).toFixed(1)}%`);
    return { totalTrades: trades.length, resolved };
}
function classifyWallet(winRate, roi, resolvedTrades, avgBetSize, earlyMoverCount) {
    if (resolvedTrades < MIN_RESOLVED_FOR_LABEL)
        return 'unknown';
    if (winRate >= 0.80 && avgBetSize > 10000 && earlyMoverCount >= 3)
        return 'insider';
    if (winRate >= 0.65 && roi > 0)
        return 'smart';
    if (winRate < 0.40)
        return 'degen';
    return 'unknown';
}
function computeScore(winRate, roi) {
    const normalizedROI = Math.max(-1, Math.min(1, roi));
    return (winRate * 0.6) + (((normalizedROI + 1) / 2) * 0.4);
}
function decodeTrade(log, contractAddress) {
    try {
        const parsed = contracts_1.ORDER_FILLED_IFACE.parseLog({
            topics: log.topics,
            data: log.data,
        });
        if (!parsed)
            return null;
        const orderHash = parsed.args[0];
        const maker = parsed.args[1].toLowerCase();
        const taker = parsed.args[2].toLowerCase();
        const makerAssetId = parsed.args[3];
        const takerAssetId = parsed.args[4];
        const makerAmountFilled = parsed.args[5];
        const takerAmountFilled = parsed.args[6];
        const fee = parsed.args[7];
        const isBuy = makerAssetId === 0n;
        const usdcRaw = isBuy ? makerAmountFilled : takerAmountFilled;
        const sharesRaw = isBuy ? takerAmountFilled : makerAmountFilled;
        const tokenId = isBuy ? takerAssetId.toString() : makerAssetId.toString();
        const usdAmount = Number(usdcRaw) / Math.pow(10, contracts_1.USDC_DECIMALS);
        const sharesAmount = Number(sharesRaw) / Math.pow(10, contracts_1.USDC_DECIMALS);
        return {
            orderHash,
            txHash: log.transactionHash,
            blockNumber: log.blockNumber,
            contractAddress: contractAddress.toLowerCase(),
            maker,
            taker,
            side: isBuy ? 'BUY' : 'SELL',
            tokenId,
            usdAmount,
            sharesAmount,
            pricePerShare: sharesAmount > 0 ? usdAmount / sharesAmount : 0,
            fee: Number(fee) / Math.pow(10, contracts_1.USDC_DECIMALS),
        };
    }
    catch {
        return null;
    }
}
function isWalletScanned(address) {
    return scannedWallets.has(address.toLowerCase());
}
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
//# sourceMappingURL=walletHistoryScanner.js.map