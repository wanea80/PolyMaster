import { ethers } from 'ethers';

export const POLYGON_CHAIN_ID = 137;

export const CONTRACTS = {
  CTF_EXCHANGE: '0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E',
  NEG_RISK_CTF_EXCHANGE: '0xC5d563A36AE78145C45a50134d48A1215220f80a',
  USDC_E: '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174',
  CONDITIONAL_TOKENS: '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045',
} as const;

export const EXCHANGE_ADDRESSES = [
  CONTRACTS.CTF_EXCHANGE,
  CONTRACTS.NEG_RISK_CTF_EXCHANGE,
];

export const USDC_DECIMALS = 6;

export const ORDER_FILLED_ABI = [
  'event OrderFilled(bytes32 indexed orderHash, address indexed maker, address indexed taker, uint256 makerAssetId, uint256 takerAssetId, uint256 makerAmountFilled, uint256 takerAmountFilled, uint256 fee)',
];

export const ORDER_FILLED_IFACE = new ethers.Interface(ORDER_FILLED_ABI);

export const ORDER_FILLED_TOPIC = ethers.id(
  'OrderFilled(bytes32,address,address,uint256,uint256,uint256,uint256,uint256)'
);

export const POLYMARKET_CLOB_URL = 'https://clob.polymarket.com';
export const POLYMARKET_GAMMA_URL = 'https://gamma-api.polymarket.com';
