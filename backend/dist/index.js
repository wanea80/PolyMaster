"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const env_1 = require("./config/env");
const blockScanner_1 = require("./services/blockScanner");
const tradeProcessor_1 = require("./services/tradeProcessor");
const marketResolution_1 = require("./services/marketResolution");
const insiderDetection_1 = require("./services/insiderDetection");
const alertService_1 = require("./services/alertService");
let isShuttingDown = false;
async function main() {
    console.log('=== PolyWhale - Polymarket On-Chain Whale Intelligence ===');
    console.log(`Poll interval: ${env_1.env.POLL_INTERVAL_MS}ms`);
    console.log(`Min trade size: $${env_1.env.MIN_TRADE_USD}`);
    (0, alertService_1.initAlertServices)();
    const currentBlock = await (0, blockScanner_1.getCurrentBlockNumber)();
    console.log(`Current Polygon block: ${currentBlock}`);
    console.log('Starting scanner loop...\n');
    // Main scanning loop
    runScannerLoop();
    // Background jobs
    runBackgroundJobs();
}
async function runScannerLoop() {
    while (!isShuttingDown) {
        try {
            const trades = await (0, blockScanner_1.scanBlocks)(env_1.env.MIN_TRADE_USD);
            if (trades.length > 0) {
                await (0, tradeProcessor_1.processNewTrades)(trades);
            }
        }
        catch (err) {
            console.error('[Scanner] Error in scan loop:', err.message);
        }
        await sleep(env_1.env.POLL_INTERVAL_MS);
    }
}
async function runBackgroundJobs() {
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
                await (0, marketResolution_1.runMarketResolutionCheck)();
            }
            catch (err) {
                console.error('[Background] Market resolution error:', err.message);
            }
            lastResolutionCheck = now;
        }
        if (now - lastInsiderCheck >= INSIDER_INTERVAL) {
            try {
                await (0, insiderDetection_1.runInsiderDetectionCheck)();
            }
            catch (err) {
                console.error('[Background] Insider detection error:', err.message);
            }
            lastInsiderCheck = now;
        }
        await sleep(30_000);
    }
}
function sleep(ms) {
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
//# sourceMappingURL=index.js.map