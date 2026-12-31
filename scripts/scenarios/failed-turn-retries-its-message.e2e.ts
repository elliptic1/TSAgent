import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { makeState, rpcClient, runPromise, test, WEB } from "./t3.ts";

const question = "Which backups finished this morning?";

/** An ACP agent whose first turn fails the way an agent with a broken install does. */
const agent = `
const fs = require("node:fs");
const seen = __dirname + "/prompts.log";
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined || method === undefined) return;
  if (method === "initialize")
    return send({ id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } });
  if (method === "session/new") return send({ id, result: { sessionId: "session-1" } });
  if (method !== "session/prompt") return send({ id, result: {} });
  const failed = fs.existsSync(seen);
  fs.appendFileSync(seen, "prompt\\n");
  if (!failed) return send({ id, error: { code: -32603, message: "Internal error" } });
  const asked = JSON.stringify(params.prompt).includes(${JSON.stringify(question)});
  send({
    method: "session/update",
    params: {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: asked ? "All seven backups finished." : "What was the question?" },
      },
    },
  });
  send({ id, result: { stopReason: "end_turn" } });
});
`;

test("Retry on a failed turn sends its message again", WEB, async ({ t3, app, screen }) => {
  const project = await t3.project("demo", { "agent.cjs": agent });
  const instanceId = ProviderInstanceId.make("scenario-failing-agent");
  await runPromise(
    Effect.gen(function* () {
      const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
      yield* client["server.updateSettings"]({
        patch: {},
        providerInstanceMutation: {
          operation: "upsert",
          instanceId,
          instance: {
            driver: ProviderDriverKind.make("acpRegistry"),
            displayName: "Failing fixture",
            enabled: true,
            config: {
              source: "local",
              commandPath: process.execPath,
              commandArgs: [`${project}/agent.cjs`],
            },
          },
        },
      });
    }).pipe(Effect.scoped),
  );
  const { cli } = makeState(T3_HOME);
  const started = await runPromise(
    cli([
      "thread",
      "start",
      project,
      question,
      "--title",
      "Backups",
      "--provider",
      instanceId,
      "--model",
      "default",
      "--json",
    ]),
  );
  const { threadId } = JSON.parse(started.stdout) as { threadId: string };
  await t3.open({ threadId });

  await screen.getByText("Provider error", { exact: true }).waitFor();
  await app.screenshot("failed-turn");
  const retry = screen.getByRole("button", "Retry");
  await expect(retry).toBeVisible();
  await retry.tap();
  await screen.getByText("All seven backups finished.", { exact: true }).waitFor();
  await expect(retry).toHaveCount(0);
  await app.screenshot("retried-turn");
});
