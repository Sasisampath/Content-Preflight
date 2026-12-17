import type { ApprovedFact } from "../types";
import { type Span } from "../text";
import type { Claim, ScopeContext } from "./model";
export declare function formatMoney(amount: number, currency: string, like?: string): string;
interface Money extends Span {
    text: string;
    amount: number;
    currency: string;
}
export declare function findMoney(text: string): Money[];
/**
 * The amount a fact implies for a claim quoted per month or per year
 * (a yearly figure is twelve monthly ones). Whether the billing periods are
 * compatible is decided separately, before amounts are compared.
 */
export declare function amountFor(fact: ApprovedFact, per: "month" | "year" | undefined): number | null;
export declare function extractPrices(context: ScopeContext, asOf: string): Claim[];
export {};
