import type { AppUpdateState } from "@t3tools/contracts/appUpdate";

/** Builds this phone has already fetched, by `AppUpdateBuild.key`. */
export interface DownloadedAppUpdate {
  /** Downloaded and newer than the running app. */
  readonly readyKey: string | null;
  /** Fetched, but not newer than the running app. */
  readonly skippedKey: string | null;
}

export type AppUpdateStatus =
  | "ready"
  | "downloading"
  | "building"
  /** The last update thread, started today, ended without a new build. */
  | "stopped"
  /** The newest published build is already installed. */
  | "current"
  | "available";

function isSameDay(iso: string, now: Date): boolean {
  return new Date(iso).toDateString() === now.toDateString();
}

export function appUpdateStatus(input: {
  readonly state: AppUpdateState;
  readonly downloaded: DownloadedAppUpdate;
  readonly working: boolean;
  readonly now: Date;
}): AppUpdateStatus {
  const { state, downloaded } = input;
  if (downloaded.readyKey !== null) return "ready";
  if (state.build !== null && state.build.key !== downloaded.skippedKey) return "downloading";
  if (input.working) return "building";
  if (
    state.thread !== null &&
    (state.build === null || state.build.publishedAt < state.thread.startedAt) &&
    isSameDay(state.thread.startedAt, input.now)
  )
    return "stopped";
  return state.build === null ? "available" : "current";
}
