# Follow-ups from the first real Gemini port (2026-12-19)

For Tirion. A small session: read only what you need and end with at most 8 lines. Write tests; `npm run typecheck` and `npm test` must pass, with no new Sonar findings. The tests that call `/bin/ps` fail inside your sandbox; that is known.

## 1. The Porter hook refuses ordinary reads

In a real run the hook refused reads of files inside the targets repo four times with `refused: tool is not allowed: Read`. The log showed the call as `tool: read_slice, ts/ms/rust/index-rs/src/lib.rs`, so Tirion can send a read to the hook under the name `Read`. Allow `Read` under exactly the same rules as `read_slice`. Each refusal wastes a model request, and the free tier has few.

## 2. A used-up daily quota is retried as if it were a short outage

`gemini-3.6-flash` allows 20 requests a day on the free tier. Once used up, every new attempt still started on it, backed off 30, 60 and 120 seconds, and only then switched: about 3.5 minutes lost each time. The error on stderr:

```
error: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. [...] Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash, description: Generate content requests per day limit exceeded on Free Tier. [...] Please retry in 18h28m36.074663792s.
```

When a model's **daily** quota is used up (or the retry delay it names is longer than the night's budget): switch to the fallback at once, with no backoff, and write it to the ledger so that later attempts, later units and a restarted shift start on the fallback. If the fallback's daily quota is used up too, the unit is `BLOCKED (provider)` with that reason. Short outages ("high demand", per-minute limits) keep today's behaviour.

## 3. One SonarQube finding

`typescript:S2699` (blocker), `test/scripts.test.ts` line 24: "Add at least one assertion to this test case." Give the test a real assertion; do not suppress the rule.
