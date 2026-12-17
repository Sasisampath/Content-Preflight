import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { scan } from "../src";
import { AS_OF, workspace } from "./helpers";

const { cases } = JSON.parse(readFileSync(new URL("./variants.json", import.meta.url), "utf8")) as {
  cases: Array<{ id: number; text: string; expect: string[] }>;
};

/**
 * Cases the engine is known to get wrong. They stay in the dataset and in the
 * reported accuracy; listing them here only stops them failing the build.
 * See "Known limitations" in the README.
 */
const KNOWN_FAILURES = new Set<number>(JSON.parse(process.env.PREFLIGHT_KNOWN_FAILURES ?? "null") ?? [18, 22, 40]);

test("phrasing variants: measured accuracy", async () => {
  const rows: Array<{ id: number; text: string; expected: string[]; got: string[]; pass: boolean }> = [];
  for (const entry of cases) {
    const { documents, facts, doc } = await workspace(`Acme Desk product notes\n\n${entry.text}\n`, `variant-${entry.id}.txt`);
    const result = await scan({ documents, approvedFacts: facts, asOf: AS_OF });
    const got = result.findings.filter((finding) => finding.documentId === doc.id).map((finding) => finding.status);
    rows.push({ id: entry.id, text: entry.text, expected: entry.expect, got, pass: JSON.stringify(got) === JSON.stringify(entry.expect) });
  }
  const failed = rows.filter((row) => !row.pass);
  const report = { dataset: "tests/variants.json", cases: rows.length, passed: rows.length - failed.length, accuracy: (rows.length - failed.length) / rows.length, failures: failed };
  writeFileSync(new URL("../docs/samples/phrasing-variants-report.json", import.meta.url), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 1));

  const unexpectedFailures = failed.filter((row) => !KNOWN_FAILURES.has(row.id)).map((row) => row.id);
  const unexpectedPasses = rows.filter((row) => row.pass && KNOWN_FAILURES.has(row.id)).map((row) => row.id);
  expect(unexpectedFailures, "cases that used to pass now fail").toEqual([]);
  expect(unexpectedPasses, "known failures that now pass: remove them from KNOWN_FAILURES").toEqual([]);
});
