# Sonar fix round (run after every build session)

SonarQube Cloud analysed this repository. Its open findings are in:

- `scratch/sonar/issues.json` (issues)
- `scratch/sonar/hotspots.json` (security hotspots to review)
- `scratch/sonar/gate.json` (quality gate status and failing conditions)

Fix every open issue and every failing gate condition by changing code and tests. Coverage failures are fixed with real tests.

Do not suppress anything: no `NOSONAR`, no lint-disable comments, no exclusions, and no changes to `sonar-project.properties`, the CI workflow or the quality gate. If you believe a finding is wrong, leave it and explain why.

Then run `npm run typecheck` and `npm run coverage`. Your shell cannot leave its sandbox, so tests that need `/bin/ps` fail for you: do not change or skip them for that reason, just say which failed. The full suite is run again after you.

Finish with a table, one row per finding: key, rule, file, fixed or not fixed, and one line why. Then the totals: open before, fixed, left.
