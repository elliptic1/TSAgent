import { ASSISTANT_PROVIDER_INSTANCE_ID } from "@t3tools/contracts/assistant";

import type { EnvironmentThreadShell } from "./models.ts";

type ShareThread = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "title" | "providerInstanceId" | "archivedAt" | "updatedAt"
>;

/** What one saved environment says about its permanent thread. */
export interface ShareDestinationEnvironment<Thread extends ShareThread = ShareThread> {
  /** False while the environment's saved settings or threads are still being read. */
  readonly read: boolean;
  /** The thread its `permanentThreadId` setting names, once listed. */
  readonly permanentThread: Thread | null;
}

export type ShareDestination<Thread extends ShareThread = ShareThread> =
  | { readonly kind: "thread"; readonly thread: Thread }
  | { readonly kind: "new" }
  /** An environment may still name a permanent thread. */
  | { readonly kind: "waiting" };

/**
 * Where content shared from another app goes: the permanent thread, else a new one. With several
 * environments the Assistant's permanent thread wins, then the one used last.
 */
export function selectShareDestination<Thread extends ShareThread>(
  environments: ReadonlyArray<ShareDestinationEnvironment<Thread>>,
): ShareDestination<Thread> {
  const isAssistant = (thread: Thread) =>
    thread.providerInstanceId === ASSISTANT_PROVIDER_INSTANCE_ID;
  let selected: Thread | null = null;
  for (const { permanentThread: thread } of environments) {
    if (thread === null || thread.archivedAt !== null) continue;
    if (
      selected === null ||
      (isAssistant(thread) === isAssistant(selected)
        ? thread.updatedAt > selected.updatedAt
        : isAssistant(thread))
    )
      selected = thread;
  }
  if (selected !== null) return { kind: "thread", thread: selected };
  return environments.every((environment) => environment.read)
    ? { kind: "new" }
    : { kind: "waiting" };
}
