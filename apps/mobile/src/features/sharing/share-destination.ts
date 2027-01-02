import {
  selectShareDestination,
  type ShareDestination,
} from "@t3tools/client-runtime/state/share-destination";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "../../connection/catalog";
import { serverEnvironment } from "../../state/server";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";

const WAITING: ShareDestination<EnvironmentThreadShell> = { kind: "waiting" };

/** Where content shared from another app goes, from each environment's permanent thread. */
export const shareDestinationAtom = Atom.make((get): ShareDestination<EnvironmentThreadShell> => {
  const catalog = get(environmentCatalog.catalogValueAtom);
  if (!catalog.isReady) return WAITING;
  return selectShareDestination(
    Array.from(catalog.entries.keys(), (environmentId) => {
      const threadId = get(serverEnvironment.permanentThreadIdAtom(environmentId));
      if (threadId === null)
        return {
          read: !get(serverEnvironment.permanentThreadUnreadAtom(environmentId)),
          permanentThread: null,
        };
      return {
        read: get(threadEnvironment.snapshotAtom(environmentId)) !== null,
        permanentThread: get(environmentThreadShells.threadShellAtom({ environmentId, threadId })),
      };
    }),
  );
}).pipe(Atom.withLabel("mobile:share-destination"));
