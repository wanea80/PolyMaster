"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.POLYMARKET_GAMMA_URL = exports.POLYMARKET_CLOB_URL = exports.ORDER_FILLED_TOPIC = exports.ORDER_FILLED_IFACE = exports.ORDER_FILLED_ABI = exports.USDC_DECIMALS = exports.EXCHANGE_ADDRESSES = exports.CONTRACTS = exports.POLYGON_CHAIN_ID = void 0;
const ethers_1 = require("ethers");
exports.POLYGON_CHAIN_ID = 137;
exports.CONTRACTS = {
    CTF_EXCHANGE: '0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E',
    NEG_RISK_CTF_EXCHANGE: '0xC5d563A36AE78145C45a50134d48A1215220f80a',
    USDC_E: '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174',
    CONDITIONAL_TOKENS: '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045',
};
exports.EXCHANGE_ADDRESSES = [
    exports.CONTRACTS.CTF_EXCHANGE,
    exports.CONTRACTS.NEG_RISK_CTF_EXCHANGE,
];
exports.USDC_DECIMALS = 6;
exports.ORDER_FILLED_ABI = [
    'event OrderFilled(bytes32 indexed orderHash, address indexed maker, address indexed taker, uint256 makerAssetId, uint256 takerAssetId, uint256 makerAmountFilled, uint256 takerAmountFilled, uint256 fee)',
];
exports.ORDER_FILLED_IFACE = new ethers_1.ethers.Interface(exports.ORDER_FILLED_ABI);
exports.ORDER_FILLED_TOPIC = ethers_1.ethers.id('OrderFilled(bytes32,address,address,uint256,uint256,uint256,uint256,uint256)');
exports.POLYMARKET_CLOB_URL = 'https://clob.polymarket.com';
exports.POLYMARKET_GAMMA_URL = 'https://gamma-api.polymarket.com';
//# sourceMappingURL=contracts.js.map