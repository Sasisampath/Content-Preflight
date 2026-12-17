import type { PreflightDocument, VerificationResult, VerifyAnswerInput } from "./types";
/**
 * Answer a question from the approved facts, and say whether the uploaded
 * content agrees.
 *
 * Rule-based: the question is matched against fixed patterns and the names in
 * the approved facts. An answer is only "verified" when an excerpt that is
 * literally present in a supplied document states it, and no document
 * contradicts it. Every citation is re-checked against the document text
 * before it is returned; nothing is quoted that is not there.
 */
export declare function verifyAnswer(input: VerifyAnswerInput): Promise<VerificationResult>;
/**
 * Check a draft answer (for example from a language model) before showing it.
 * The draft passes only when the engine can verify the question itself and
 * every price, date and number in the draft appears in the verified answer.
 */
export declare function checkDraftAnswer(input: VerifyAnswerInput & {
    draft: string;
}): Promise<{
    supported: boolean;
    problems: string[];
    verification: VerificationResult;
}>;
export type { PreflightDocument };
