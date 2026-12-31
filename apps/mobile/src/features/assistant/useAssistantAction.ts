import { useAtomValue } from "@effect/atom-react";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";
import type * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { useEffect } from "react";

import type { AppBarAction } from "../../components/ui/AppBar.types";
import { assistantThreadAtom } from "../../state/assistant-thread";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";

function useOpenAssistant() {
  const selectDetail = useSelectWorkspaceDetail();
  const unsettle = useAtomCommand(threadEnvironment.unsettle, { reportFailure: false });
  const setAutoSettle = useAtomCommand(threadEnvironment.setAutoSettle, { reportFailure: false });
  return (thread: NonNullable<Atom.Type<typeof assistantThreadAtom>>) => {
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
  };
}

/** Split view has a side rail with no center, so there the list's header keeps the button. */
export function useAssistantInNavigationBar(): boolean {
  const { layout } = useAdaptiveWorkspaceLayout();
  const available = useAtomValue(assistantThreadAtom, (thread) => thread !== null);
  return available && !layout.usesSplitView;
}

/** The button at the center of the bottom navigation bar. */
export function useNavigationBarAssistant(): AppBarAction | null {
  const action = useAssistantAction();
  return useAssistantInNavigationBar() ? action : null;
}

/** The button in the list's header, wherever the navigation bar has none. */
export function useListHeaderAssistant(): AppBarAction | null {
  const action = useAssistantAction();
  return useAssistantInNavigationBar() ? null : action;
}

/** The way into the Assistant's chat, which the thread lists leave out. */
function useAssistantAction(): AppBarAction | null {
  const gt = useGT();
  const thread = useAtomValue(assistantThreadAtom);
  const open = useOpenAssistant();
  if (thread === null) return null;

  const needsUser = resolveThreadRequest(thread) !== null;
  const working = isThreadWorking(thread);
  return {
    accessibilityLabel: needsUser
      ? gt`Hermes needs you`
      : working
        ? gt`Hermes is working`
        : gt`Hermes`,
    icon: "robot",
    prominent: true,
    indicator: needsUser ? "attention" : working ? "working" : undefined,
    onPress: () => open(thread),
  };
}

// Threads reach a starting app within a second or two. Later than this the user is already
// reading the list, and moving them would be a surprise.
const LAUNCH_WINDOW_MS = 8000;
const launchedAt = Date.now();
let launchHandled = false;

/**
 * The Assistant's chat is the first screen of a fresh start, with the thread list one step back.
 * A start that opens something else (a notification, a link) keeps what it opened.
 */
export function useOpenAssistantOnLaunch(listVisible: boolean): void {
  const thread = useAtomValue(assistantThreadAtom);
  const open = useOpenAssistant();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- navigates once per app start, when the server's thread list first names the Assistant's chat
  useEffect(() => {
    if (launchHandled) return;
    if (!listVisible || Date.now() - launchedAt > LAUNCH_WINDOW_MS) {
      launchHandled = true;
      return;
    }
    if (thread === null) return;
    launchHandled = true;
    open(thread);
  }, [listVisible, open, thread]);
}
