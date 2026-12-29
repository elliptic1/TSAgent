/** The whole brief for a thread the mobile app's update button starts. */
export const APP_UPDATE_PROMPT = `Build an up-to-date version of the T3 Code Android app from this fork and publish it to the user's phone and watch. The user tapped the update button in the app and is not watching, so work through to a published build without asking questions. The tap authorizes you to merge upstream, commit, and push the result to the fork's main branch. It does not authorize a force push, a pull request, a server restart or deploy, or any change to other branches or worktrees.

Read AGENTS.md first. In this repository the \`fork\` remote is the fork and \`origin\` is upstream.

1. Work in a dedicated worktree next to the main checkout, named \`<main checkout>-app-update\`. Reuse it if it exists, because its Gradle output makes the build much faster. Require it to have no uncommitted changes; if it has some, leave them and use a second worktree. Never edit, switch, or clean the main checkout.
2. Fetch both remotes. Detach at \`fork/main\` and merge \`origin/main\` into it. Resolve conflicts so that every fork feature keeps working and upstream's changes are kept. Read both sides' history when the intent is unclear.
3. Install with the frozen lockfile; if the merge left it stale, update it. If \`vp\` is not on PATH, use the toolchain in ~/.local/share/t3-fork-toolchain. Put the worktree's own node_modules/.bin first on PATH when running tests.
4. Run \`vp run check:changed\` against \`fork/main\`, plus the mobile and client-runtime tests. Fix failures, including ones that were already on \`fork/main\`. Never skip, delete, or weaken a test to get past it. If you cannot fix a failure and it could break the app, stop and explain it instead of publishing.
5. Commit the merge and any fixes, then push to \`fork\` main as a fast-forward. If someone pushed in the meantime, fetch, merge that, and check again.
6. Build the phone and watch apps with \`bash scripts/fork-build-android.sh\`. It can take two hours, so run it in the background where it survives your turn, with low parallelism. Before ending any turn while it runs, call \`t3_background_wait\` with its task id; otherwise the app shows the update as stopped. Build even when nothing changed upstream: the user has an older version.
7. The script checks the signing certificate and offers the build to the user's phone and watch by itself. Confirm that it printed \`Published\`. If it refused, fix the reason it gives; never work around the check. Do not publish the APK as an artifact.

Finish with a short summary: what came in from upstream, conflicts you resolved and how, tests you fixed, and whether the running server also needs an update for the new app to work fully.`;
