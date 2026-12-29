import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2ThreadHistoryPage,
  OrchestrationV2ThreadProjection,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";

// The Wear Data Layer drops messages near 100 KB, so the watch only gets what it can show.
const RECENT_SETTLED_THREADS = 40;
const MAX_TEXT_LENGTH = 4000;
const MAX_STEP_LENGTH = 200;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** Every active thread and Hermes chat, plus the settled threads used last. */
export function watchThreads<
  T extends Pick<
    OrchestrationV2ThreadShell,
    "archivedAt" | "settledOverride" | "providerInstanceId" | "updatedAt"
  >,
>(threads: ReadonlyArray<T>): ReadonlyArray<T> {
  let settled = 0;
  return threads
    .filter((thread) => thread.archivedAt === null)
    .sort((a, b) => b.updatedAt.epochMilliseconds - a.updatedAt.epochMilliseconds)
    .filter(
      (thread) =>
        thread.settledOverride !== "settled" ||
        thread.providerInstanceId === "hermes" ||
        ++settled <= RECENT_SETTLED_THREADS,
    );
}

export function watchHistory(page: OrchestrationV2ThreadHistoryPage) {
  return {
    items: watchItems(page.items),
    hasMoreHistory: page.hasMoreHistory,
    nextCursor: page.nextCursor,
  };
}

export function watchThread(snapshot: {
  readonly projection: Pick<
    OrchestrationV2ThreadProjection,
    "thread" | "runs" | "runtimeRequests" | "visibleTurnItems" | "messages"
  >;
  readonly hasMoreHistory: boolean;
  readonly historyCursor: string | null;
}) {
  const { thread, runs, runtimeRequests, visibleTurnItems, messages } = snapshot.projection;
  return {
    projection: {
      thread: {
        title: thread.title,
        modelSelection: thread.modelSelection,
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
      },
      runs: runs.map((run) => ({ status: run.status })),
      runtimeRequests: runtimeRequests.map((request) => ({ status: request.status })),
      visibleTurnItems: watchItems(visibleTurnItems),
      // The watch reads messages only when there are no turn items.
      messages:
        visibleTurnItems.length > 0
          ? []
          : messages.slice(-30).map((message) => ({
              id: message.id,
              role: message.role,
              text: clip(message.text, MAX_TEXT_LENGTH),
              createdAt: message.createdAt,
            })),
    },
    hasMoreHistory: snapshot.hasMoreHistory,
    historyCursor: snapshot.historyCursor,
  };
}

function watchItems(items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>) {
  return items.flatMap(({ item }) => {
    const base = { id: item.id, type: item.type, createdAt: item.startedAt ?? item.updatedAt };
    switch (item.type) {
      case "user_message":
      case "assistant_message":
        return [
          { item: { ...base, messageId: item.messageId, text: clip(item.text, MAX_TEXT_LENGTH) } },
        ];
      case "command_execution":
        return [{ item: { ...base, input: clip(item.input, MAX_STEP_LENGTH) } }];
      case "file_change":
        return [{ item: { ...base, fileName: item.fileName } }];
      case "file_search":
        return [{ item: { ...base, pattern: item.pattern } }];
      case "web_search":
        return [{ item: base }];
      default:
        return [];
    }
  });
}
