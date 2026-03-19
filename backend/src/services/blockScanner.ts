import { ethers } from 'ethers';
import { env } from '../config/env';
import {
  EXCHANGE_ADDRESSES,
  ORDER_FILLED_TOPIC,
  ORDER_FILLED_IFACE,
  USDC_DECIMALS,
} from '../config/contracts';
import { getLastBlock, setLastBlock } from '../db/supabase';

export interface DecodedTrade {
  orderHash: string;
  txHash: string;
  blockNumber: number;
  timestamp: number;
  contractAddress: string;
  maker: string;
  taker: string;
  side: 'BUY' | 'SELL';
  tokenId: string;
  usdAmount: number;
  sharesAmount: number;
  pricePerShare: number;
  fee: number;
}

let provider: ethers.JsonRpcProvider;

function getProvider(): ethers.JsonRpcProvider {
  if (!provider) {
    provider = new ethers.JsonRpcProvider(env.ALCHEMY_RPC_URL);
  }
  return provider;
}

export async function getCurrentBlockNumber(): Promise<number> {
  return getProvider().getBlockNumber();
}

export async function scanBlocks(minUsdFilter: number = 0): Promise<DecodedTrade[]> {
  const p = getProvider();
  const currentBlock = await p.getBlockNumber();
  const whaleTrades: DecodedTrade[] = [];
  let totalEventCount = 0;

  for (const contractAddress of EXCHANGE_ADDRESSES) {
    const lastBlock = await getLastBlock(contractAddress);
    const fromBlock = lastBlock === 0 ? currentBlock - 100 : lastBlock + 1;

    if (fromBlock > currentBlock) continue;

    const MAX_RANGE = 500;
    let start = fromBlock;

    while (start <= currentBlock) {
      const end = Math.min(start + MAX_RANGE - 1, currentBlock);

      try {
        const logs = await p.getLogs({
          address: contractAddress,
          topics: [ORDER_FILLED_TOPIC],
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
      } catch (err: any) {
        console.error(`Error fetching logs for ${contractAddress} [${start}-${end}]:`, err.message);
        break;
      }

      start = end + 1;
    }

    await setLastBlock(contractAddress, currentBlock);
  }

  if (totalEventCount > 0) {
    console.log(`[Scanner] Found ${totalEventCount} OrderFilled events, kept ${whaleTrades.length} whale trades`);
  }

  return whaleTrades;
}

function decodeOrderFilledLog(log: ethers.Log, contractAddress: string): DecodedTrade | null {
  try {
    const parsed = ORDER_FILLED_IFACE.parseLog({
      topics: log.topics as string[],
      data: log.data,
    });
    if (!parsed) return null;

    const orderHash = parsed.args[0] as string;
    const maker = (parsed.args[1] as string).toLowerCase();
    const taker = (parsed.args[2] as string).toLowerCase();
    const makerAssetId = parsed.args[3] as bigint;
    const takerAssetId = parsed.args[4] as bigint;
    const makerAmountFilled = parsed.args[5] as bigint;
    const takerAmountFilled = parsed.args[6] as bigint;
    const fee = parsed.args[7] as bigint;

    // makerAssetId == 0 means maker is paying USDC (BUY)
    // takerAssetId == 0 means taker is paying USDC (SELL from maker perspective)
    const isBuy = makerAssetId === 0n;
    const side: 'BUY' | 'SELL' = isBuy ? 'BUY' : 'SELL';

    const usdcRaw = isBuy ? makerAmountFilled : takerAmountFilled;
    const sharesRaw = isBuy ? takerAmountFilled : makerAmountFilled;
    const tokenId = isBuy ? takerAssetId.toString() : makerAssetId.toString();

    const usdAmount = Number(usdcRaw) / Math.pow(10, USDC_DECIMALS);
    // Outcome tokens also use 6 decimals on Polymarket
    const sharesAmount = Number(sharesRaw) / Math.pow(10, USDC_DECIMALS);
    const feeUsd = Number(fee) / Math.pow(10, USDC_DECIMALS);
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
  } catch (err: any) {
    console.error('Failed to decode OrderFilled log:', err.message);
    return null;
  }
}

export async function getBlockTimestamp(blockNumber: number): Promise<number> {
  const block = await getProvider().getBlock(blockNumber);
  return block?.timestamp ?? Math.floor(Date.now() / 1000);
}

const blockTimestampCache = new Map<number, number>();

export async function getBlockTimestampCached(blockNumber: number): Promise<number> {
  if (blockTimestampCache.has(blockNumber)) {
    return blockTimestampCache.get(blockNumber)!;
  }
  const ts = await getBlockTimestamp(blockNumber);
  blockTimestampCache.set(blockNumber, ts);
  if (blockTimestampCache.size > 1000) {
    const firstKey = blockTimestampCache.keys().next().value!;
    blockTimestampCache.delete(firstKey);
  }
  return ts;
}
