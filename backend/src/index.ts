import { env } from './config/env';
import { scanBlocks, getCurrentBlockNumber } from './services/blockScanner';
import { processNewTrades } from './services/tradeProcessor';
import { runMarketResolutionCheck } from './services/marketResolution';
import { runInsiderDetectionCheck } from './services/insiderDetection';
import { initAlertServices } from './services/alertService';

let isShuttingDown = false;

async function main(): Promise<void> {
  console.log('=== PolyWhale - Polymarket On-Chain Whale Intelligence ===');
  console.log(`Poll interval: ${env.POLL_INTERVAL_MS}ms`);
  console.log(`Min trade size: $${env.MIN_TRADE_USD}`);

  initAlertServices();

  const currentBlock = await getCurrentBlockNumber();
  console.log(`Current Polygon block: ${currentBlock}`);
  console.log('Starting scanner loop...\n');

  // Main scanning loop
  runScannerLoop();

  // Background jobs
  runBackgroundJobs();
}

async function runScannerLoop(): Promise<void> {
  while (!isShuttingDown) {
    try {
      const trades = await scanBlocks(env.MIN_TRADE_USD);

      if (trades.length > 0) {
        await processNewTrades(trades);
      }
    } catch (err: any) {
      console.error('[Scanner] Error in scan loop:', err.message);
    }

    await sleep(env.POLL_INTERVAL_MS);
  }
}

async function runBackgroundJobs(): Promise<void> {
  // Market resolution check: every 5 minutes (balanced between speed and DB IO)
  const RESOLUTION_INTERVAL = 5 * 60 * 1000;
  // Insider detection check: every 2 minutes
  const INSIDER_INTERVAL = 2 * 60 * 1000;

  let lastResolutionCheck = 0;
  let lastInsiderCheck = 0;

  while (!isShuttingDown) {
    const now = Date.now();

    if (now - lastResolutionCheck >= RESOLUTION_INTERVAL) {
      try {
        await runMarketResolutionCheck();
      } catch (err: any) {
        console.error('[Background] Market resolution error:', err.message);
      }
      lastResolutionCheck = now;
    }

    if (now - lastInsiderCheck >= INSIDER_INTERVAL) {
      try {
        await runInsiderDetectionCheck();
      } catch (err: any) {
        console.error('[Background] Insider detection error:', err.message);
      }
      lastInsiderCheck = now;
    }

    await sleep(30_000);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n[PolyWhale] Shutting down gracefully...');
  isShuttingDown = true;
  setTimeout(() => process.exit(0), 2000);
});

process.on('SIGTERM', () => {
  console.log('\n[PolyWhale] Received SIGTERM, shutting down...');
  isShuttingDown = true;
  setTimeout(() => process.exit(0), 2000);
});

main().catch(err => {
  console.error('[PolyWhale] Fatal error:', err);
  process.exit(1);
});
