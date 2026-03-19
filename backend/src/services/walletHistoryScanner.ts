import { ethers } from 'ethers';
import { env } from '../config/env';
import {
  EXCHANGE_ADDRESSES,
  ORDER_FILLED_TOPIC,
  ORDER_FILLED_IFACE,
  USDC_DECIMALS,
} from '../config/contracts';
import { getWallet, upsertWallet, insertTrade, WalletRow } from '../db/supabase';
import { resolveMarket } from './marketMapper';

let provider: ethers.JsonRpcProvider;

function getProvider(): ethers.JsonRpcProvider {
  if (!provider) {
    provider = new ethers.JsonRpcProvider(env.ALCHEMY_RPC_URL);
  }
  return provider;
}

const scannedWallets = new Set<string>();

const INITIAL_BLOCK_RANGE = 50_000;
const MIN_BLOCK_RANGE = 2_000;
const LOOKBACK_BLOCKS = 15_700_000;
const POLYGON_BLOCK_TIME_SEC = 2.1;

const MAX_TRADES_PER_WALLET = 15_000;
const MIN_TRADE_USD_HISTORY = 500;
const MAX_TOKEN_IDS_TO_RESOLVE = 500;
const MIN_RESOLVED_FOR_LABEL = 5;

function estimateTimestamp(blockNumber: number, currentBlock: number): string {
  const blockDiff = currentBlock - blockNumber;
  const secondsAgo = blockDiff * POLYGON_BLOCK_TIME_SEC;
  const ts = new Date(Date.now() - secondsAgo * 1000);
  return ts.toISOString();
}

interface RawHistoricalTrade {
  orderHash: string;
  txHash: string;
  blockNumber: number;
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

export async function scanWalletHistory(walletAddress: string): Promise<{
  totalTrades: number;
  resolved: number;
}> {
  const addr = walletAddress.toLowerCase();

  if (scannedWallets.has(addr)) {
    return { totalTrades: 0, resolved: 0 };
  }

  const existing = await getWallet(addr);
  if (existing && existing.trade_count >= 10 && (existing.wins + existing.losses) >= MIN_RESOLVED_FOR_LABEL) {
    scannedWallets.add(addr);
    return { totalTrades: existing.trade_count, resolved: existing.wins + existing.losses };
  }

  console.log(`[HistoryScanner] Scanning full history for wallet ${addr}`);
  scannedWallets.add(addr);

  const p = getProvider();
  const currentBlock = await p.getBlockNumber();
  const startBlock = Math.max(0, currentBlock - LOOKBACK_BLOCKS);
  const makerTopic = ethers.zeroPadValue(addr, 32);

  // Phase 1: Fetch and decode trades in memory
  const trades: RawHistoricalTrade[] = [];
  const uniqueTokenIds = new Set<string>();
  let hitCap = false;

  for (const contractAddress of EXCHANGE_ADDRESSES) {
    if (hitCap) break;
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
          topics: [ORDER_FILLED_TOPIC, null, makerTopic],
          fromBlock,
          toBlock,
        });

        for (const log of logs) {
          if (trades.length >= MAX_TRADES_PER_WALLET) break;
          const trade = decodeTrade(log, contractAddress);
          if (trade && trade.usdAmount >= MIN_TRADE_USD_HISTORY) {
            trades.push(trade);
            uniqueTokenIds.add(trade.tokenId);
          }
        }

        fromBlock = toBlock + 1;
        currentRange = Math.min(currentRange * 2, INITIAL_BLOCK_RANGE);
        await sleep(20);
      } catch (err: any) {
        const msg = err.message ?? '';
        if (msg.includes('timeout') || msg.includes('Log response size exceeded') ||
            msg.includes('query returned more than') || msg.includes('Query timeout')) {
          if (currentRange <= MIN_BLOCK_RANGE) {
            console.warn(`[HistoryScanner] Chunk at min range still too large, skipping [${fromBlock}-${toBlock}]`);
            fromBlock = toBlock + 1;
            currentRange = MIN_BLOCK_RANGE;
          } else {
            currentRange = Math.max(Math.floor(currentRange / 2), MIN_BLOCK_RANGE);
          }
        } else {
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
  const tokenToMarket = new Map<string, {
    id: string;
    outcomes: string[];
    token_ids: string[];
    resolved: boolean;
    winning_outcome?: string | null;
  }>();

  const tokenIdsToResolve = [...uniqueTokenIds].slice(0, MAX_TOKEN_IDS_TO_RESOLVE);
  for (const tokenId of tokenIdsToResolve) {
    try {
      const market = await resolveMarket(tokenId);
      if (market) {
        tokenToMarket.set(tokenId, {
          id: market.id,
          outcomes: market.outcomes,
          token_ids: market.token_ids,
          resolved: market.resolved,
          winning_outcome: market.winning_outcome,
        });
      }
    } catch {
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
  const whaleTrades: Array<RawHistoricalTrade & { market: typeof tokenToMarket extends Map<string, infer V> ? V : never; outcome?: string; result: 'WIN' | 'LOSS' | 'PENDING' }> = [];

  for (const trade of trades) {
    totalVolume += trade.usdAmount;
    const market = tokenToMarket.get(trade.tokenId);
    let outcome: string | undefined;
    let result: 'WIN' | 'LOSS' | 'PENDING' = 'PENDING';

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
    } else if (result === 'LOSS') {
      losses++;
      totalProfit -= trade.usdAmount;
    } else {
      pending++;
    }

    // Only store whale trades (>= $5K) in the DB for the live feed
    if (trade.usdAmount >= env.MIN_TRADE_USD) {
      whaleTrades.push({ ...trade, market: market!, outcome, result });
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
  const wallet: WalletRow = {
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

  await upsertWallet(wallet);

  // Phase 5: Only store whale trades in the DB (for dashboard feed + future resolution)
  let storedWhale = 0;
  for (const wt of whaleTrades) {
    try {
      await insertTrade({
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
    } catch {
      // duplicates silently ignored
    }
  }

  console.log(
    `[HistoryScanner] Wallet ${addr}: ` +
    `${trades.length} trades analyzed, ${resolved} resolved, ${storedWhale} whale trades stored. ` +
    `Label: ${wallet.label}, Win Rate: ${(wallet.win_rate * 100).toFixed(1)}%, ` +
    `ROI: ${(wallet.roi * 100).toFixed(1)}%`
  );

  return { totalTrades: trades.length, resolved };
}

function classifyWallet(
  winRate: number,
  roi: number,
  resolvedTrades: number,
  avgBetSize: number,
  earlyMoverCount: number,
): WalletRow['label'] {
  if (resolvedTrades < MIN_RESOLVED_FOR_LABEL) return 'unknown';
  if (winRate >= 0.80 && avgBetSize > 10000 && earlyMoverCount >= 3) return 'insider';
  if (winRate >= 0.65 && roi > 0) return 'smart';
  if (winRate < 0.40) return 'degen';
  return 'unknown';
}

function computeScore(winRate: number, roi: number): number {
  const normalizedROI = Math.max(-1, Math.min(1, roi));
  return (winRate * 0.6) + (((normalizedROI + 1) / 2) * 0.4);
}

function decodeTrade(log: ethers.Log, contractAddress: string): RawHistoricalTrade | null {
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

    const isBuy = makerAssetId === 0n;
    const usdcRaw = isBuy ? makerAmountFilled : takerAmountFilled;
    const sharesRaw = isBuy ? takerAmountFilled : makerAmountFilled;
    const tokenId = isBuy ? takerAssetId.toString() : makerAssetId.toString();

    const usdAmount = Number(usdcRaw) / Math.pow(10, USDC_DECIMALS);
    const sharesAmount = Number(sharesRaw) / Math.pow(10, USDC_DECIMALS);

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
      fee: Number(fee) / Math.pow(10, USDC_DECIMALS),
    };
  } catch {
    return null;
  }
}

export function isWalletScanned(address: string): boolean {
  return scannedWallets.has(address.toLowerCase());
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
