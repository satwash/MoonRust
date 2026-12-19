// What a failed verify tells the next attempt: see the build 2 prompt and "Shift Lead" in the architecture.
export const EVIDENCE_CAP = 8000;

type Json = Record<string, unknown>;

const asObject = (value: unknown): Json => (typeof value === "object" && value !== null ? (value as Json) : {});
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The head, then as many whole items as fit under the cap. */
function fit(head: string, items: unknown[]): string {
  let text = head.slice(0, EVIDENCE_CAP);
  for (const [index, item] of items.entries()) {
    const next = `${text}\n${JSON.stringify(item)}`;
    const note = `\n(${items.length - index} more left out)`;
    if (next.length + note.length > EVIDENCE_CAP) return `${text}${note}`.slice(0, EVIDENCE_CAP);
    text = next;
  }
  return text;
}

/** One line for a ledger reason: `diff 3/10 recorded cases match`. */
export function diffSummary(report: unknown): string {
  const { passed, total } = asObject(report);
  return `diff ${String(passed ?? "?")}/${String(total ?? "?")} recorded cases match`;
}

/** The totals and the groups of `diff --json`, nothing else. */
export function diffEvidence(report: unknown): string {
  const { total, passed, failed, missing, groups } = asObject(report);
  const totals = { total, passed, failed, missing: asList(missing).length };
  return fit(`rust-anything diff: ${JSON.stringify(totals)}\nGroups of mismatches:`, asList(groups));
}

function failingChecks(report: unknown): Json[] {
  return asList(asObject(report)["checks"])
    .map(asObject)
    .filter((check) => check["passed"] === false);
}

export function gateSummary(report: unknown): string {
  const names = failingChecks(report).map((check) => String(check["name"]));
  return names.length === 0 ? "gate failed" : `gate failed: ${names.join(", ")}`;
}

/** The failing checks of `gate --json` and their fix hints. */
export function gateEvidence(report: unknown): string {
  const checks = failingChecks(report).map(({ name, detail, fix }) => ({ name, detail, fix }));
  return fit("rust-anything gate, failing checks:", checks);
}

/** The end of the compiler output, where the errors are. */
export function buildEvidence(output: string): string {
  return `rust-anything build failed:\n${output.slice(-(EVIDENCE_CAP - 100))}`;
}
