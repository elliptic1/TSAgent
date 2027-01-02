import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { describe, expect, it, vi } from "vite-plus/test";

import type { DraftComposerAttachment } from "../../lib/composerImages";
import {
  mergeComposerDraftContentState,
  undoComposerDraftMergeState,
  type ComposerDraft,
} from "../../state/use-composer-drafts";
import type { IncomingShareDraft } from "./incoming-share-model";
import { makeThreadShareImport } from "./threadShareImport";

const target = { environmentId: EnvironmentId.make("remote"), draftKey: "remote:agent" };

const file = (id: string): DraftComposerAttachment => ({
  id,
  type: "file",
  name: `${id}.txt`,
  mimeType: "text/plain",
  sizeBytes: 4,
  fileUri: `file:///${id}.txt`,
});

const share = (overrides: Partial<IncomingShareDraft> = {}): IncomingShareDraft => ({
  schemaVersion: 1,
  id: "share-1",
  createdAt: "2027-01-01T00:00:00.000Z",
  text: "https://example.com",
  attachments: [],
  warnings: [],
  ...overrides,
});

/** The draft store's own merge and undo over a plain map. */
function setup(initial?: Partial<ComposerDraft>) {
  let drafts: Record<string, ComposerDraft> = initial
    ? { [target.draftKey]: { text: "", attachments: [], ...initial } }
    : {};
  const inbox = new Map<string, IncomingShareDraft>();
  const deps = {
    registry: AtomRegistry.make(),
    draftsLoaded: async () => {},
    readDraft: (key: string) => drafts[key] ?? { text: "", attachments: [] },
    mergeIntoDraft: vi.fn(async (key: string, content) => {
      drafts = mergeComposerDraftContentState(drafts, key, content);
      return { skippedAttachmentCount: 0 };
    }),
    undoMerge: async (key: string, before: ComposerDraft, merged: ComposerDraft) => {
      drafts = undoComposerDraftMergeState(drafts, key, before, merged);
    },
    consume: vi.fn(async (id: string) => {
      inbox.delete(id);
    }),
    restore: async (restored: IncomingShareDraft) => {
      inbox.set(restored.id, restored);
    },
    selectAttachments: (selected: IncomingShareDraft) => ({
      status: "ready" as const,
      attachments: selected.attachments,
      warnings: [],
    }),
    releaseUnusedAttachments: vi.fn(),
    onWarnings: vi.fn(),
  } satisfies Parameters<typeof makeThreadShareImport>[0];
  return {
    deps,
    inbox,
    imports: makeThreadShareImport(deps),
    draft: () => deps.readDraft(target.draftKey),
    type: (text: string) => {
      drafts = { ...drafts, [target.draftKey]: { ...deps.readDraft(target.draftKey), text } };
    },
  };
}

describe("makeThreadShareImport", () => {
  it("adds after an unsent draft instead of replacing it", async () => {
    const { imports, draft, deps } = setup({ text: "half a thought", attachments: [file("mine")] });
    await imports.add(share({ attachments: [file("shared")] }), target);
    expect(draft().text.startsWith("half a thought\n\nhttps://example.com")).toBe(true);
    expect(draft().attachments.map((attachment) => attachment.id)).toEqual(["mine", "shared"]);
    expect(deps.consume).toHaveBeenCalledWith("share-1");
  });

  it("adds an interrupted share once, and the same content shared again", async () => {
    const { imports, draft, deps, type } = setup();
    deps.consume.mockRejectedValueOnce(new Error("disk full"));
    await expect(imports.add(share(), target)).rejects.toThrow("disk full");
    await imports.add(share(), target);
    expect(draft().text).toBe("https://example.com");

    type("");
    await imports.add(share({ createdAt: "2027-01-01T00:05:00.000Z" }), target);
    expect(draft().text).toBe("https://example.com");
  });

  it("moves the share to a new thread and leaves the earlier draft as it was", async () => {
    const before = { text: "half a thought", attachments: [file("mine")] };
    const { imports, draft, inbox, deps } = setup(before);
    await imports.add(share({ attachments: [file("shared")] }), target);
    await imports.moveToNewThread();
    expect(draft()).toMatchObject(before);
    expect(inbox.get("share-1")).toMatchObject({
      newThread: true,
      text: "https://example.com",
      attachments: [file("shared")],
    });
    expect(deps.registry.get(imports.lastShareAtom)).toBeNull();
  });

  it("keeps a note typed after the share when the share moves away", async () => {
    const { imports, draft, type } = setup();
    await imports.add(share(), target);
    type(`${draft().text} read this`);
    await imports.moveToNewThread();
    expect(draft().text).toBe(" read this");
  });
});
