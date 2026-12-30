import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import type {
  PreviewAutomationError,
  PreviewAutomationSignInResult,
} from "@t3tools/contracts/previewAutomation";
import * as Effect from "effect/Effect";
import * as Preview from "../../../preview/Manager.ts";
import * as LoginVault from "../../../secrets/LoginVault.ts";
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
const LOGIN_FORM_WAIT_MS = 6_000;
const LOGIN_FILL_WAIT_MS = 30_000;

const toFailure = (error: PreviewAutomationError) =>
  new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message });

/** A tab this server drives, and how to keep agents off it while the user has it. */
const serverTab = Effect.fn("previewControls.serverTab")(function* (tabId: string) {
  const { scope, manager } = yield* access;
  const { sessions } = yield* manager.list({ threadId: scope.thread.threadId });
  const tab = sessions.find((session) => session.tabId === tabId);
  if (tab?.runtime !== "server")
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "No such tab. Pass a `tabId` from `preview_open` or `preview_status`.",
    });
  const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
  const setHandoff = (active: boolean) =>
    broker.invoke({ scope, operation: "handoff", input: { active }, tabId: tab.tabId });
  return {
    scope,
    broker,
    tabId: tab.tabId,
    handoff: {
      begin: setHandoff(true).pipe(Effect.asVoid, Effect.mapError(toFailure)),
      // The tab may be gone by now, and then nothing is left to give back.
      end: setHandoff(false).pipe(Effect.ignore),
    },
  };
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
      const { scope, handoff } = yield* serverTab(input.tabId);
      const service = yield* OrchestratorMcpService.OrchestratorMcpService;
      return yield* service.requestBrowserHelp(scope, input, handoff);
    }),
  ),
  sign_in: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { scope, tabId, broker, handoff } = yield* serverTab(input.tabId);
      const service = yield* OrchestratorMcpService.OrchestratorMcpService;
      return yield* service.signIn(scope, input, {
        run: (login) =>
          broker
            .invoke<PreviewAutomationSignInResult>({
              scope,
              operation: "signIn",
              input: login === undefined ? {} : { login },
              tabId,
              timeoutMs: login === undefined ? LOGIN_FORM_WAIT_MS : LOGIN_FILL_WAIT_MS,
            })
            .pipe(Effect.mapError(toFailure)),
        handoff,
        vault: yield* LoginVault.LoginVault,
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
