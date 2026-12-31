import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { retryableFailureItemId } from "@t3tools/client-runtime/state/thread-execution";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { RunId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg, T, useMessages } from "gt-react";
import { RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { useThreadStructureValue } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";

/** Sends the message of the thread's failed latest turn again. Renders only on that turn's error. */
export function RetryFailedRunButton(props: {
  readonly threadRef: ScopedThreadRef;
  readonly itemId: TurnItemId;
  readonly runId: RunId;
}) {
  const { environmentId, threadId } = props.threadRef;
  const m = useMessages();
  const retryable =
    useThreadStructureValue(props.threadRef, retryableFailureItemId) === props.itemId;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const retry = useAtomCommand(threadEnvironment.retryFailedRun, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  if (!retryable || !canOperate) return null;
  const onRetry = async () => {
    setBusy(true);
    const result = await retry({
      environmentId,
      input: { threadId, runId: props.runId, creationSource: "web" },
    });
    // On success the new turn removes this button, so it stays disabled until then.
    if (result._tag === "Success") return;
    setBusy(false);
    if (isAtomCommandInterrupted(result)) return;
    toastManager.add({
      type: "error",
      title: m(msg("Could not retry")),
      description: errorDisplayMessage(squashAtomCommandFailure(result), m) ?? undefined,
    });
  };
  return (
    <div className="ms-7.5 pb-1">
      <Button
        type="button"
        size="xs"
        variant="outline"
        disabled={busy}
        onClick={() => void onRetry()}
      >
        <RotateCcwIcon aria-hidden />
        <T>Retry</T>
      </Button>
    </div>
  );
}
