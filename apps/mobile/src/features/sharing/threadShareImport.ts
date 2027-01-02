import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { getMessages } from "gt-react-native";

import type { ComposerDraft } from "../../state/use-composer-drafts";
import {
  skippedShareAttachmentsMessage,
  type ShareImportDeps,
} from "../threads/incomingShareImport";
import type { IncomingShareDraft } from "./incoming-share-model";

export interface ThreadShareTarget {
  readonly environmentId: EnvironmentId;
  /** The thread's composer draft. */
  readonly draftKey: string;
}

/** A share moved into a thread's composer, kept so it can still go to a new thread instead. */
export interface ThreadShare {
  readonly draftKey: string;
  readonly receipt: string;
  readonly share: IncomingShareDraft;
  readonly before: ComposerDraft;
  readonly merged: ComposerDraft;
}

export interface ThreadShareImportDeps extends Pick<
  ShareImportDeps,
  | "consume"
  | "readDraft"
  | "undoMerge"
  | "mergeIntoDraft"
  | "selectAttachments"
  | "releaseUnusedAttachments"
  | "onWarnings"
> {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly draftsLoaded: () => Promise<void>;
  /** Puts a consumed share back in the inbox without presenting it yet. */
  readonly restore: (share: IncomingShareDraft) => Promise<void>;
}

/** Moves shares into an existing thread's composer, after anything already typed there. */
export function makeThreadShareImport(deps: ThreadShareImportDeps) {
  const lastShareAtom = Atom.make<ThreadShare | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel("mobile:thread-share"),
  );

  return {
    lastShareAtom,
    async add(share: IncomingShareDraft, target: ThreadShareTarget): Promise<void> {
      const { draftKey } = target;
      const m = await getMessages();
      await deps.draftsLoaded();
      const selected = deps.selectAttachments(share, target.environmentId, m);
      // The permanent thread is named by its environment's config, so that config is known.
      if (selected.status === "pending") throw new Error("The environment's config is not loaded.");
      const before = deps.readDraft(draftKey);
      // Equal content shared twice has one id. The time keeps the second from counting as done,
      // while a share retried after an interrupted import still does.
      const receipt = `${share.id}@${share.createdAt}`;
      const { skippedAttachmentCount } = await deps.mergeIntoDraft(draftKey, {
        text: share.text,
        attachments: selected.attachments,
        sourceShareId: receipt,
      });
      const merged = deps.readDraft(draftKey);
      await deps.consume(share.id);
      const keptIds = new Set(merged.attachments.map((attachment) => attachment.id));
      deps.releaseUnusedAttachments(
        share.attachments.filter((attachment) => !keptIds.has(attachment.id)),
      );
      deps.registry.set(lastShareAtom, {
        draftKey,
        receipt,
        share: {
          ...share,
          attachments: share.attachments.filter((attachment) => keptIds.has(attachment.id)),
          warnings: [],
        },
        before,
        merged,
      });
      const warnings = [...share.warnings, ...selected.warnings];
      if (skippedAttachmentCount > 0)
        warnings.push(skippedShareAttachmentsMessage(skippedAttachmentCount, m));
      if (warnings.length > 0) deps.onWarnings(warnings);
    },
    /** Takes the last share back out of the thread and leaves it waiting for a new one. */
    async moveToNewThread(): Promise<void> {
      const last = deps.registry.get(lastShareAtom);
      if (last === null) return;
      deps.registry.set(lastShareAtom, null);
      try {
        // The inbox owns the files again before the draft lets go of them.
        await deps.restore({ ...last.share, newThread: true });
        const { attachments } = deps.readDraft(last.draftKey);
        await deps.undoMerge(last.draftKey, last.before, last.merged);
        deps.releaseUnusedAttachments(attachments);
      } catch (error) {
        if (deps.registry.get(lastShareAtom) === null) deps.registry.set(lastShareAtom, last);
        throw error;
      }
    },
    dismiss(): void {
      deps.registry.set(lastShareAtom, null);
    },
  };
}
