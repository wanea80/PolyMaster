"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCurrentBlockNumber = getCurrentBlockNumber;
exports.scanBlocks = scanBlocks;
exports.getBlockTimestamp = getBlockTimestamp;
exports.getBlockTimestampCached = getBlockTimestampCached;
const ethers_1 = require("ethers");
const env_1 = require("../config/env");
const contracts_1 = require("../config/contracts");
const supabase_1 = require("../db/supabase");
let provider;
function getProvider() {
    if (!provider) {
        provider = new ethers_1.ethers.JsonRpcProvider(env_1.env.ALCHEMY_RPC_URL);
    }
    return provider;
}
async function getCurrentBlockNumber() {
    return getProvider().getBlockNumber();
}
async function scanBlocks(minUsdFilter = 0) {
    const p = getProvider();
    const currentBlock = await p.getBlockNumber();
    const whaleTrades = [];
    let totalEventCount = 0;
    for (const contractAddress of contracts_1.EXCHANGE_ADDRESSES) {
        const lastBlock = await (0, supabase_1.getLastBlock)(contractAddress);
        const fromBlock = lastBlock === 0 ? currentBlock - 100 : lastBlock + 1;
        if (fromBlock > currentBlock)
            continue;
        const MAX_RANGE = 500;
        let start = fromBlock;
        while (start <= currentBlock) {
            const end = Math.min(start + MAX_RANGE - 1, currentBlock);
            try {
                const logs = await p.getLogs({
                    address: contractAddress,
                    topics: [contracts_1.ORDER_FILLED_TOPIC],
                    fromBlock: start,
                    toBlock: end,
                });
                totalEventCount += logs.length;
                // Decode and filter in-place — only keep whale trades to save memory
                for (const log of logs) {
                    const trade = decodeOrderFilledLog(log, contractAddress);
                    if (trade && trade.usdAmount >= minUsdFilter) {
                        whaleTrades.push(trade);
                    }
                }
            }
            catch (err) {
                console.error(`Error fetching logs for ${contractAddress} [${start}-${end}]:`, err.message);
                break;
            }
            start = end + 1;
        }
        await (0, supabase_1.setLastBlock)(contractAddress, currentBlock);
    }
    if (totalEventCount > 0) {
        console.log(`[Scanner] Found ${totalEventCount} OrderFilled events, kept ${whaleTrades.length} whale trades`);
    }
    return whaleTrades;
}
function decodeOrderFilledLog(log, contractAddress) {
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
        // makerAssetId == 0 means maker is paying USDC (BUY)
        // takerAssetId == 0 means taker is paying USDC (SELL from maker perspective)
        const isBuy = makerAssetId === 0n;
        const side = isBuy ? 'BUY' : 'SELL';
        const usdcRaw = isBuy ? makerAmountFilled : takerAmountFilled;
        const sharesRaw = isBuy ? takerAmountFilled : makerAmountFilled;
        const tokenId = isBuy ? takerAssetId.toString() : makerAssetId.toString();
        const usdAmount = Number(usdcRaw) / Math.pow(10, contracts_1.USDC_DECIMALS);
        // Outcome tokens also use 6 decimals on Polymarket
        const sharesAmount = Number(sharesRaw) / Math.pow(10, contracts_1.USDC_DECIMALS);
        const feeUsd = Number(fee) / Math.pow(10, contracts_1.USDC_DECIMALS);
        const pricePerShare = sharesAmount > 0 ? usdAmount / sharesAmount : 0;
        return {
            orderHash,
            txHash: log.transactionHash,
            blockNumber: log.blockNumber,
            timestamp: 0, // filled later via block timestamp
            contractAddress: contractAddress.toLowerCase(),
            maker,
            taker,
            side,
            tokenId,
            usdAmount,
            sharesAmount,
            pricePerShare,
            fee: feeUsd,
        };
    }
    catch (err) {
        console.error('Failed to decode OrderFilled log:', err.message);
        return null;
    }
}
async function getBlockTimestamp(blockNumber) {
    const block = await getProvider().getBlock(blockNumber);
    return block?.timestamp ?? Math.floor(Date.now() / 1000);
}
const blockTimestampCache = new Map();
async function getBlockTimestampCached(blockNumber) {
    if (blockTimestampCache.has(blockNumber)) {
        return blockTimestampCache.get(blockNumber);
    }
    const ts = await getBlockTimestamp(blockNumber);
    blockTimestampCache.set(blockNumber, ts);
    if (blockTimestampCache.size > 1000) {
        const firstKey = blockTimestampCache.keys().next().value;
        blockTimestampCache.delete(firstKey);
    }
    return ts;
}
//# sourceMappingURL=blockScanner.js.map