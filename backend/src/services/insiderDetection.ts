import {
  getUncheckedSnapshots,
  updatePriceSnapshot,
  getWallet,
  upsertWallet,
} from '../db/supabase';
import { refreshMarketPrices } from './marketMapper';
import { recalculateWalletFromTrades } from './walletTracker';

// A price move of >5% in the direction of the trade within 5 min is suspicious
const EARLY_MOVER_THRESHOLD_5MIN = 0.05;
// >10% move within 30 min is strong signal
const EARLY_MOVER_THRESHOLD_30MIN = 0.10;

export async function runInsiderDetectionCheck(): Promise<void> {
  await check5MinSnapshots();
  await check30MinSnapshots();
}

async function check5MinSnapshots(): Promise<void> {
  const unchecked = await getUncheckedSnapshots('checked_5min');

  // Only check snapshots that are at least 5 minutes old
  const now = Date.now();
  const ready = unchecked.filter(s => {
    const created = new Date(s.created_at).getTime();
    return (now - created) >= 5 * 60 * 1000;
  });

  if (ready.length === 0) return;

  console.log(`[InsiderDetection] Checking ${ready.length} snapshots for 5-min price movement`);

  for (const snap of ready) {
    try {
      const currentPrice = await refreshMarketPrices(snap.token_id);
      if (currentPrice === null) {
        await updatePriceSnapshot(snap.id, { checked_5min: true });
        continue;
      }

      const priceChange = currentPrice - snap.price_at_trade;
      const priceChangePct = snap.price_at_trade > 0
        ? priceChange / snap.price_at_trade
        : 0;

      await updatePriceSnapshot(snap.id, {
        price_after_5min: currentPrice,
        price_change_5min: priceChangePct,
        checked_5min: true,
      });

      // Check if this is an early mover pattern
      const trade = snap.trades;
      if (trade && Math.abs(priceChangePct) >= EARLY_MOVER_THRESHOLD_5MIN) {
        const isBullishMove = priceChange > 0;
        const tradedBullish = trade.side === 'BUY';

        // If the trade direction matches the price movement, this is suspicious
        if (isBullishMove === tradedBullish) {
          await incrementEarlyMoverCount(trade.maker);
          console.log(
            `[InsiderDetection] Early mover detected: ${trade.maker} ` +
            `(${trade.side}, price moved ${(priceChangePct * 100).toFixed(1)}% in 5min)`
          );
        }
      }
    } catch (err: any) {
      console.error(`[InsiderDetection] Error checking snapshot ${snap.id}:`, err.message);
    }

    await sleep(200);
  }
}

async function check30MinSnapshots(): Promise<void> {
  const unchecked = await getUncheckedSnapshots('checked_30min');

  const now = Date.now();
  const ready = unchecked.filter(s => {
    const created = new Date(s.created_at).getTime();
    return (now - created) >= 30 * 60 * 1000;
  });

  if (ready.length === 0) return;

  console.log(`[InsiderDetection] Checking ${ready.length} snapshots for 30-min price movement`);

  for (const snap of ready) {
    try {
      const currentPrice = await refreshMarketPrices(snap.token_id);
      if (currentPrice === null) {
        await updatePriceSnapshot(snap.id, { checked_30min: true });
        continue;
      }

      const priceChange = currentPrice - snap.price_at_trade;
      const priceChangePct = snap.price_at_trade > 0
        ? priceChange / snap.price_at_trade
        : 0;

      await updatePriceSnapshot(snap.id, {
        price_after_30min: currentPrice,
        price_change_30min: priceChangePct,
        checked_30min: true,
      });

      const trade = snap.trades;
      if (trade && Math.abs(priceChangePct) >= EARLY_MOVER_THRESHOLD_30MIN) {
        const isBullishMove = priceChange > 0;
        const tradedBullish = trade.side === 'BUY';

        if (isBullishMove === tradedBullish) {
          await incrementEarlyMoverCount(trade.maker);
          console.log(
            `[InsiderDetection] Strong early mover: ${trade.maker} ` +
            `(${trade.side}, price moved ${(priceChangePct * 100).toFixed(1)}% in 30min)`
          );
        }
      }
    } catch (err: any) {
      console.error(`[InsiderDetection] Error checking 30min snapshot ${snap.id}:`, err.message);
    }

    await sleep(200);
  }
}

async function incrementEarlyMoverCount(walletAddress: string): Promise<void> {
  const wallet = await getWallet(walletAddress);
  if (!wallet) return;

  const newCount = (wallet.early_mover_count ?? 0) + 1;
  await upsertWallet({
    ...wallet,
    early_mover_count: newCount,
  });

  // Reclassify wallet if early mover count is significant
  if (newCount >= 3) {
    await recalculateWalletFromTrades(walletAddress);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
