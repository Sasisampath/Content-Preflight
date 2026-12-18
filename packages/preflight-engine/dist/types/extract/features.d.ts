import type { Claim, FeatureEntry, Lexicon, ScopeContext } from "./model";
/** In draft mode, learn feature names from sentences such as "X is available on …". */
export declare function discoverFeature(text: string, lexicon: Lexicon): FeatureEntry | null;
export declare function extractFeatures(context: ScopeContext, lexicon: Lexicon, previousFeature: FeatureEntry | null): {
    claims: Claim[];
    feature: FeatureEntry | null;
};
