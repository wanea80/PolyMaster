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
export declare function getCurrentBlockNumber(): Promise<number>;
export declare function scanBlocks(minUsdFilter?: number): Promise<DecodedTrade[]>;
export declare function getBlockTimestamp(blockNumber: number): Promise<number>;
export declare function getBlockTimestampCached(blockNumber: number): Promise<number>;
//# sourceMappingURL=blockScanner.d.ts.map