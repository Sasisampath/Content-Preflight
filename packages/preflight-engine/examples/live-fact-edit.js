// The key journey: a reviewer changes an approved fact, and the UI shows
// which content is affected, straight away.
//
//   node examples/live-fact-edit.js        (after `npm run build`)
import { getDemoWorkspace, scan, DEMO_AS_OF } from "../dist/preflight-engine.js";

const { documents, approvedFacts } = await getDemoWorkspace();
const before = await scan({ documents, approvedFacts, asOf: DEMO_AS_OF });

// Facts are plain objects. Replace the one that changed; keep its id.
const target = approvedFacts.find((fact) => fact.category === "pricing" && fact.scope.plan === "Growth" && fact.scope.billingPeriod === "monthly" && fact.scope.currency === "USD" && !fact.effectiveUntil);
const edited = approvedFacts.map((fact) => (fact.id === target.id ? { ...fact, value: 57 } : fact));

const after = await scan({ documents, approvedFacts: edited, asOf: DEMO_AS_OF });

// Finding ids do not depend on the fact's value or on the status, so the two scans line up by id.
const was = new Map(before.findings.map((finding) => [finding.id, finding.status]));
const name = (id) => documents.find((document) => document.id === id).name;
for (const finding of after.findings) {
  if (was.get(finding.id) === finding.status) continue;
  console.log(`${name(finding.documentId)}: ${was.get(finding.id)} -> ${finding.status}`);
  console.log(`   "${finding.excerpt}"`);
  console.log(`   fix: "${finding.proposedCorrection}"`);
}
console.log(`re-scan took ${after.summary.durationMs} ms`);
