import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo";

interface ShareTargetControls {
  setShareTarget?(label: string, uri: string): Promise<void>;
  clearShareTarget?(): Promise<void>;
}

/** Offers a thread by name in Android's share sheet; `path` opens it. Null removes the offer. */
export async function setAndroidShareTarget(
  target: { readonly label: string; readonly path: string } | null,
): Promise<void> {
  const native = requireOptionalNativeModule<ShareTargetControls>("T3NativeControls");
  const scheme = Constants.expoConfig?.scheme;
  if (target === null || target.label.length === 0 || typeof scheme !== "string") {
    await native?.clearShareTarget?.();
    return;
  }
  await native?.setShareTarget?.(target.label, `${scheme}://${target.path}`);
}
