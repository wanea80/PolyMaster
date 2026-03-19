import TelegramBot from 'node-telegram-bot-api';
import { TwitterApi } from 'twitter-api-v2';
import { env } from '../config/env';
import { WalletRow } from '../db/supabase';
import { ProcessedTrade } from './tradeProcessor';
import { getWalletEmoji, formatWalletLabel } from './walletTracker';

let telegramBot: TelegramBot | null = null;
let twitterClient: TwitterApi | null = null;

export function initAlertServices(): void {
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    telegramBot = new TelegramBot(env.TELEGRAM_BOT_TOKEN, { polling: false });
    console.log('[Alerts] Telegram bot initialized');
  } else {
    console.log('[Alerts] Telegram not configured, skipping');
  }

  if (env.TWITTER_API_KEY && env.TWITTER_API_SECRET &&
      env.TWITTER_ACCESS_TOKEN && env.TWITTER_ACCESS_SECRET) {
    twitterClient = new TwitterApi({
      appKey: env.TWITTER_API_KEY,
      appSecret: env.TWITTER_API_SECRET,
      accessToken: env.TWITTER_ACCESS_TOKEN,
      accessSecret: env.TWITTER_ACCESS_SECRET,
    });
    console.log('[Alerts] Twitter client initialized');
  } else {
    console.log('[Alerts] Twitter not configured, skipping');
  }
}

export async function sendTradeAlert(
  trade: ProcessedTrade,
  wallet: WalletRow | null,
): Promise<void> {
  // Only alert for classified wallets (smart, degen, insider) — skip unknowns
  const isClassified = wallet && wallet.label !== 'unknown';
  if (!isClassified) return;

  const telegramMsg = formatTelegramMessage(trade, wallet);
  const twitterMsg = formatTwitterMessage(trade, wallet);

  if (telegramBot && env.TELEGRAM_CHAT_ID) {
    try {
      await telegramBot.sendMessage(env.TELEGRAM_CHAT_ID, telegramMsg, {
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
    } catch (err: any) {
      console.error('[Alerts] Telegram send failed:', err.message);
    }
  }

  // Only tweet for smart money and insider trades
  const shouldTweet = wallet.label === 'smart' || wallet.label === 'insider';
  if (twitterClient && shouldTweet) {
    try {
      await twitterClient.v2.tweet(twitterMsg);
    } catch (err: any) {
      console.error('[Alerts] Twitter post failed:', err.message);
    }
  }
}

function formatTelegramMessage(trade: ProcessedTrade, wallet: WalletRow | null): string {
  const emoji = wallet ? getWalletEmoji(wallet.label) : '🐋';
  const label = wallet ? formatWalletLabel(wallet.label) : 'New Whale';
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

function formatTwitterMessage(trade: ProcessedTrade, wallet: WalletRow | null): string {
  const emoji = wallet ? getWalletEmoji(wallet.label) : '🐋';
  const label = wallet ? formatWalletLabel(wallet.label) : 'Whale';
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

function formatNumber(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toFixed(2);
}
