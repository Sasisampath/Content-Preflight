import type { Claim, ScopeContext } from "./model";
/** Durations are compared in hours, kept separate for business time and clock time. */
export declare function normaliseDuration(amount: number, unit: string, business: boolean): {
    value: number;
    unit: string;
};
export declare function formatDuration(value: number, unit: string): string;
export declare function extractSupport(context: ScopeContext): Claim[];
