import { describe, expect, it } from "vite-plus/test";

import { selectAssistantThread } from "./assistantThread.ts";

const thread = (overrides: Record<string, unknown>) =>
  ({
    providerInstanceId: "hermes",
    archivedAt: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "root" },
    title: "Something else",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  }) as never;

describe("selectAssistantThread", () => {
  it("prefers the named chat over a newer Hermes thread, and ignores other agents", () => {
    const assistant = thread({ title: "Assistant" });
    expect(
      selectAssistantThread([
        thread({ updatedAt: "2026-12-05T00:00:00.000Z" }),
        assistant,
        thread({ providerInstanceId: "codex", title: "Assistant" }),
      ]),
    ).toBe(assistant);
  });

  it("prefers the permanent chat over a named one", () => {
    const permanent = thread({ permanent: true });
    expect(selectAssistantThread([thread({ title: "Assistant" }), permanent])).toBe(permanent);
  });

  it("falls back to the Hermes thread used last, never an archived one or a subagent", () => {
    const latest = thread({ updatedAt: "2026-12-05T00:00:00.000Z" });
    expect(
      selectAssistantThread([
        thread({}),
        latest,
        thread({ title: "Hermes", archivedAt: "2026-12-06T00:00:00.000Z" }),
        thread({
          title: "Hermes",
          lineage: { parentThreadId: "x", relationshipToParent: "subagent", rootThreadId: "x" },
        }),
      ]),
    ).toBe(latest);
    expect(selectAssistantThread([])).toBeNull();
  });
});
