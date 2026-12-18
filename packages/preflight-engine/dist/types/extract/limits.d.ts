import type { Claim, ScopeContext } from "./model";
/** "guest passes" → "guest pass", "vehicles" → "vehicle". */
export declare function singular(phrase: string): string;
export declare function plural(phrase: string): string;
export declare function formatLimit(value: number | string, unitKind: string, like?: string): string;
export declare function extractLimits(context: ScopeContext): Claim[];
