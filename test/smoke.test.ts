import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readIfExists, readJsonl } from "../src/state/files.ts";
import { smokeCheck } from "../src/tools/smoke.ts";
import { tempDir } from "./helpers.ts";

interface Seen {
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

const closers: Array<() => void> = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** Answers 200 for `good`, 503 for `busy`, and nothing at all for `slow`. */
async function server() {
  const seen: Seen[] = [];
  const http = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      seen.push({ url: request.url ?? "", headers: request.headers, body });
      if (request.url?.includes("slow")) return;
      response.writeHead(request.url?.includes("busy") ? 503 : 200).end("{}");
    });
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  closers.push(() => {
    http.closeAllConnections();
    http.close();
  });
  return { seen, baseUrl: `http://127.0.0.1:${(http.address() as AddressInfo).port}/models` };
}

describe("smoke check", () => {
  it("asks each model once and records what happened, never the key", async () => {
    const { seen, baseUrl } = await server();
    const runsDir = tempDir();
    const check = { runsDir, night: "n", apiKey: "secret-key", baseUrl, timeoutMs: 500 };
    await smokeCheck({ ...check, models: ["good", "busy", "slow"] });
    const file = join(runsDir, "n", "smoke.jsonl");
    const lines = readJsonl<Record<string, unknown>>(file);
    expect(lines.map((line) => [line["model"], line["ok"], line["httpStatus"]])).toEqual([
      ["good", true, 200],
      ["busy", false, 503],
      ["slow", false, null],
    ]);
    expect(Object.keys(lines[0] ?? {})).toEqual(["ts", "model", "ok", "httpStatus", "seconds"]);
    expect(seen[0]?.url).toBe("/models/good:generateContent");
    expect(seen[0]?.headers["x-goog-api-key"]).toBe("secret-key");
    expect(JSON.parse(seen[0]?.body ?? "{}").contents).toHaveLength(1);
    expect(readIfExists(file)).not.toContain("secret-key");
  });

  it("sends nothing without a key", async () => {
    const { seen, baseUrl } = await server();
    const results = await smokeCheck({ runsDir: tempDir(), night: "n", apiKey: undefined, baseUrl, models: ["good"] });
    expect(results).toMatchObject([{ ok: false, httpStatus: null }]);
    expect(seen).toEqual([]);
  });
});
