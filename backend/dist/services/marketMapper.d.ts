import { MarketRow } from '../db/supabase';
export declare function resolveMarket(tokenId: string): Promise<(MarketRow & {
    id: string;
}) | null>;
export declare function refreshMarketPrices(tokenId: string): Promise<number | null>;
export declare function checkMarketResolution(conditionId: string): Promise<{
    resolved: boolean;
    winningOutcome?: string;
} | null>;
//# sourceMappingURL=marketMapper.d.ts.map