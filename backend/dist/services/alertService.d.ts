import { WalletRow } from '../db/supabase';
import { ProcessedTrade } from './tradeProcessor';
export declare function initAlertServices(): void;
export declare function sendTradeAlert(trade: ProcessedTrade, wallet: WalletRow | null): Promise<void>;
//# sourceMappingURL=alertService.d.ts.map