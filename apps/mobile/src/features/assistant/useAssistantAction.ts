import { useAtomValue } from "@effect/atom-react";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";
import { useGT } from "gt-react-native";

import type { AppBarAction } from "../../components/ui/AppBar.types";
import { assistantThreadAtom } from "../../state/assistant-thread";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";

/** The way into the Assistant's chat, which the thread lists leave out. */
export function useAssistantAction(): AppBarAction | null {
  const gt = useGT();
  const thread = useAtomValue(assistantThreadAtom);
  const selectDetail = useSelectWorkspaceDetail();
  const unsettle = useAtomCommand(threadEnvironment.unsettle, { reportFailure: false });
  const setAutoSettle = useAtomCommand(threadEnvironment.setAutoSettle, { reportFailure: false });
  if (thread === null) return null;

  const needsUser = resolveThreadRequest(thread) !== null;
  const working = isThreadWorking(thread);
  return {
    accessibilityLabel: needsUser
      ? gt`Assistant needs you`
      : working
        ? gt`Assistant is working`
        : gt`Assistant`,
    icon: "robot",
    prominent: true,
    indicator: needsUser ? "attention" : working ? "working" : undefined,
    onPress: () => {
      const target = { environmentId: thread.environmentId, input: { threadId: thread.id } };
      // The server drops long-settled threads from the shell, which would take this button away.
      if (thread.settledOverride === "settled")
        void unsettle({ ...target, input: { ...target.input, reason: "user" } });
      if (thread.autoSettleDisabledAt == null)
        void setAutoSettle({ ...target, input: { ...target.input, enabled: false } });
      selectDetail({
        name: "Thread",
        params: { environmentId: String(thread.environmentId), threadId: String(thread.id) },
      });
    },
  };
}
