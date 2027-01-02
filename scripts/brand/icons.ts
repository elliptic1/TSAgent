// oxlint-disable effecttsgo/node-builtin-import, t3code/no-global-process-runtime -- standalone tooling, as brand.ts
// Redraws every icon, logo and splash in a build copy from the art beside this file, so the
// committed source keeps upstream's images. `brand.ts apply` calls it; change the art, rebuild.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import type Sharp from "sharp";

type Variant = "dev" | "nightly" | "prod";

const art = (name: string) =>
  NodeFS.readFileSync(NodePath.join(import.meta.dirname, "art", name), "utf8");
const inner = (svg: string) => svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const MARK = inner(art("mark.svg"));
const INK = "#17181C";
/** The mark in one flat colour, the prompt cut out of the bubble, for the places Android tints. */
const SILHOUETTE = `<mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="128" height="128"><rect width="128" height="128" fill="#fff"/><g>${MARK.match(/<g id="prompt"[\s\S]*?<\/g>/)?.[0].replaceAll(INK, "#000")}</g></mask><g mask="url(#cut)">${MARK.match(/<path id="bubble"[^>]*\/>/)?.[0]}</g>`;
const MARK_ON_LIGHT = MARK.replaceAll("#fff", "\0").replaceAll(INK, "#fff").replaceAll("\0", INK);
const BACKGROUND: Record<Variant, string> = {
  dev: inner(art("bg-dev.svg")),
  nightly: inner(art("bg-nightly.svg")),
  prod: inner(art("bg-prod.svg")),
};

const scene = (width: number, body: string, height = width, viewBox = "0 0 128 128") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" fill="none">${body}</svg>\n`;
const scaled = (factor: number, body: string) =>
  `<g transform="translate(64 64) scale(${factor}) translate(-64 -64)">${body}</g>`;
const clipped = (shape: string, body: string) =>
  `<clipPath id="shape">${shape}</clipPath><g clip-path="url(#shape)">${body}</g>`;
// Below 48px the bubble needs more of the tile to stay readable.
const full = (variant: Variant, size = 1024) =>
  BACKGROUND[variant] + (size <= 48 ? scaled(1.2, MARK) : MARK);
const rounded = (variant: Variant, size = 1024, radius = 28) =>
  clipped(`<rect width="128" height="128" rx="${radius}"/>`, full(variant, size));
const circle = (variant: Variant) => clipped(`<circle cx="64" cy="64" r="64"/>`, full(variant));
/** macOS masks nothing itself: the tile is 824pt on a 1024pt canvas, over its own shadow. */
const mac = (variant: Variant) =>
  `<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2"/></filter>` +
  `<rect x="13.5" y="15" width="101" height="101" rx="23" fill="#000" fill-opacity="0.32" filter="url(#soft)"/>` +
  scaled(824 / 1024, rounded(variant, 1024, 28.7));
/** Android masks a 66dp circle out of 108dp, so the mark is drawn small enough to clear it. */
const adaptive = (body: string) => scaled(0.72, body);

function ico(sizes: ReadonlyArray<number>, images: ReadonlyArray<Buffer>): Buffer {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((image, index) => {
    const at = 6 + 16 * index;
    header.writeUInt8(sizes[index]! % 256, at);
    header.writeUInt8(sizes[index]! % 256, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(image.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  return Buffer.concat([header, ...images]);
}

const composerProject = (variant: Variant) => ({
  fill: { solid: "display-p3:0.96000,0.34000,0.23000,1.00000" },
  groups: [
    {
      layers: [
        {
          glass: true,
          "image-name": "mark.svg",
          name: "Mark",
          position: { scale: 8, "translation-in-points": [0, 0] },
        },
        {
          glass: false,
          "image-name": "background.svg",
          name: `Background ${variant}`,
          position: { scale: 8, "translation-in-points": [0, 0] },
        },
      ],
      shadow: { kind: "neutral", opacity: 0.5 },
      translucency: { enabled: true, value: 0.5 },
    },
  ],
  "supported-platforms": { circles: ["watchOS"], squares: "shared" },
});

/** Returns how many files it replaced. Throws when a file it replaces is gone, so a moved upstream icon cannot slip through. */
export async function writeIcons(root: string): Promise<number> {
  // From the copy's own install: the checkout holding this script may have no node_modules.
  const sharp: typeof Sharp = NodeModule.createRequire(NodePath.join(root, "scripts/package.json"))(
    "sharp",
  );
  const png = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();
  const written = new Set<string>();
  const write = (file: string, contents: Buffer | string) => {
    const path = NodePath.join(root, file);
    if (!NodeFS.existsSync(path)) {
      throw new Error(`brand: ${file} is gone. Upstream moved it: update scripts/brand/icons.ts`);
    }
    NodeFS.writeFileSync(path, contents);
    written.add(file);
  };
  const tile = (variant: Variant, size: number) => png(scene(size, rounded(variant, size)));
  const icoOf = async (variant: Variant, sizes: ReadonlyArray<number>) =>
    ico(sizes, await Promise.all(sizes.map((size) => tile(variant, size))));

  const drawings: Record<string, (variant: Variant, file: string) => Promise<void>> = {
    IconComposerProject: async (variant, directory) => {
      const assets = NodePath.join(directory, "Assets");
      for (const name of NodeFS.readdirSync(NodePath.join(root, assets))) {
        NodeFS.rmSync(NodePath.join(root, assets, name));
      }
      NodeFS.writeFileSync(NodePath.join(root, assets, "mark.svg"), scene(128, MARK));
      NodeFS.writeFileSync(
        NodePath.join(root, assets, "background.svg"),
        scene(128, BACKGROUND[variant]),
      );
      written.add(NodePath.join(assets, "mark.svg")).add(NodePath.join(assets, "background.svg"));
      write(
        NodePath.join(directory, "icon.json"),
        `${JSON.stringify(composerProject(variant), null, 2)}\n`,
      );
      // macOS 26 draws the app icon from this compiled catalogue and ignores the .icns beside it.
      const catalogue = NodePath.join(NodePath.dirname(directory), "Assets.car");
      if (!NodeFS.existsSync(NodePath.join(root, catalogue))) return;
      // Only a Mac can compile it, and only a Mac builds the app that ships it.
      if (NodeOS.platform() !== "darwin") return void written.add(catalogue);
      const out = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "brand-icon-"));
      NodeChildProcess.execFileSync(
        "xcrun",
        // As assets/README.md compiles upstream's.
        [
          "actool",
          NodePath.join(root, directory),
          "--compile",
          out,
          "--app-icon",
          "app-icon",
          "--output-partial-info-plist",
          "/dev/null",
          "--target-device",
          "mac",
          "--platform",
          "macosx",
          "--minimum-deployment-target",
          "26.0",
        ],
        { stdio: ["ignore", "ignore", "inherit"] },
      );
      write(catalogue, NodeFS.readFileSync(NodePath.join(out, "Assets.car")));
      NodeFS.rmSync(out, { recursive: true });
    },
    IosIconPng: async (variant, file) => write(file, await png(scene(1024, full(variant)))),
    MacIconPng: async (variant, file) => write(file, await png(scene(1024, mac(variant)))),
    LinuxIconPng: async (variant, file) => write(file, await tile(variant, 1024)),
    WindowsIconIco: async (variant, file) =>
      write(file, await icoOf(variant, [16, 24, 32, 48, 64, 128, 256])),
    WebFaviconIco: async (variant, file) => write(file, await icoOf(variant, [16, 32, 48])),
    WebFavicon16Png: async (variant, file) => write(file, await tile(variant, 16)),
    WebFavicon32Png: async (variant, file) => write(file, await tile(variant, 32)),
    WebAppleTouchIconPng: async (variant, file) =>
      write(file, await png(scene(180, full(variant)))),
    WebIcon192Png: async (variant, file) => write(file, await tile(variant, 192)),
    WebIcon512Png: async (variant, file) => write(file, await tile(variant, 512)),
  };
  drawings.DesktopIconPng = drawings.MacIconPng!;
  drawings.UniversalIconPng = drawings.LinuxIconPng!;

  // Upstream's own list of icon files, so a renamed or added one is noticed here.
  const assets: {
    readonly BRAND_ASSET_PATHS: Record<string, string>;
    readonly DEVELOPMENT_PUBLIC_ICON_OVERRIDES: ReadonlyArray<{
      readonly sourceRelativePath: string;
      readonly targetRelativePath: string;
    }>;
  } = await import(NodeURL.pathToFileURL(NodePath.join(root, "scripts/lib/brand-assets.ts")).href);
  const variants: Record<string, Variant> = {
    development: "dev",
    nightly: "nightly",
    production: "prod",
  };
  for (const [key, file] of Object.entries(assets.BRAND_ASSET_PATHS)) {
    const [, prefix, kind] = /^(development|nightly|production)(.+)$/.exec(key) ?? [];
    const draw = drawings[kind ?? ""];
    if (prefix === undefined || draw === undefined) {
      throw new Error(`brand: no drawing for ${key} (${file}). Add one to scripts/brand/icons.ts`);
    }
    await draw(variants[prefix]!, file);
  }
  for (const copy of assets.DEVELOPMENT_PUBLIC_ICON_OVERRIDES) {
    write(
      copy.targetRelativePath,
      NodeFS.readFileSync(NodePath.join(root, copy.sourceRelativePath)),
    );
  }
  write(
    "assets/prod/logo.svg",
    scene(128, clipped(`<rect width="128" height="128" rx="10"/>`, full("prod"))),
  );

  const foreground = await png(scene(432, adaptive(MARK)));
  write("apps/mobile/assets/android-icon-foreground.png", foreground);
  // Upstream draws the Nitro app's launcher art as vectors; ours takes their place as PNGs.
  const nitro = "apps/mobile-nitro/android/app/src/main/res";
  for (const [name, body] of [
    ["ic_launcher_foreground", foreground],
    ["ic_launcher_monochrome", await png(scene(432, adaptive(SILHOUETTE)))],
  ] as const) {
    const vector = `${nitro}/drawable/${name}.xml`;
    if (!NodeFS.existsSync(NodePath.join(root, vector))) {
      throw new Error(`brand: ${vector} is gone. Upstream moved it: update scripts/brand/icons.ts`);
    }
    NodeFS.rmSync(NodePath.join(root, vector));
    NodeFS.writeFileSync(NodePath.join(root, `${nitro}/drawable/${name}.png`), body);
    written.add(`${nitro}/drawable/${name}.png`);
  }
  write("apps/mobile/assets/android-icon-mark.png", await png(scene(432, adaptive(SILHOUETTE))));
  for (const variant of ["dev", "nightly"] as const) {
    write(
      `apps/mobile/assets/android-icon-background-${variant}.png`,
      await png(scene(432, BACKGROUND[variant])),
    );
  }
  write(
    "apps/mobile/assets/android-notification-icon.png",
    await png(scene(96, scaled(1.4, SILHOUETTE))),
  );

  const wear = "apps/wear/app/src/main/res";
  for (const density of NodeFS.readdirSync(NodePath.join(root, wear))) {
    if (!density.startsWith("mipmap-")) continue;
    for (const [name, body] of [
      ["ic_launcher.webp", rounded("dev")],
      ["ic_launcher_round.webp", circle("dev")],
    ] as const) {
      const file = NodePath.join(wear, density, name);
      const { width } = await sharp(NodePath.join(root, file)).metadata();
      write(
        file,
        await sharp(Buffer.from(scene(width, body)))
          .webp({ lossless: true })
          .toBuffer(),
      );
    }
  }

  // The welcome animation's mark, and the launch splash that is its frame 0 (welcomeMotion.ts):
  // the horizon 32 units low at 28% opacity, the 140 × 108 mark centred on 320,168 of 640 × 380.
  const slot = { left: 750, top: 342, width: 420, height: 324 };
  for (const [mode, folder, mark, paper] of [
    ["dark", "", MARK, "#000000"],
    ["light", "light/", MARK_ON_LIGHT, "#ffffff"],
  ] as const) {
    const motion = `apps/mobile/assets/welcome-motion/${folder}`;
    const markPng = await png(scene(slot.width, mark, slot.height, "11.5 23.5 105 81"));
    write(`${motion}mark.png`, markPng);
    const horizon = await sharp(NodePath.join(root, `${motion}horizon.jpg`))
      .extract({ ...slot, top: slot.top - 96 })
      .ensureAlpha(0.28)
      .png()
      .toBuffer();
    const patch = await sharp({
      create: { width: slot.width, height: slot.height, channels: 4, background: paper },
    })
      .composite([{ input: horizon }, { input: markPng }])
      .png()
      .toBuffer();
    const splash = `apps/mobile/assets/splash/welcome-${mode}.png`;
    write(
      splash,
      await sharp(NodePath.join(root, splash))
        .composite([{ input: patch, left: slot.left, top: slot.top }])
        .png()
        .toBuffer(),
    );
  }
  // Everything under assets/ is upstream's artwork, so a file not redrawn above still shows theirs.
  const missed = NodeFS.readdirSync(NodePath.join(root, "assets"), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && entry.name !== "README.md")
    .map((entry) => NodePath.relative(root, NodePath.join(entry.parentPath, entry.name)))
    .filter((file) => !written.has(file));
  if (missed.length > 0) {
    throw new Error(
      `brand: no drawing for ${missed.join(", ")}. Add one to scripts/brand/icons.ts`,
    );
  }
  return written.size;
}
