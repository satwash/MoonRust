// The only way to a watchman model: counted in the ledger, capped per night, and never an exception.
// With no model the caller still gets a reply to act on, so the night goes on.
import type { ModelProvider, ModelRequest } from "@future-agi/omega-core";
import { chatCompletionsModel } from "@future-agi/omega-core/framework";
import { redactKeys } from "../state/files.ts";
import { appendLedger, readLedger } from "../state/ledger.ts";

export const GEMINI_OPENAI_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
/** The provider id the watchmen's agent specs name. */
export const WATCHMAN = "watchman";
/** The status of the ledger line written before each call. */
export const CALL_STATUS = "call";
const TIMEOUT_MS = 60_000;

export interface Watchmen {
  runsDir: string;
  night: string;
  /** `watchmen.maxModelCallsPerNight`. */
  cap: number;
  /** Absent with no key: every answer is then "no model". */
  live?: ModelProvider | undefined;
  secrets: string[];
}

/** The live model, chosen by the environment: there is one when GEMINI_API_KEY is set. */
export function liveWatchman(model: string, env: NodeJS.ProcessEnv, baseUrl = GEMINI_OPENAI_URL): ModelProvider | undefined {
  const apiKey = env["GEMINI_API_KEY"];
  // No transport retries: one counted call is one request.
  return apiKey ? chatCompletionsModel({ id: WATCHMAN, model, apiKey, baseUrl, retry: false }) : undefined;
}

export interface Asker {
  unit: string;
  step: string;
  attempt: number;
}

export interface Reply {
  text?: string;
  error?: string;
}

/** Ledger data with every secret taken out. */
export function safeData(watchmen: Watchmen, data: unknown): unknown {
  return JSON.parse(redactKeys(JSON.stringify(data), watchmen.secrets));
}

async function ask(watchmen: Watchmen, { unit, step, attempt }: Asker, request: ModelRequest): Promise<Reply> {
  const { runsDir, night, cap, live } = watchmen;
  if (!live) return { error: "no model: GEMINI_API_KEY is not set" };
  const calls = readLedger(runsDir, night).filter((entry) => entry.status === CALL_STATUS);
  if (calls.length >= cap) return { error: "the night's cap on watchman model calls is reached" };
  const name = `${step}.call`;
  const earlier = calls.filter((entry) => entry.unit === unit && entry.step === name).length;
  // Written before the call, so a call cut off by a kill still counts.
  appendLedger(runsDir, { night, unit, step: name, attempt, try: earlier + 1, status: CALL_STATUS });
  try {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
    const { content } = await live.generate({ ...request, signal });
    const text = typeof content === "string" ? content.trim() : "";
    return text ? { text } : { error: "the model gave an empty reply" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: redactKeys(message, watchmen.secrets).slice(0, 500) };
  }
}

export interface WatchmanJob {
  /** The answer already in the ledger: it is reused and no call is made. */
  recorded: () => string | undefined;
  /** Writes the ledger line for a reply and returns the step's answer. */
  settle: (reply: Reply) => string;
}

/** The model provider of one watchman step. */
export function watchmanProvider(watchmen: Watchmen, asker: Asker, { recorded, settle }: WatchmanJob): ModelProvider {
  return {
    id: WATCHMAN,
    supports: ["text"],
    async generate(request) {
      return { content: recorded() ?? settle(await ask(watchmen, asker, request)) };
    },
  };
}
