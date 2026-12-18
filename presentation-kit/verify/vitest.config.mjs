// Run from packages/preflight-engine (see README): the engine's own vitest is used.
export default { test: { include: ["**/kit.test.ts"], testTimeout: 60000, globals: true, cache: false } };
