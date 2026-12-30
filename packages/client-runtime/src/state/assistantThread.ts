import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import { ASSISTANT_PROVIDER_INSTANCE_ID } from "@t3tools/contracts/assistant";

import type { EnvironmentThreadShell } from "./models.ts";

// The capitalized name is the one a branded build renames.
const ASSISTANT_TITLES = new Set(["assistant", "hermes", "Hermes".toLowerCase()]);

/**
 * The one chat with the Assistant: the permanent Hermes thread, else the named one, else the one
 * used last.
 */
export function selectAssistantThread<
  Thread extends Pick<
    EnvironmentThreadShell,
    "providerInstanceId" | "archivedAt" | "lineage" | "permanent" | "title" | "updatedAt"
  >,
>(threads: ReadonlyArray<Thread>): Thread | null {
  const rank = (thread: Thread) =>
    thread.permanent ? 2 : ASSISTANT_TITLES.has(thread.title.trim().toLowerCase()) ? 1 : 0;
  let selected: Thread | null = null;
  for (const thread of threads) {
    if (thread.providerInstanceId !== ASSISTANT_PROVIDER_INSTANCE_ID) continue;
    if (thread.archivedAt !== null || !isListedThreadLineage(thread.lineage)) continue;
    if (
      selected === null ||
      (rank(thread) === rank(selected)
        ? thread.updatedAt > selected.updatedAt
        : rank(thread) > rank(selected))
    )
      selected = thread;
  }
  return selected;
}
