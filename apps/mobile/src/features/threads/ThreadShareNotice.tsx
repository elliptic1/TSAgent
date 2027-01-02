import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { Notice } from "../../components/ui/Notice";
import { composerDraftsAtom } from "../../state/use-composer-drafts";
import {
  dismissThreadShare,
  lastThreadShareAtom,
  moveThreadShareToNewThread,
} from "../sharing/IncomingShareProvider";

// Sending or clearing the draft drops its receipts, which also ends the notice.
const shownForThreadAtom = Atom.family((threadKey: string) =>
  Atom.make((get) => {
    const last = get(lastThreadShareAtom);
    return (
      last?.draftKey === threadKey &&
      get(composerDraftsAtom)[threadKey]?.importedShareIds?.includes(last.receipt) === true
    );
  }).pipe(Atom.withLabel("mobile:thread-share-notice")),
);

/** Shown after another app's content was added to this composer, with the way to a new thread. */
export function ThreadShareNotice(props: { readonly threadKey: string }) {
  const gt = useGT();
  if (!useAtomValue(shownForThreadAtom(props.threadKey))) return null;
  return (
    <View className="px-4 pb-3">
      <Notice
        message={gt`Added what you shared`}
        icon="tray.and.arrow.down"
        floating
        action={{ label: gt`New thread`, onPress: () => void moveThreadShareToNewThread() }}
        onDismiss={dismissThreadShare}
      />
    </View>
  );
}
