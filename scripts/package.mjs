// Packages the built app as a macOS application bundle: release/mac-<arch>/<name>.app, and with --dmg a disk image next to it.
// Usage: node scripts/package.mjs [--dmg]   (after `npm run build`; `make package` does both)
//
// What goes into the bundle is staged first: dist/ without its source maps and a package.json of its own. The bundles in dist/
// carry every dependency, so the application has no node_modules. The Electron of node_modules is used as it is, nothing is
// downloaded. The example projects become resources; the rendered icons of the game (packages/catalog/generated) do not: they
// are the game's artwork, and the application reads the icons from the game the user has installed.
//
// The bundle is signed ad hoc, here and not by the builder, which would take a certificate from the keychain when it finds
// one. Ad hoc is what macOS on Apple silicon needs to start the application at all. It is not notarized: on another machine
// Gatekeeper asks before the first start.
import { build, Platform } from "electron-builder";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_ID, APP_NAME } from "../apps/desktop/src/ipc.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const stage = resolve(root, ".runtime/package/app");
const output = resolve(root, "release");
const require = createRequire(import.meta.url);

const USAGE = "Usage: node scripts/package.mjs [--dmg]";

function fail(message) {
  console.error(`package: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(USAGE);
  process.exit(0);
}
const unknown = args.filter((arg) => arg !== "--dmg");
if (unknown.length > 0) fail(`unknown option ${unknown.join(" ")}\n${USAGE}`);
if (process.platform !== "darwin") fail("only macOS is packaged so far");
if (!existsSync(join(dist, "main.cjs"))) fail("dist/main.cjs is missing. Run `npm run build` first.");

const project = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const electron = require("electron/package.json");

// The staged application: the bundles and what Electron and the builder read from a package.json.
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(dist, join(stage, "dist"), { recursive: true, filter: (source) => !source.endsWith(".map") });
const manifest = { name: "face", productName: APP_NAME, version: project.version, description: project.description, author: project.author, license: project.license, main: "dist/main.cjs" };
writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");

const examples = resolve(root, "examples");
if (!readdirSync(examples).some((name) => name.endsWith(".faceproj"))) fail("examples/ has no project. Run `npm run examples` first.");

const icon = resolve(root, "apps/desktop/assets/icon.icns");
const targets = ["dir", ...(args.includes("--dmg") ? ["dmg"] : [])];

/** Runs when the bundle is complete and before a disk image is made of it. */
function finishBundle({ appOutDir }) {
  const bundle = join(appOutDir, `${APP_NAME}.app`);
  // The application Electron shows when it is started without one; ours is app.asar.
  rmSync(join(bundle, "Contents/Resources/default_app.asar"), { force: true });
  execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", bundle], { stdio: "inherit" });
}

// The builder signs with a certificate of the keychain when it finds one, whatever the configuration says.
process.env.CSC_IDENTITY_AUTO_DISCOVERY = "false";

await build({
  targets: Platform.MAC.createTarget(targets),
  // The staged application is the project: from the repository the builder would pack the dependencies of the workspace as well.
  projectDir: stage,
  publish: "never",
  config: {
    appId: APP_ID,
    productName: APP_NAME,
    copyright: `Copyright (c) 2026 ${project.author}`,
    directories: { output },
    // The staged application has no dependencies, but the builder finds those of the workspace above it: none of them is packed.
    files: ["dist/**", "package.json", "!**/node_modules/**"],
    extraResources: [{ from: examples, to: "examples", filter: ["*.faceproj"] }],
    electronVersion: electron.version,
    electronDist: resolve(dirname(require.resolve("electron/package.json")), "dist"),
    // Nothing to rebuild and nothing to look up: the staged application has no dependencies.
    npmRebuild: false,
    nodeGypRebuild: false,
    mac: {
      category: "public.app-category.developer-tools",
      // Not signed by the builder: `finishBundle` signs ad hoc, without a certificate and without the keychain.
      identity: null,
      ...(existsSync(icon) ? { icon } : {}),
    },
    dmg: { title: APP_NAME },
    afterPack: finishBundle,
  },
});

const architecture = process.arch === "arm64" ? "mac-arm64" : "mac";
const bundle = join(output, architecture, `${APP_NAME}.app`);
if (!existsSync(bundle)) fail(`the builder did not write ${relative(root, bundle)}`);
// A bundle whose signature does not hold is killed at its start on Apple silicon; say so here and not there.
execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle], { stdio: "inherit" });
console.log(`package: ${relative(root, bundle)}`);
