// One line to each Porter model at the start of a run. It only records; a failure stops nothing.
import { join } from "node:path";
import { appendJsonl } from "../state/files.ts";

export const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";

export interface SmokeCheck {
  runsDir: string;
  night: string;
  models: string[];
  apiKey: string | undefined;
  baseUrl?: string;
  timeoutMs?: number;
}

export interface SmokeResult {
  ts: string;
  model: string;
  ok: boolean;
  httpStatus: number | null;
  seconds: number;
}

async function ask(check: SmokeCheck, model: string): Promise<Pick<SmokeResult, "ok" | "httpStatus">> {
  const { apiKey, baseUrl = GEMINI_URL, timeoutMs = 60_000 } = check;
  if (!apiKey) return { ok: false, httpStatus: null };
  try {
    const response = await fetch(`${baseUrl}/${model}:generateContent`, {
      method: "POST",
      // A header, not the URL: URLs end up in logs.
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Reply with: ok" }] }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.arrayBuffer();
    return { ok: response.ok, httpStatus: response.status };
  } catch {
    // The error is not recorded: nothing that could hold the key is written down.
    return { ok: false, httpStatus: null };
  }
}

/** Appends one line per model to runs/<night>/smoke.jsonl. */
export async function smokeCheck(check: SmokeCheck): Promise<SmokeResult[]> {
  const results: SmokeResult[] = [];
  for (const model of check.models) {
    const started = Date.now();
    const answer = await ask(check, model);
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    const result = { ts: new Date(started).toISOString(), model, ...answer, seconds };
    appendJsonl(join(check.runsDir, check.night, "smoke.jsonl"), result);
    results.push(result);
  }
  return results;
}
