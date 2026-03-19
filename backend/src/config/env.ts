import dotenv from 'dotenv';
dotenv.config();

function required(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing required env var: ${key}`);
  return val;
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export const env = {
  ALCHEMY_RPC_URL: required('ALCHEMY_RPC_URL'),
  SUPABASE_URL: required('SUPABASE_URL'),
  SUPABASE_SERVICE_KEY: required('SUPABASE_SERVICE_KEY'),

  TELEGRAM_BOT_TOKEN: optional('TELEGRAM_BOT_TOKEN', ''),
  TELEGRAM_CHAT_ID: optional('TELEGRAM_CHAT_ID', ''),

  TWITTER_API_KEY: optional('TWITTER_API_KEY', ''),
  TWITTER_API_SECRET: optional('TWITTER_API_SECRET', ''),
  TWITTER_ACCESS_TOKEN: optional('TWITTER_ACCESS_TOKEN', ''),
  TWITTER_ACCESS_SECRET: optional('TWITTER_ACCESS_SECRET', ''),

  POLL_INTERVAL_MS: parseInt(optional('POLL_INTERVAL_MS', '12000'), 10),
  MIN_TRADE_USD: parseFloat(optional('MIN_TRADE_USD', '5000')),
};
