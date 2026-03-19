"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.initAlertServices = initAlertServices;
exports.sendTradeAlert = sendTradeAlert;
const node_telegram_bot_api_1 = __importDefault(require("node-telegram-bot-api"));
const twitter_api_v2_1 = require("twitter-api-v2");
const env_1 = require("../config/env");
const walletTracker_1 = require("./walletTracker");
let telegramBot = null;
let twitterClient = null;
function initAlertServices() {
    if (env_1.env.TELEGRAM_BOT_TOKEN && env_1.env.TELEGRAM_CHAT_ID) {
        telegramBot = new node_telegram_bot_api_1.default(env_1.env.TELEGRAM_BOT_TOKEN, { polling: false });
        console.log('[Alerts] Telegram bot initialized');
    }
    else {
        console.log('[Alerts] Telegram not configured, skipping');
    }
    if (env_1.env.TWITTER_API_KEY && env_1.env.TWITTER_API_SECRET &&
        env_1.env.TWITTER_ACCESS_TOKEN && env_1.env.TWITTER_ACCESS_SECRET) {
        twitterClient = new twitter_api_v2_1.TwitterApi({
            appKey: env_1.env.TWITTER_API_KEY,
            appSecret: env_1.env.TWITTER_API_SECRET,
            accessToken: env_1.env.TWITTER_ACCESS_TOKEN,
            accessSecret: env_1.env.TWITTER_ACCESS_SECRET,
        });
        console.log('[Alerts] Twitter client initialized');
    }
    else {
        console.log('[Alerts] Twitter not configured, skipping');
    }
}
async function sendTradeAlert(trade, wallet) {
    // Only alert for classified wallets (smart, degen, insider) — skip unknowns
    const isClassified = wallet && wallet.label !== 'unknown';
    if (!isClassified)
        return;
    const telegramMsg = formatTelegramMessage(trade, wallet);
    const twitterMsg = formatTwitterMessage(trade, wallet);
    if (telegramBot && env_1.env.TELEGRAM_CHAT_ID) {
        try {
            await telegramBot.sendMessage(env_1.env.TELEGRAM_CHAT_ID, telegramMsg, {
                parse_mode: 'HTML',
                disable_web_page_preview: true,
            });
        }
        catch (err) {
            console.error('[Alerts] Telegram send failed:', err.message);
        }
    }
    // Only tweet for smart money and insider trades
    const shouldTweet = wallet.label === 'smart' || wallet.label === 'insider';
    if (twitterClient && shouldTweet) {
        try {
            await twitterClient.v2.tweet(twitterMsg);
        }
        catch (err) {
            console.error('[Alerts] Twitter post failed:', err.message);
        }
    }
}
function formatTelegramMessage(trade, wallet) {
    const emoji = wallet ? (0, walletTracker_1.getWalletEmoji)(wallet.label) : '🐋';
    const label = wallet ? (0, walletTracker_1.formatWalletLabel)(wallet.label) : 'New Whale';
    const sideEmoji = trade.side === 'BUY' ? '🟢' : '🔴';
    const shortAddr = `${trade.maker.slice(0, 6)}...${trade.maker.slice(-4)}`;
    const polygonscanUrl = `https://polygonscan.com/address/${trade.maker}`;
    let msg = `${emoji} <b>${label}</b>\n\n`;
    msg += `${sideEmoji} <b>${trade.side}</b> $${formatNumber(trade.usdAmount)}\n`;
    if (trade.marketQuestion) {
        msg += `📊 ${trade.marketQuestion}\n`;
    }
    if (trade.outcome) {
        msg += `🎯 Outcome: <b>${trade.outcome}</b>\n`;
    }
    msg += `💰 Price: $${trade.pricePerShare.toFixed(3)}/share\n`;
    msg += `📦 Shares: ${formatNumber(trade.sharesAmount)}\n`;
    if (wallet && wallet.trade_count > 1) {
        msg += `\n📈 <b>Wallet Stats:</b>\n`;
        msg += `   Win Rate: ${(wallet.win_rate * 100).toFixed(1)}%\n`;
        msg += `   ROI: ${(wallet.roi * 100).toFixed(1)}%\n`;
        msg += `   Total Volume: $${formatNumber(wallet.total_volume)}\n`;
        msg += `   Trades: ${wallet.trade_count}\n`;
    }
    msg += `\n👛 <a href="${polygonscanUrl}">${shortAddr}</a>`;
    return msg;
}
function formatTwitterMessage(trade, wallet) {
    const emoji = wallet ? (0, walletTracker_1.getWalletEmoji)(wallet.label) : '🐋';
    const label = wallet ? (0, walletTracker_1.formatWalletLabel)(wallet.label) : 'Whale';
    const shortAddr = `${trade.maker.slice(0, 6)}...${trade.maker.slice(-4)}`;
    let msg = `${emoji} ${label} Alert\n\n`;
    msg += `${trade.side} $${formatNumber(trade.usdAmount)}`;
    if (trade.marketQuestion) {
        const question = trade.marketQuestion.length > 80
            ? trade.marketQuestion.slice(0, 77) + '...'
            : trade.marketQuestion;
        msg += ` on "${question}"`;
    }
    if (trade.outcome) {
        msg += `\nOutcome: ${trade.outcome}`;
    }
    if (wallet && wallet.win_rate > 0) {
        msg += `\n\nWin Rate: ${(wallet.win_rate * 100).toFixed(0)}% | ROI: ${(wallet.roi * 100).toFixed(0)}%`;
    }
    msg += `\n\n${shortAddr}`;
    msg += `\n\n#Polymarket #PolyWhale`;
    // Twitter has 280 char limit
    if (msg.length > 280) {
        msg = msg.slice(0, 277) + '...';
    }
    return msg;
}
function formatNumber(n) {
    if (n >= 1_000_000)
        return (n / 1_000_000).toFixed(2) + 'M';
    if (n >= 1_000)
        return (n / 1_000).toFixed(1) + 'K';
    return n.toFixed(2);
}
//# sourceMappingURL=alertService.js.map