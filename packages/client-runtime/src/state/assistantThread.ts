import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import { ASSISTANT_PROVIDER_INSTANCE_ID } from "@t3tools/contracts/assistant";

import type { EnvironmentThreadShell } from "./models.ts";

// The capitalized name is the one a branded build renames.
const ASSISTANT_TITLES = new Set(["assistant", "hermes", "Hermes".toLowerCase()]);

/** The one chat with the Assistant: its named Hermes thread, else the Hermes thread used last. */
export function selectAssistantThread<
  Thread extends Pick<
    EnvironmentThreadShell,
    "providerInstanceId" | "archivedAt" | "lineage" | "title" | "updatedAt"
  >,
>(threads: ReadonlyArray<Thread>): Thread | null {
  const named = (thread: Thread) => ASSISTANT_TITLES.has(thread.title.trim().toLowerCase());
  let selected: Thread | null = null;
  for (const thread of threads) {
    if (thread.providerInstanceId !== ASSISTANT_PROVIDER_INSTANCE_ID) continue;
    if (thread.archivedAt !== null || !isListedThreadLineage(thread.lineage)) continue;
    if (
      selected === null ||
      (named(thread) === named(selected) ? thread.updatedAt > selected.updatedAt : named(thread))
    )
      selected = thread;
  }
  return selected;
}
