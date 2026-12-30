const waiting = new Set<string>();
interface Controls {
  readonly take: () => void;
  readonly release: () => void;
}
const connected = new Map<string, Controls>();

/** For a user who came to act on the page, so they skip the Take control button. */
export const requestBrowserControl = (tabId: string) => {
  const controls = connected.get(tabId);
  if (controls) controls.take();
  else waiting.add(tabId);
};

/** Agents stay locked out of a tab the user holds, so saying "I'm done" also lets go of it. */
export const releaseBrowserControl = (tabId: string) => {
  waiting.delete(tabId);
  connected.get(tabId)?.release();
};

/** Called once a shown tab can be controlled. Returns the matching cleanup. */
export const offerBrowserControl = (tabId: string, controls: Controls) => {
  connected.set(tabId, controls);
  if (waiting.delete(tabId)) controls.take();
  return () => {
    if (connected.get(tabId) === controls) connected.delete(tabId);
  };
};
