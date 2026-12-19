# Stand-in run, 2026-12-19

The real `vercel/ms` unit through `npm run night` with `MOONRUST_PORTER_CMD=test/fake-porter.mjs`: **no model wrote anything**, so `diff` is 0/1193 and the unit is parked. It shows the pipeline, not a port. `smoke.jsonl` is real: one request to each Gemini model; 3.6-flash did not answer within 60 s, 3.5-flash-lite answered in 0.5 s.
