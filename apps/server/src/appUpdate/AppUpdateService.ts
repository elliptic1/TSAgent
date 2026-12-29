import {
  APP_UPDATE_THREAD_PREFIX,
  AppUpdateError,
  type AppUpdateDownload,
  type AppUpdateState,
} from "@t3tools/contracts/appUpdate";
import { CommandId, NonNegativeInt, ThreadId } from "@t3tools/contracts/baseSchemas";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as PayloadSigner from "../auth/PayloadSigner.ts";
import { base64UrlDecodeUtf8, base64UrlEncode } from "../auth/utils.ts";
import * as ServerConfig from "../config.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import { APP_UPDATE_PROMPT } from "./updatePrompt.ts";

export const APP_UPDATE_ROUTE_PREFIX = "/api/app-update";
// Outlasts a build and a few days away from the app, which renews it whenever it connects.
const POLL_TTL_MS = 3 * 24 * 60 * 60_000;
const APK_MIME_TYPE = "application/vnd.android.package-archive";

/** scripts/publish-app-build.sh writes this last, so every file it names is complete. */
const Manifest = Schema.Struct({
  id: Schema.String,
  publishedAt: Schema.String,
  phone: Schema.String,
  watch: Schema.optionalKey(Schema.Struct({ file: Schema.String, version: NonNegativeInt })),
});
const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest));

const ACTIVE_STATUSES: ReadonlySet<string> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

const PollClaims = Schema.Struct({
  kind: Schema.Literal("app-update-poll"),
  expiresAt: Schema.Number,
});
const decodeClaims = Schema.decodeUnknownEffect(Schema.fromJsonString(PollClaims));
const encodeClaims = Schema.encodeSync(Schema.fromJsonString(PollClaims));

const failed = (reason: AppUpdateError["reason"]) => (cause: unknown) =>
  new AppUpdateError({ reason, cause });

export class AppUpdateService extends Context.Service<
  AppUpdateService,
  {
    readonly subscribe: Stream.Stream<AppUpdateState, AppUpdateError>;
    /** Starts an update thread, or returns the one already working. */
    readonly start: Effect.Effect<{ readonly threadId: ThreadId }, AppUpdateError>;
    /** Answers a signed `pollUrl`; null until there is a build. */
    readonly poll: (
      token: string,
    ) => Effect.Effect<typeof AppUpdateDownload.Type | null, AppUpdateError>;
    /** Resolves a download that `poll` offered with the same token. */
    readonly resolveDownload: (
      token: string,
      file: string,
    ) => Effect.Effect<
      { readonly path: string; readonly fileName: string; readonly mimeType: string },
      AppUpdateError
    >;
  }
>()("t3/appUpdate/AppUpdateService") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const settings = yield* ServerSettings.ServerSettingsService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const random = yield* SecureRandom.SecureRandom;
  const signer = yield* PayloadSigner.make("app-update-signing-key");
  const buildsDir = path.join(config.stateDir, "app-builds");
  const mutex = yield* Semaphore.make(1);
  const started = yield* PubSub.unbounded<void>();

  const latestThread = sql<{ thread_id: string; created_at: string }>`
    SELECT thread_id, created_at FROM orchestration_v2_projection_threads
    WHERE thread_id >= ${APP_UPDATE_THREAD_PREFIX} AND thread_id < 'app-update;' AND deleted_at IS NULL
    ORDER BY created_at DESC LIMIT 1
  `.pipe(
    Effect.map(([row]) =>
      row === undefined
        ? null
        : { threadId: ThreadId.make(row.thread_id), startedAt: row.created_at },
    ),
    Effect.mapError(failed("storage")),
  );

  const latestBuild = fs.readFileString(path.join(buildsDir, "latest.json")).pipe(
    Effect.flatMap(decodeManifest),
    Effect.catchIf(
      (error) => error._tag === "PlatformError" && error.reason._tag === "NotFound",
      () => Effect.succeed(null),
    ),
    Effect.mapError(failed("storage")),
  );

  const pollUrl = Effect.gen(function* () {
    const expiresAt = (yield* Clock.currentTimeMillis) + POLL_TTL_MS;
    const payload = base64UrlEncode(encodeClaims({ kind: "app-update-poll", expiresAt }));
    const signature = yield* signer.sign(payload).pipe(Effect.mapError(failed("storage")));
    return `${APP_UPDATE_ROUTE_PREFIX}/${payload}.${signature}`;
  });

  const state = Effect.gen(function* () {
    const build = yield* latestBuild;
    return {
      thread: yield* latestThread,
      build:
        build === null
          ? null
          : {
              key: build.id,
              name: build.phone,
              sizeBytes: yield* fs.stat(path.join(buildsDir, build.phone)).pipe(
                Effect.map((info) => Number(info.size)),
                Effect.mapError(failed("storage")),
              ),
              publishedAt: build.publishedAt,
            },
      pollUrl: yield* pollUrl,
    } satisfies AppUpdateState;
  });

  const isWorking = Effect.fn("AppUpdateService.isWorking")(function* (threadId: ThreadId) {
    const shell = yield* threads.getThreadShell(threadId).pipe(Effect.mapError(failed("storage")));
    if (shell === null || shell.deletedAt !== null) return false;
    // A long build waits between runs, on a background command the agent marked awaited.
    return (
      ACTIVE_STATUSES.has(shell.status) ||
      backgroundWorkHoldsCompletion(shell.pendingBackgroundTasks ?? [])
    );
  });

  const start = Effect.gen(function* () {
    if (config.appUpdateProject === undefined)
      return yield* new AppUpdateError({ reason: "unavailable" });
    const current = yield* latestThread;
    if (current !== null && (yield* isWorking(current.threadId)))
      return { threadId: current.threadId };

    const project = Option.getOrNull(
      yield* projects
        .getByWorkspaceRoot(config.appUpdateProject)
        .pipe(Effect.mapError(failed("storage"))),
    );
    if (project === null) return yield* new AppUpdateError({ reason: "unavailable" });
    const defaults = resolveProjectSettings(
      yield* settings.getSettings.pipe(Effect.mapError(failed("storage"))),
      project.id,
      project,
    ).settings;
    const modelSelection = resolveNewThreadModelSelection({
      defaultSelection: defaults.defaultModelSelection,
      fallbackSelection: defaults.fallbackModelSelection,
      providers: yield* providers.getProviders,
      settings: defaults,
      projectId: project.id,
      now: yield* Clock.currentTimeMillis,
    }).selection;
    if (modelSelection === null) return yield* new AppUpdateError({ reason: "no_model" });

    const id = `${APP_UPDATE_THREAD_PREFIX}${yield* random.uuidV4()}`;
    const { threadId } = yield* launches
      .launch({
        commandId: CommandId.make(id),
        threadId: ThreadId.make(id),
        projectId: project.id,
        title: "Update the Android app",
        titleRenamed: true,
        modelSelection,
        // Nobody is watching to approve git, Gradle, or the push.
        runtimeMode: "full-access",
        interactionMode: "default",
        workspaceStrategy: { type: "root" },
        initialMessage: { text: APP_UPDATE_PROMPT, attachments: [] },
        createdBy: "agent",
        creationSource: "server",
      })
      .pipe(Effect.mapError(failed("launch")));
    yield* PubSub.publish(started, undefined);
    return { threadId };
  }).pipe(mutex.withPermits(1), Effect.withSpan("AppUpdateService.start"));

  const verify = Effect.fn("AppUpdateService.verify")(function* (token: string) {
    const invalid = new AppUpdateError({ reason: "invalid_token" });
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return yield* invalid;
    if (!(yield* signer.verify(payload, signature).pipe(Effect.mapError(failed("storage")))))
      return yield* invalid;
    const claims = yield* Effect.try({
      try: () => base64UrlDecodeUtf8(payload),
      catch: failed("invalid_token"),
    }).pipe(Effect.flatMap(decodeClaims), Effect.mapError(failed("invalid_token")));
    if (claims.expiresAt <= (yield* Clock.currentTimeMillis)) return yield* invalid;
  });

  return AppUpdateService.of({
    start,
    subscribe: Stream.unwrap(
      Effect.gen(function* () {
        const starts = yield* PubSub.subscribe(started);
        yield* fs
          .makeDirectory(buildsDir, { recursive: true })
          .pipe(Effect.mapError(failed("storage")));
        const ready = yield* Deferred.make<void>();
        const published = fs
          .watch(buildsDir, { onReady: () => Deferred.doneUnsafe(ready, Exit.void) })
          .pipe(
            Stream.filter((event) => path.basename(event.path) === "latest.json"),
            Stream.as(undefined),
            Stream.mapError(failed("storage")),
          );
        return Stream.mergeAll(
          [published, Stream.fromEffect(Deferred.await(ready)), Stream.fromSubscription(starts)],
          { concurrency: "unbounded" },
        ).pipe(Stream.mapEffect(() => state));
      }),
    ),
    poll: Effect.fn("AppUpdateService.poll")(function* (token) {
      yield* verify(token);
      const build = yield* latestBuild;
      if (build === null) return null;
      const url = (file: string) => `${APP_UPDATE_ROUTE_PREFIX}/${token}/${file}`;
      return {
        key: build.id,
        url: url(build.phone),
        ...(build.watch === undefined
          ? {}
          : { watch: { version: build.watch.version, url: url(build.watch.file) } }),
      };
    }),
    resolveDownload: Effect.fn("AppUpdateService.resolveDownload")(function* (token, file) {
      yield* verify(token);
      const build = yield* latestBuild;
      if (build === null || (file !== build.phone && file !== build.watch?.file))
        return yield* new AppUpdateError({ reason: "invalid_token" });
      return { path: path.join(buildsDir, file), fileName: file, mimeType: APK_MIME_TYPE };
    }),
  });
});

export const layer = Layer.effect(AppUpdateService, make);
