import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import * as Preview from "../../../preview/Manager.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";
import { requireThreadMcpCapability } from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { unavailable } from "../../threadAccess.ts";
import { PreviewControlsToolkit } from "./tools.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";

const access = Effect.gen(function* () {
  const scope = yield* requireThreadMcpCapability("preview");
  return { scope, manager: yield* Preview.PreviewManager };
});
export const layer = McpToolAccess.toLayer(PreviewControlsToolkit, {
  t3_preview_list: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { scope, manager } = yield* access;
      const result = yield* manager.list({ threadId: scope.thread.threadId });
      const start = input.cursor ?? 0;
      const end = start + (input.limit ?? 20);
      return {
        ...result,
        sessions: result.sessions.slice(start, end),
        nextCursor: end < result.sessions.length ? end : null,
      };
    }),
  ),
  request_browser_help: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { scope, manager } = yield* access;
      const { sessions } = yield* manager.list({ threadId: scope.thread.threadId });
      const tab = sessions.find((session) => session.tabId === input.tabId);
      if (tab?.runtime !== "server")
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "No such tab. Pass a `tabId` from `preview_open` or `preview_status`.",
        });
      const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
      const service = yield* OrchestratorMcpService.OrchestratorMcpService;
      const handoff = (active: boolean) =>
        broker.invoke({ scope, operation: "handoff", input: { active }, tabId: tab.tabId });
      return yield* service.requestBrowserHelp(scope, input, {
        begin: handoff(true).pipe(
          Effect.asVoid,
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message }),
          ),
        ),
        // The tab may be gone by now, and then nothing is left to give back.
        end: handoff(false).pipe(Effect.ignore),
      });
    }),
  ),
  t3_preview_close: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { scope, manager } = yield* access;
      const { sessions } = yield* manager.list({ threadId: scope.thread.threadId });
      if (
        sessions.some((session) => session.tabId === input.tabId && session.runtime === "server")
      ) {
        const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
        yield* broker.invoke({ scope, operation: "close", input: {}, tabId: input.tabId });
        return {};
      }
      yield* manager
        .close({ threadId: scope.thread.threadId, tabId: input.tabId })
        .pipe(Effect.mapError(unavailable));
      return {};
    }),
  ),
});
