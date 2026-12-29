import { NonNegativeInt } from "@t3tools/contracts/baseSchemas";
import {
  clampedPositiveInt,
  OrchestratorMcpBrowserHelpInput,
  OrchestratorMcpBrowserHelpResult,
  OrchestratorMcpFailure,
} from "@t3tools/contracts/orchestratorMcp";
import { PreviewListResult, PreviewTabId } from "@t3tools/contracts/preview";
import { PreviewAutomationError } from "@t3tools/contracts/previewAutomation";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as PreviewManager from "../../../preview/Manager.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: Schema.Union([PreviewAutomationError, OrchestratorMcpFailure]),
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    PreviewManager.PreviewManager,
    PreviewAutomationBroker.PreviewAutomationBroker,
  ],
};
const PreviewListTool = Tool.make("t3_preview_list", {
  ...shared,
  description:
    "List this thread's preview tabs. Only `runtime:'server'` entries can be automated here. Others are in the user's local desktop app. Never pass a non-server `tabId` to a `preview_*` tool. Tell the user that tab is on their local desktop and this environment cannot reach it.",
  parameters: Schema.Struct({
    cursor: Schema.optional(NonNegativeInt),
    limit: Schema.optional(clampedPositiveInt(50)),
  }),
  success: Schema.Struct({
    ...PreviewListResult.fields,
    nextCursor: Schema.NullOr(NonNegativeInt),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const PreviewCloseTool = Tool.make("t3_preview_close", {
  ...shared,
  description:
    "Close one preview tab this thread owns. Use it on a tab you opened for your own check when you finish.",
  parameters: Schema.Struct({ tabId: PreviewTabId }),
  success: Schema.Struct({}),
})
  .annotate(Tool.Destructive, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const RequestBrowserHelpTool = Tool.make("request_browser_help", {
  ...shared,
  description:
    "Ask the user to finish something on a browser tab only they can do: sign in, a 2FA code, a captcha, a payment. Shows a card that opens the live tab on their phone and returns once they are done. You cannot see the tab meanwhile. Never ask for a password or code in chat. If it returns `waiting`, end your turn: a message starts you again when they are done.",
  parameters: OrchestratorMcpBrowserHelpInput,
  success: OrchestratorMcpBrowserHelpResult,
  dependencies: [...shared.dependencies, OrchestratorMcpService.OrchestratorMcpService],
})
  .annotate(Tool.Title, "Ask the user to sign in")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.assistantOnly);
export const PreviewControlsToolkit = Toolkit.make(
  PreviewListTool,
  PreviewCloseTool,
  RequestBrowserHelpTool,
);
