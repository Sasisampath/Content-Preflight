/**
 * Content Preflight engine: public entry point.
 *
 * The five functions of the shared integration contract come first; the rest
 * are optional helpers.
 */
export { ingest } from "./ingest";
export { scan, ENGINE_VERSION } from "./scan";
export { applyFix, applyFixAndRescan, exportDocument, exportCorrections, type ExportedFile } from "./fix";
export { verifyAnswer, checkDraftAnswer } from "./verify";
export { getDemoWorkspace, getDemoFiles, DEMO_AS_OF, DEMO_AUTHORITATIVE_FILE, getPosterWorkspace, getPosterFiles, POSTER_AS_OF, POSTER_AUTHORITATIVE_FILE } from "./demo";

export { extractApprovedFacts, createFact, factId, evidenceSupports } from "./facts";
export { describeFact } from "./compare";
export * from "./types";
