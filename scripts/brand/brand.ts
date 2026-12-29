#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- standalone tooling: also runs against checkouts that have no node_modules.
// Renames the product in a throwaway build copy, so the committed source stays identical to upstream.
// Every name comes from brand.json: change it there, rebuild the copy with build-copy.sh, build from the copy.
//   node scripts/brand/brand.ts apply            rewrite the checkout in the current directory (build copies only),
//                                                and redraw its icons from scripts/brand/art (icons.ts)
//   node scripts/brand/brand.ts check [paths]    fail when a forbidden name is left in the source, or in built files
//   node scripts/brand/brand.ts selftest
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { writeIcons } from "./icons.ts";

interface Brand {
  readonly names: Record<string, string>;
  readonly replace: ReadonlyArray<readonly [string, string]>;
  readonly keep: ReadonlyArray<string>;
  /** Exact text swapped last, for a saved or sent value that must keep reading the old name. */
  readonly after: ReadonlyArray<readonly [string, string]>;
  /** False leaves the sign-in and tunnel settings out of builds (build-copy.sh reads it). */
  readonly hostedAccount: boolean;
  readonly forbidden: ReadonlyArray<string>;
  /** Minified code has variables called T3, so built files are searched for the name in prose only. */
  readonly forbiddenBuilt: ReadonlyArray<string>;
  readonly watch: ReadonlyArray<string>;
  readonly include: ReadonlyArray<string>;
  readonly exclude: ReadonlyArray<string>;
  readonly catalogs: ReadonlyArray<string>;
}

type Catalog = Record<string, unknown>;

const brand: Brand = JSON.parse(
  NodeFS.readFileSync(NodePath.join(import.meta.dirname, "brand.json"), "utf8"),
);
const fill = (template: string) =>
  template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = brand.names[name];
    if (value === undefined) throw new Error(`brand.json: no name called "${name}"`);
    return value;
  });
// In source a name can directly follow a written-out escape ("…\nT3 threads"), where `\b` sees no boundary.
const pattern = (source: string) =>
  new RegExp(source.replace(/\\b(?=[A-Z])/g, String.raw`(?:\b|(?<=\\[nrt]))`), "g");
const rules = brand.replace.map(([source, to]) => [pattern(source), fill(to)] as const);
const BINARY =
  /\.(png|jpe?g|gif|webp|ico|icns|pdf|ttf|otf|woff2?|mp[34]|wav|zip|gz|zst|br|jar|keystore|map)$/i;

/** `keep` entries survive untouched: other products' names, and paths the installed apps already use. */
function mask(text: string, keep = brand.keep): string {
  return keep.reduce((out, literal, index) => out.replaceAll(literal, `\0${index}\0`), text);
}

function rebrand(text: string): string {
  const renamed = rules.reduce((out, [pattern, to]) => out.replace(pattern, to), mask(text));
  const kept = renamed.replace(/\0(\d+)\0/g, (_, index: string) => brand.keep[Number(index)]!);
  return brand.after.reduce((out, [from, to]) => out.replaceAll(from, fill(to)), kept);
}

function rebrandDeep(value: unknown): unknown {
  if (typeof value === "string") return rebrand(value);
  if (Array.isArray(value)) return value.map(rebrandDeep);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rebrandDeep(item)]));
  }
  return value;
}

function git(cwd: string, ...args: ReadonlyArray<string>): string {
  return NodeChildProcess.execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
}

function trackedFiles(root: string, withCatalogs: boolean): ReadonlyArray<string> {
  const exclude = withCatalogs
    ? brand.exclude.filter((part) => part !== "/translations/")
    : brand.exclude;
  return git(root, "ls-files", "-z")
    .split("\0")
    .filter(
      (file) =>
        brand.include.some((prefix) => file.startsWith(prefix)) &&
        !exclude.some((part) => file.includes(part)) &&
        !BINARY.test(file) &&
        NodeFS.lstatSync(NodePath.join(root, file), { throwIfNoEntry: false })?.isFile() === true,
    );
}

function readCatalogs(directory: string): Record<string, Catalog> {
  return Object.fromEntries(
    NodeFS.readdirSync(directory)
      .filter((file) => file.endsWith(".json"))
      .map((file) => [
        file,
        JSON.parse(NodeFS.readFileSync(NodePath.join(directory, file), "utf8")),
      ]),
  );
}

/**
 * Catalog keys hash the English text, so a renamed message gets a new key and would lose its
 * translations. Carry each one over from the key whose renamed English matches.
 */
function rekey(
  before: Record<string, Catalog>,
  after: Record<string, Catalog>,
): { readonly moved: number; readonly unmatched: number } {
  const oldEnglish = before["en.json"] ?? {};
  const newEnglish = after["en.json"] ?? {};
  const oldKeysByText = new Map<string, Array<string>>();
  for (const [key, value] of Object.entries(oldEnglish)) {
    if (key in newEnglish) continue;
    const text = JSON.stringify(rebrandDeep(value));
    oldKeysByText.set(text, [...(oldKeysByText.get(text) ?? []), key]);
  }
  let moved = 0;
  let unmatched = 0;
  for (const [key, value] of Object.entries(newEnglish)) {
    if (key in oldEnglish) continue;
    const oldKeys = oldKeysByText.get(JSON.stringify(value));
    if (oldKeys === undefined) {
      unmatched += 1;
      continue;
    }
    moved += 1;
    for (const [file, catalog] of Object.entries(after)) {
      if (file === "en.json") continue;
      const candidates = new Set(
        oldKeys
          .map((oldKey) => before[file]?.[oldKey])
          .filter((translation) => translation !== undefined)
          .map((translation) => JSON.stringify(rebrandDeep(translation))),
      );
      // Two old messages with the same English but different translations differ by context; leave English.
      if (candidates.size === 1) catalog[key] = JSON.parse([...candidates][0]!);
    }
  }
  return { moved, unmatched };
}

async function apply(root: string): Promise<void> {
  if (
    git(root, "rev-parse", "--git-dir").trim() === git(root, "rev-parse", "--git-common-dir").trim()
  ) {
    throw new Error(
      "apply rewrites over a thousand files: run it in a build copy (scripts/brand/build-copy.sh), never the main checkout",
    );
  }
  if (git(root, "status", "--porcelain").trim() !== "") {
    throw new Error("apply needs a clean checkout");
  }
  const catalogDirectories = brand.catalogs.map((app) =>
    NodePath.join(root, app, "src/i18n/translations"),
  );
  const before = catalogDirectories.map(readCatalogs);

  let changed = 0;
  const unused = new Set([
    ...brand.replace.map(([source]) => source),
    ...brand.after.map(([from]) => from),
  ]);
  for (const file of trackedFiles(root, false)) {
    const path = NodePath.join(root, file);
    const text = NodeFS.readFileSync(path, "utf8");
    if (text.includes("\0")) continue;
    brand.replace.forEach(([source], index) => {
      if (unused.has(source) && text.search(rules[index]![0]) !== -1) unused.delete(source);
    });
    for (const [from] of brand.after) if (text.includes(from)) unused.delete(from);
    const renamed = rebrand(text);
    if (renamed === text) continue;
    NodeFS.writeFileSync(path, renamed);
    changed += 1;
  }
  console.log(`brand: renamed text in ${changed} files`);
  // Upstream reworded the line a rule was written for, so what it renamed may show the old text.
  for (const rule of unused) console.log(`brand: note: nothing matches "${rule.slice(0, 60)}"`);
  console.log(`brand: redrew ${await writeIcons(root)} icons and logos`);

  brand.catalogs.forEach((app, index) => {
    const cwd = NodePath.join(root, app);
    NodeChildProcess.execFileSync("node", ["node_modules/gt/bin/main.js", "generate"], {
      cwd,
      stdio: ["ignore", "ignore", "inherit"],
    });
    const after = readCatalogs(catalogDirectories[index]!);
    const { moved, unmatched } = rekey(before[index]!, after);
    for (const [file, catalog] of Object.entries(after)) {
      if (file === "en.json") continue;
      NodeFS.writeFileSync(
        NodePath.join(catalogDirectories[index]!, file),
        `${JSON.stringify(rebrandDeep(catalog), null, 2)}\n`,
      );
    }
    console.log(
      `brand: ${app}: kept the translations of ${moved} renamed messages, ${unmatched} new without one`,
    );
  });
}

function walk(path: string): ReadonlyArray<string> {
  const stat = NodeFS.lstatSync(path);
  if (stat.isFile()) return [path];
  if (!stat.isDirectory()) return [];
  return NodeFS.readdirSync(path).flatMap((entry) => walk(NodePath.join(path, entry)));
}

function check(root: string, paths: ReadonlyArray<string>): void {
  const files =
    paths.length > 0
      ? paths.flatMap((path) => walk(NodePath.resolve(path)))
      : trackedFiles(root, true).map((file) => NodePath.join(root, file));
  const patterns = paths.length > 0 ? brand.forbiddenBuilt : brand.forbidden;
  const forbidden = pattern(patterns.join("|"));
  const watch = brand.watch.map((pattern) => [pattern, new RegExp(pattern, "g")] as const);
  const watched = new Map<string, number>();
  const keepBytes = brand.keep.map((literal) => Buffer.from(literal).toString("latin1"));
  const leaks: Array<string> = [];
  let total = 0;
  for (const file of files) {
    if (BINARY.test(file)) continue;
    // latin1 keeps every byte, so built bundles and native libraries can be searched too.
    const raw = NodeFS.readFileSync(file, "latin1");
    if (paths.length === 0 && raw.includes("\0")) continue;
    const text = mask(raw, keepBytes);
    for (const [pattern, expression] of watch) {
      watched.set(pattern, (watched.get(pattern) ?? 0) + (text.match(expression)?.length ?? 0));
    }
    for (const match of text.matchAll(forbidden)) {
      total += 1;
      if (leaks.length >= 40) continue;
      const excerpt = text.slice(Math.max(0, match.index - 50), match.index + 50);
      const readable = Buffer.from(excerpt, "latin1").toString("utf8").replace(/\s+/g, " ");
      leaks.push(`${NodePath.relative(root, file)}: …${readable}…`);
    }
  }
  for (const [pattern, count] of watched) console.log(`brand: note: ${count} × ${pattern}`);
  if (total === 0) {
    console.log(`brand: clean, ${files.length} files hold none of ${patterns.join(" ")}`);
    return;
  }
  console.error(leaks.join("\n"));
  console.error(`brand: ${total} forbidden names left in ${files.length} files`);
  process.exitCode = 1;
}

function selftest(): void {
  const { product, short, agent, connect, company } = brand.names;
  NodeAssert.equal(rebrand("Talk to T3"), `Talk to ${agent}`);
  NodeAssert.equal(
    rebrand("T3 Code's T3 Connect, by T3 Tools, Inc."),
    `${product}'s ${connect}, by ${company}`,
  );
  NodeAssert.equal(
    rebrand("Ask Hermes about T3's threads"),
    `Ask ${agent} about ${short}'s threads`,
  );
  NodeAssert.equal(rebrand("Link T3 Chat to T3 Code"), `Link T3 Chat to ${product}`);
  NodeAssert.equal(
    rebrand(String.raw`"List\nListed\nT3 threads"`),
    String.raw`"List\nListed\n` + `${short} threads"`,
  );
  const untouched =
    "T3CODE_HOME ~/.t3 t3.codes com.t3tools.t3code T3Wordmark HermesInternal hermes acp";
  NodeAssert.equal(rebrand(untouched), untouched);
  // Saved values and scripting names keep working; the transcript speaker also accepts the new names.
  const identifiers = 'T3.workflow("x") T3-Mode-Limit "T3 Code · " T3${name}Stream Hermes bytecode';
  NodeAssert.equal(rebrand(identifiers), identifiers);
  NodeAssert.equal(
    rebrand('Schema.Literals(["You", "T3"]) onTranscript("T3", text)'),
    `Schema.Literals(["You", "T3", "TS", "${short}"]) onTranscript("${short}", text)`,
  );
  NodeAssert.equal(rebrand('name: "Hermes Agent"'), `name: "${agent}"`);
  // The wordmark is drawn letters beside a typed word, so both halves are renamed.
  NodeAssert.equal(
    rebrand('<T3Wordmark aria-label="T3" /> {"Code"}'),
    `<T3Wordmark aria-label="${brand.names.initials}" /> {"${brand.names.suffix}"}`,
  );
  const before = {
    "en.json": { old: ["Update T3 Code on ", ["environment"]], same: "Save" },
    "de.json": { old: ["T3 Code auf ", ["environment"], " aktualisieren"], same: "Speichern" },
  };
  const after = {
    "en.json": { fresh: [`Update ${product} on `, ["environment"]], same: "Save" },
    "de.json": { fresh: [`Update ${product} on `, ["environment"]], same: "Speichern" },
  };
  NodeAssert.deepEqual(rekey(before, after), { moved: 1, unmatched: 0 });
  NodeAssert.deepEqual(after["de.json"].fresh, [
    `${product} auf `,
    ["environment"],
    " aktualisieren",
  ]);
  console.log("brand: selftest passed");
}

const [command, ...rest] = process.argv.slice(2);
const root = git(process.cwd(), "rev-parse", "--show-toplevel").trim();
if (command === "apply") await apply(root);
else if (command === "check") check(root, rest);
else if (command === "selftest") selftest();
else {
  console.error("usage: node scripts/brand/brand.ts apply | check [paths] | selftest");
  process.exitCode = 2;
}
