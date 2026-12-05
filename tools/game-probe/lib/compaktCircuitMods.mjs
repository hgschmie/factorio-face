// The mod directory of the compakt circuit probe: a copy of the mod with the probe's hook appended to its control.lua, and the
// mods it cannot do without, copied from a folder of mods. Everything is read where it is and written below `modDir` alone.
import { unzipSync } from "fflate";
import fs from "node:fs";
import path from "node:path";
import { STANDARD_MODULES, parseDependency } from "../../catalog/lib/dump.mjs";

const versionOrder = (a, b) => a.split(".").map(Number).reduce((order, part, at) => order || part - Number(b.split(".")[at] ?? 0), 0);

/** The files of a mod, as { "control.lua": bytes, ... }: of a zip without the folder it has them in, of a directory without what a mod is not made of. */
function modFiles(source) {
  if (fs.statSync(source).isFile()) return Object.fromEntries(Object.entries(unzipSync(fs.readFileSync(source))).filter(([name]) => !name.endsWith("/")).map(([name, bytes]) => [name.slice(name.indexOf("/") + 1), bytes]));
  const files = {};
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name.endsWith(".zip")) continue;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
      else files[`${prefix}${entry.name}`] = fs.readFileSync(path.join(dir, entry.name));
    }
  };
  walk(source, "");
  return files;
}

/** The newest `<name>_<version>.zip` of `folder` that `constraint` (">= 0.17.0", or nothing) allows, as { file, version }. */
function findDependency(folder, name, constraint) {
  const [, operator, wanted] = /^(>=|>|=)\s*([\d.]+)$/.exec(constraint) ?? [];
  if (constraint && !operator) throw new Error(`the probe cannot read the version constraint '${constraint}' of ${name}`);
  const allowed = (version) => !operator || { ">=": (order) => order >= 0, ">": (order) => order > 0, "=": (order) => order === 0 }[operator](versionOrder(version, wanted));
  const found = (fs.existsSync(folder) ? fs.readdirSync(folder) : [])
    .map((file) => ({ file, match: /^(.+)_(\d+\.\d+\.\d+)\.zip$/.exec(file) }))
    .filter(({ match }) => match && match[1] === name && allowed(match[2]))
    .map(({ file, match }) => ({ file: path.join(folder, file), version: match[2] }))
    .sort((a, b) => versionOrder(b.version, a.version));
  return found[0];
}

/**
 * Fills `modDir` anew: the mod of `source` (a zip or a directory) as a directory with `hook` (Lua source) appended to its
 * control.lua, every mod it requires as the zip found in `dependencyFolder`, and a mod-list.json that switches on the base game
 * and these. Returns { mod: { name, version }, dependencies: [{ name, version }] }; throws for a dependency that is not there.
 */
export function installMods({ source, dependencyFolder, modDir, hook }) {
  if (!fs.existsSync(source)) throw new Error(`the mod is not at ${source} (set COMPAKT_CIRCUIT_MOD)`);
  const files = modFiles(source);
  if (!files["info.json"] || !files["control.lua"]) throw new Error(`${source} has no info.json or no control.lua`);
  const info = JSON.parse(Buffer.from(files["info.json"]).toString("utf8"));
  const required = info.dependencies.map(parseDependency).filter((dependency) => dependency.kind === "required" && !STANDARD_MODULES.includes(dependency.name));
  const dependencies = required.map(({ name, constraint }) => {
    const found = findDependency(dependencyFolder, name, constraint);
    if (!found) throw new Error(`${info.name} requires ${name} ${constraint}, and no ${name}_<version>.zip that fits is in the folder of mods (set FACTORIO_MODS)`);
    return { name, ...found };
  });

  fs.rmSync(modDir, { recursive: true, force: true });
  const target = path.join(modDir, `${info.name}_${info.version}`);
  for (const [name, bytes] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true });
    fs.writeFileSync(path.join(target, name), bytes);
  }
  fs.appendFileSync(path.join(target, "control.lua"), `\n${hook}`);
  for (const { file } of dependencies) fs.copyFileSync(file, path.join(modDir, path.basename(file)));
  const enabled = ["base", info.name, ...dependencies.map((dependency) => dependency.name)];
  const listed = [...new Set([...STANDARD_MODULES, ...enabled])];
  fs.writeFileSync(path.join(modDir, "mod-list.json"), JSON.stringify({ mods: listed.map((name) => ({ name, enabled: enabled.includes(name) })) }, null, 2) + "\n");
  return { mod: { name: info.name, version: info.version }, dependencies: dependencies.map(({ name, version }) => ({ name, version })) };
}
