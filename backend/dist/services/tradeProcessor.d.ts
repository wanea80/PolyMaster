import { DecodedTrade } from './blockScanner';
export interface ProcessedTrade extends DecodedTrade {
    marketId?: string;
    marketQuestion?: string;
    outcome?: string;
}
export declare function processNewTrades(whaleTrades: DecodedTrade[]): Promise<ProcessedTrade[]>;
//# sourceMappingURL=tradeProcessor.d.ts.map