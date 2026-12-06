#!/usr/bin/env node
// Records fixture F-31 from the locally installed game with the mod "Compakt circuits" (compaktcircuit) switched on: how the
// mod stores the circuit of a processor in a blueprint. What the game and the mod export for a processor of each size built from
// a blueprint written by hand, for one wired from outside, for one that holds a nested processor and for one inside a book; and
// what they make of blueprints a tool other than the game would write: `blueprint` against `circuits`, a model with another
// circuit, entities renumbered, tags of ours, a circuit beyond the editing area, connection points with missing, repeated and
// impossible indexes, an export of the game with a constant changed, and what the editor's own code wrote into such exports
// (lib/compaktCircuitEdits.ts: untouched, edited, into a nested processor, with a model, with lamps). The cases are in lib/compaktCircuitCases.mjs, the
// scenario is compakt-circuit.lua, and compakt-circuit-hook.lua is appended to the control.lua of the probe's copy of the mod
// (see there). The game runs twice, the second time with what the first one exported, with the base game, the mod and the mods
// it requires, headless and sandboxed like the catalog dump (tools/catalog/lib/dump.mjs).
//
// The mod is read from COMPAKT_CIRCUIT_MOD (a zip or a directory) and what it requires from the zips in FACTORIO_MODS; both are
// only read, and copied into .runtime/game-probe/compakt-circuit, where all game state goes too. Nothing is downloaded.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { configIni, gameArguments } from "../catalog/lib/commands.ts";
import { locateGame, runGame } from "../catalog/lib/dump.mjs";
import { editInputs, editorCases, firstCases, loadEdits, secondCases } from "./lib/compaktCircuitCases.mjs";
import { buildFixture, fixtureErrors, serialiseFixture, summarise } from "./lib/compaktCircuitFixture.mjs";
import { installMods } from "./lib/compaktCircuitMods.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
// A folder of its own: the other probes keep their game state next to it, and they may run at the same time.
const PROBE_ROOT = path.join(ROOT, ".runtime", "game-probe", "compakt-circuit");
const FIXTURE = path.join(ROOT, "tests", "fixtures", "game", "F-31-compakt-circuit.json");
const SCENARIO = "face-compakt-circuit";
const OUTPUT = "face-compakt-circuit.json";
const ERROR_OUTPUT = "face-compakt-circuit-error.txt";
const MOD = process.env.COMPAKT_CIRCUIT_MOD ?? path.join(os.homedir(), "factorio", "other", "compaktcircuit", "compaktcircuit_2.2.0.zip");
const MODS = process.env.FACTORIO_MODS ?? path.join(os.homedir(), "Library", "Application Support", "factorio", "mods");
const SOURCE =
  "Recorded from the game by tools/game-probe/compakt-circuit.mjs with the mod switched on: LuaItemStack.import_stack, build_blueprint, create_blueprint and export_stack, LuaEntity.silent_revive with raise_revive, " +
  "the mod's event on_script_setup_blueprint, LuaEntity.get_signals and LuaWireConnector.connections; the mod's editor through the remote interface of tools/game-probe/compakt-circuit-hook.lua.";
// The game gives up after this many ticks. A step takes one, and a case that stores a model waits until the game is older than the first run was.
const TICKS = 20000;
// The user's own game writes to the watched folders while it runs; such a run proves nothing and is repeated.
const ATTEMPTS = 5;

const USAGE = `Usage: node tools/game-probe/compakt-circuit.mjs [--check]

  --check   fail if ${path.relative(ROOT, FIXTURE)} differs from what the game says; write nothing

Environment: FACTORIO_BIN, FACTORIO_DATA (as for tools/catalog/generate.mjs); COMPAKT_CIRCUIT_MOD, the mod as a zip or a directory
(default: factorio/other/compaktcircuit/compaktcircuit_2.2.0.zip in the home directory); FACTORIO_MODS, the folder with the zips
of the mods it requires (default: the game's own folder of mods). All game state goes to .runtime/game-probe/compakt-circuit.`;

function fail(message) {
  console.error(`compakt-circuit: ${message}`);
  process.exit(1);
}

/** JSON in ASCII only, so that the Lua file is the same bytes whatever reads it. */
const asciiJson = (value) => JSON.stringify(value).replace(/[^\x00-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** What the game records for `cases`; `name` is what the log of the run is called. */
function record(game, dumpRoot, setDir, cases, name) {
  const json = asciiJson(cases);
  // A long string ends at the first `]==]`; base64 and JSON of ours have none, and a check costs nothing.
  if (json.includes("]==]")) throw new Error("the cases contain ']==]', which ends the Lua string they are passed in");
  const scenarioDir = path.join(setDir, "scenarios", SCENARIO);
  fs.mkdirSync(scenarioDir, { recursive: true });
  fs.writeFileSync(path.join(scenarioDir, "control.lua"), `local CASES_JSON = [==[${json}]==]\n${fs.readFileSync(path.join(import.meta.dirname, "compakt-circuit.lua"), "utf8")}`);
  const outputFile = path.join(setDir, "script-output", OUTPUT);
  const errorFile = path.join(setDir, "script-output", ERROR_OUTPUT);
  for (const file of [outputFile, errorFile]) fs.rmSync(file, { force: true });
  const args = gameArguments(path.join(setDir, "config", "config.ini"), path.join(setDir, "mods"), ["--test-scenario", SCENARIO, "--test-ticks", String(TICKS)]);
  for (let attempt = 1; ; attempt++) {
    try {
      const run = runGame({ ...game, dumpRoot, cwd: setDir, args, sandbox: true, label: name, log: (line) => console.log(`  ${line}`) });
      fs.writeFileSync(path.join(setDir, `${name}.log`), run.output);
      break;
    } catch (error) {
      if (fs.existsSync(errorFile)) fail(`the scenario failed: ${fs.readFileSync(errorFile, "utf8")}`);
      if (!String(error.message).startsWith("Isolation violated") || attempt === ATTEMPTS) throw error;
      console.log(`compakt-circuit: something else wrote to the game's folders during attempt ${attempt} of ${ATTEMPTS}; running again`);
    }
  }
  if (!fs.existsSync(outputFile)) fail(`the game did not write ${OUTPUT}`);
  const recorded = JSON.parse(fs.readFileSync(outputFile, "utf8"));
  fs.copyFileSync(outputFile, path.join(setDir, `${name}.json`));
  return recorded;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) return console.log(USAGE);
  const unknown = args.filter((arg) => arg !== "--check");
  if (unknown.length) fail(`unknown option ${unknown.join(" ")}\n\n${USAGE}`);
  if (process.platform !== "darwin" || !fs.existsSync("/usr/bin/sandbox-exec")) fail("the probe runs the game under sandbox-exec, which only macOS has");

  fs.mkdirSync(PROBE_ROOT, { recursive: true });
  const dumpRoot = fs.realpathSync(PROBE_ROOT);
  const setDir = path.join(dumpRoot, "set");
  const game = locateGame();
  const mods = installMods({ source: MOD, dependencyFolder: MODS, modDir: path.join(setDir, "mods"), hook: fs.readFileSync(path.join(import.meta.dirname, "compakt-circuit-hook.lua"), "utf8") });
  fs.mkdirSync(path.join(setDir, "config"), { recursive: true });
  fs.writeFileSync(path.join(setDir, "config", "config.ini"), configIni(game.dataDir, setDir));

  const sent = { first: firstCases() };
  const first = record(game, dumpRoot, setDir, sent.first, "first");
  // What the editor's own code makes of the exports of the first run: read, changed and written as its session does it.
  const edits = await loadEdits(dumpRoot);
  sent.second = [...secondCases(first), ...editorCases(first, edits.editCases(editInputs(first, edits.EDIT_INPUTS)))];
  const second = record(game, dumpRoot, setDir, sent.second, "second");
  const recorded = buildFixture({ first, second, sent, mods, source: SOURCE });
  const text = serialiseFixture(recorded);
  const relative = path.relative(ROOT, FIXTURE);
  const same = fs.existsSync(FIXTURE) && fs.readFileSync(FIXTURE, "utf8") === text;
  if (args.includes("--check")) {
    if (!same) fail(`${relative} is not what Factorio ${recorded.gameVersion} and ${recorded.mod.name} ${recorded.mod.version} say`);
  } else if (!same) {
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, text);
  }
  console.log(`compakt-circuit: Factorio ${recorded.gameVersion}, ${recorded.mod.name} ${recorded.mod.version}, ${recorded.samples.length} samples and ${recorded.cases.length} cases; ${relative} ${same ? "is up to date" : "written"}`);
  for (const line of summarise(recorded)) console.log(`  ${line}`);
  // A step the game or the mod refused is a finding, not a failed recording: it is in the fixture.
  const errors = fixtureErrors(recorded);
  if (errors.length) console.log(`compakt-circuit: the game or the mod could not do ${errors.length} ${errors.length === 1 ? "step" : "steps"}:\n  ${errors.join("\n  ")}`);
}

try {
  await main();
} catch (error) {
  fail(error.stack ?? String(error));
}
