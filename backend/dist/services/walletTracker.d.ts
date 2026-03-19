import { WalletRow } from '../db/supabase';
export declare function updateWalletStats(address: string, newTradeUsd: number): Promise<WalletRow>;
export declare function recalculateWalletFromTrades(address: string): Promise<WalletRow>;
export declare function getWalletEmoji(label: WalletRow['label']): string;
export declare function formatWalletLabel(label: WalletRow['label']): string;
//# sourceMappingURL=walletTracker.d.ts.map