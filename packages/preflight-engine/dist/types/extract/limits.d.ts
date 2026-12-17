import type { Claim, ScopeContext } from "./model";
export declare function formatLimit(value: number | string, unitKind: string, like?: string): string;
export declare function extractLimits(context: ScopeContext): Claim[];
