# Pull-the-plug test, 2026-12-19 19:15

`REAL_PS=1 bash scratch/plug-e2e.sh`, run by Claude outside Tirion's sandbox: a short night in a throwaway copy of the project and the targets repo, with real processes and `/bin/ps`. Result: **PASS** (0 processes left after the kill, the night resumed, nothing redone).

**What it is not:** the Porter was the stand-in (`test/fake-porter.mjs`), no model was called, and the screen was not recorded. The recorded test on a real Tirion port is still to do.
