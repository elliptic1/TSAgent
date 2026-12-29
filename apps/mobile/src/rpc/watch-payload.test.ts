import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { watchThreads } from "./watch-payload";

const thread = (minute: number, overrides: { provider?: string; settled?: boolean } = {}) => ({
  minute,
  archivedAt: null,
  settledOverride: overrides.settled === false ? null : ("settled" as const),
  providerInstanceId: ProviderInstanceId.make(overrides.provider ?? "codex"),
  updatedAt: DateTime.makeUnsafe(minute * 60_000),
});

describe("watchThreads", () => {
  it("fits a long history in one watch message without losing active or Hermes threads", () => {
    const history = Array.from({ length: 1200 }, (_, index) => thread(index + 10));
    const kept = watchThreads([
      thread(1, { settled: false }),
      thread(2, { provider: "hermes" }),
      ...history,
    ]).map((entry) => entry.minute);
    expect(kept).toHaveLength(42);
    expect(kept).toEqual(expect.arrayContaining([1, 2, 1209, 1170]));
    expect(kept).not.toContain(1169);
  });
});
