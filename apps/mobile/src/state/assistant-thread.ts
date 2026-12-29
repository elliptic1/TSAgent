import { selectAssistantThread } from "@t3tools/client-runtime/state/assistant-thread";
import * as Atom from "effect/reactivity/Atom";
import { Platform } from "react-native";

import { steadyNavigationThreadShellsAtom } from "./threads";

/** The Assistant's chat. Only Android's header has the button that opens it. */
export const assistantThreadAtom = Atom.make((get) =>
  Platform.OS === "android" ? selectAssistantThread(get(steadyNavigationThreadShellsAtom)) : null,
).pipe(Atom.withLabel("mobile-assistant-thread"));
/** The thread list's rows: every navigable thread but the Assistant's chat, which has a button. */
export const listedThreadShellsAtom = Atom.make((get) => {
  const threads = get(steadyNavigationThreadShellsAtom);
  const assistant = get(assistantThreadAtom);
  return assistant === null ? threads : threads.filter((thread) => thread !== assistant);
}).pipe(Atom.withLabel("mobile-listed-thread-shells"));
