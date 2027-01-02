import { describe, expect, it } from "vite-plus/test";

import { selectShareDestination } from "./shareDestination.ts";

const thread = (overrides: Record<string, unknown> = {}) =>
  ({
    environmentId: "env",
    id: "thread",
    title: "Agent",
    providerInstanceId: "codex",
    archivedAt: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  }) as never;

describe("selectShareDestination", () => {
  it("starts a new thread once every environment is read and none has a permanent thread", () => {
    expect(selectShareDestination([])).toEqual({ kind: "new" });
    expect(
      selectShareDestination([
        { read: true, permanentThread: null },
        { read: true, permanentThread: thread({ archivedAt: "2026-12-02T00:00:00.000Z" }) },
      ]),
    ).toEqual({ kind: "new" });
  });

  it("waits while an environment could still name one", () => {
    expect(
      selectShareDestination([
        { read: true, permanentThread: null },
        { read: false, permanentThread: null },
      ]),
    ).toEqual({ kind: "waiting" });
  });

  it("uses a known permanent thread without waiting for other environments", () => {
    const permanent = thread({ environmentId: "remote" });
    expect(
      selectShareDestination([
        { read: false, permanentThread: null },
        { read: true, permanentThread: permanent },
      ]),
    ).toEqual({ kind: "thread", thread: permanent });
  });

  it("prefers the Assistant's permanent thread, then the one used last", () => {
    const assistant = thread({ providerInstanceId: "hermes" });
    const older = thread({ id: "older" });
    const newer = thread({ id: "newer", updatedAt: "2026-12-09T00:00:00.000Z" });
    const pick = (...threads: ReadonlyArray<never>) =>
      selectShareDestination(threads.map((permanentThread) => ({ read: true, permanentThread })));
    expect(pick(newer, assistant)).toEqual({ kind: "thread", thread: assistant });
    expect(pick(older, newer)).toEqual({ kind: "thread", thread: newer });
  });
});
