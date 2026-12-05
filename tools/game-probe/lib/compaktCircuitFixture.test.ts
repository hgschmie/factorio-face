// The pure part of the compakt circuit probe: the mod directory it prepares, the cases it sends and the pieces of the fixture. The library is plain .mjs, loaded as in tools/catalog.
import { strToU8, zipSync } from "fflate";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

interface Step { op: string; string?: string; as?: string; [key: string]: unknown }
interface Case { label: string; asks: string; steps: Step[]; compare?: { with: string; as: string } }
interface Mods { mod: { name: string; version: string }; dependencies: { name: string; version: string }[] }
type Blueprint = { blueprint: { entities: { entity_number: number; name: string; tags?: Record<string, unknown> }[]; wires?: number[][] } };

const load = async <T>(file: string): Promise<T> => (await import(/* @vite-ignore */ new URL(file, import.meta.url).href)) as T;
const { encodeString, firstCases, secondCases, innerCircuit, nestingCircuit, PROCESSOR_NAMES, IOPOINT } = await load<{
  encodeString(data: unknown): string;
  firstCases(): Case[];
  secondCases(first: { cases: { label: string; steps: { as?: string; string?: string }[] }[] }): Case[];
  innerCircuit(options?: Record<string, unknown>): Blueprint;
  nestingCircuit(nested?: Record<string, unknown>, a?: number): Blueprint;
  PROCESSOR_NAMES: string[];
  IOPOINT: string;
}>("./compaktCircuitCases.mjs");
const { differences, expand } = await load<{ differences(was: unknown, is: unknown): { path: string; was?: unknown; is?: unknown }[]; expand(data: unknown): unknown }>("./compaktCircuitFixture.mjs");
const { installMods } = await load<{ installMods(options: { source: string; dependencyFolder: string; modDir: string; hook: string }): Mods }>("./compaktCircuitMods.mjs");
const { decodeString } = await load<{ decodeString(text: string): unknown }>("./blueprintFixture.mjs");

const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "face-compakt-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("the mod directory of the probe", () => {
  const info = JSON.stringify({ name: "compaktcircuit", version: "2.2.0", dependencies: ["base >= 2.1.7", "? DisplayPlatesForked", "flib >= 0.17.0", "? even-pickier-dollies"] });
  const sourceDir = join(scratch, "source");
  mkdirSync(join(sourceDir, "scripts"), { recursive: true });
  mkdirSync(join(sourceDir, ".git"));
  writeFileSync(join(sourceDir, "info.json"), info);
  writeFileSync(join(sourceDir, "control.lua"), 'require("scripts.processor")\n');
  writeFileSync(join(sourceDir, "scripts", "processor.lua"), "-- processor\n");
  writeFileSync(join(sourceDir, ".git", "HEAD"), "ref\n");
  writeFileSync(join(sourceDir, "compaktcircuit_2.2.0.zip"), "not copied");
  const zipped = join(scratch, "compaktcircuit_2.2.0.zip");
  writeFileSync(zipped, zipSync({ "compaktcircuit_2.2.0/info.json": strToU8(info), "compaktcircuit_2.2.0/control.lua": strToU8('require("scripts.processor")\n'), "compaktcircuit_2.2.0/scripts/processor.lua": strToU8("-- processor\n") }));
  const folder = join(scratch, "mods");
  mkdirSync(folder);
  for (const file of ["flib_0.16.5.zip", "flib_0.17.2.zip", "flib_0.17.10.zip", "flibber_9.9.9.zip", "other_1.0.0.zip"]) writeFileSync(join(folder, file), file);

  it.each([["a directory", sourceDir], ["a zip", zipped]])("copies the mod from %s with the hook after its control.lua, and the newest dependency that fits", (_kind, source) => {
    const modDir = join(scratch, "installed");
    expect(installMods({ source, dependencyFolder: folder, modDir, hook: "-- hook\n" })).toEqual({ mod: { name: "compaktcircuit", version: "2.2.0" }, dependencies: [{ name: "flib", version: "0.17.10" }] });
    expect(readdirSync(modDir).sort()).toEqual(["compaktcircuit_2.2.0", "flib_0.17.10.zip", "mod-list.json"]);
    expect(readFileSync(join(modDir, "compaktcircuit_2.2.0", "control.lua"), "utf8")).toBe('require("scripts.processor")\n\n-- hook\n');
    expect(readdirSync(join(modDir, "compaktcircuit_2.2.0")).sort()).toEqual(["control.lua", "info.json", "scripts"]);
    const enabled = (JSON.parse(readFileSync(join(modDir, "mod-list.json"), "utf8")) as { mods: { name: string; enabled: boolean }[] }).mods.filter((mod) => mod.enabled).map((mod) => mod.name);
    expect(enabled).toEqual(["base", "compaktcircuit", "flib"]);
    // The source is only read.
    expect(readFileSync(join(sourceDir, "control.lua"), "utf8")).toBe('require("scripts.processor")\n');
  });

  it("stops when a required mod is not in the folder, and names it", () => {
    const empty = join(scratch, "no-mods");
    mkdirSync(empty);
    const modDir = join(scratch, "not-installed");
    expect(() => installMods({ source: sourceDir, dependencyFolder: empty, modDir, hook: "" })).toThrow(/requires flib >= 0\.17\.0/);
    expect(existsSync(modDir)).toBe(false);
    expect(() => installMods({ source: join(scratch, "nowhere"), dependencyFolder: folder, modDir, hook: "" })).toThrow(/COMPAKT_CIRCUIT_MOD/);
  });
});

describe("the cases of the probe", () => {
  const first = firstCases();

  it("have a label of their own and a question each, and name every export a later step or the fixture asks for", () => {
    expect(new Set(first.map((entry) => entry.label)).size).toBe(first.length);
    expect(first.every((entry) => entry.asks.length > 0 && entry.steps.length > 0)).toBe(true);
    for (const name of PROCESSOR_NAMES) expect(first.find((entry) => entry.label === `sample: ${name}`)!.steps.some((step) => step.op === "blueprint" && step.as === "plain")).toBe(true);
  });

  it("write blueprints by hand whose wires and proc_index name entities that are there", () => {
    for (const circuit of [innerCircuit(), innerCircuit({ extras: false }), nestingCircuit()]) {
      const { entities, wires } = circuit.blueprint;
      expect(entities.map((entity) => entity.entity_number)).toEqual(entities.map((_entity, index) => index + 1));
      expect(wires!.every(([from, , to]) => from! >= 1 && from! <= entities.length && to! >= 1 && to! <= entities.length)).toBe(true);
    }
    const { entities } = nestingCircuit().blueprint;
    for (const point of entities.filter((entity) => entity.name === IOPOINT)) expect(PROCESSOR_NAMES).toContain(entities[(point.tags!.proc_index as number) - 1]!.name);
  });

  it("make the second run from exports of the first: a constant changed, entities in another order with their wires", () => {
    const nested = encodeString({ blueprint: { entities: [{ entity_number: 1, name: PROCESSOR_NAMES[0], position: { x: 0, y: 0 }, tags: { blueprint: encodeString(nestingCircuit()), circuits: "[]" } }] } });
    const plain = encodeString({ blueprint: { entities: [{ entity_number: 1, name: PROCESSOR_NAMES[0], position: { x: 0, y: 0 }, tags: { blueprint: encodeString(innerCircuit()) } }], wires: [] } });
    const second = secondCases({ cases: [{ label: `sample: ${PROCESSOR_NAMES[0]}`, steps: [{ as: "plain", string: plain }, { as: "wired", string: plain }, { as: "book", string: plain }] }, { label: "sample: nested processor", steps: [{ as: "nested", string: nested }] }] });
    const sentInner = (label: string): Blueprint => {
      const outer = decodeString(second.find((entry) => entry.label === label)!.steps.find((step) => step.op === "import")!.string!) as Blueprint;
      expect(outer.blueprint.entities[0]!.tags!.circuits).toBeUndefined();
      return decodeString(outer.blueprint.entities[0]!.tags!.blueprint as string) as Blueprint;
    };
    expect(JSON.stringify(sentInner("h: a constant changed outside the game"))).toContain('"name":"signal-A","quality":"normal","comparator":"=","count":11');
    const reversed = sentInner("e: entities in reverse order, renumbered").blueprint;
    expect(reversed.entities.map((entity) => [entity.entity_number, entity.name.replace("compaktcircuit-", ""), entity.tags?.proc_index])).toEqual([
      [1, "constant-combinator", undefined], [2, "internal_iopoint", undefined], [3, "iopoint", 5], [4, "iopoint", 5], [5, "processor_1x1", undefined], [6, "internal_iopoint", undefined],
    ]);
    expect(reversed.wires).toEqual([[6, 1, 4, 1], [3, 1, 2, 1], [3, 2, 2, 2], [1, 1, 2, 1]]);
    expect(sentInner("e: proc_index left behind").blueprint.entities.map((entity) => entity.tags?.proc_index)).toEqual([undefined, undefined, 2, 2, undefined, undefined]);
    expect(sentInner("e: numbers with gaps").blueprint.entities.map((entity) => [entity.entity_number, entity.tags?.proc_index])).toEqual([[10, undefined], [20, undefined], [30, 20], [40, 20], [50, undefined], [60, undefined]]);
  });
});

describe("the pieces of the fixture", () => {
  it("expand puts the JSON of every inner blueprint string in its place, at any depth and in a book", () => {
    const inner = { blueprint: { entities: [{ entity_number: 1, name: "constant-combinator" }] } };
    const middle = { blueprint: { entities: [{ entity_number: 1, name: "compaktcircuit-processor_1x1", tags: { blueprint: encodeString(inner), tick: 3 } }] } };
    const outer = { blueprint: { entities: [{ entity_number: 1, name: "compaktcircuit-processor", tags: { blueprint: encodeString(middle) } }, { entity_number: 2, name: "small-lamp" }] } };
    const expanded = { blueprint: { entities: [{ entity_number: 1, name: "compaktcircuit-processor", tags: { blueprint: { blueprint: { entities: [{ entity_number: 1, name: "compaktcircuit-processor_1x1", tags: { blueprint: inner, tick: 3 } }] } } } }, { entity_number: 2, name: "small-lamp" }] } };
    expect(expand(outer)).toEqual(expanded);
    expect(expand({ blueprint_book: { blueprints: [{ ...outer, index: 0 }], item: "blueprint-book" } })).toEqual({ blueprint_book: { blueprints: [{ ...expanded, index: 0 }], item: "blueprint-book" } });
    expect(expand({ blueprint: { entities: [{ entity_number: 1, name: "x", tags: { blueprint: "nonsense" } }] } })).toMatchObject({ blueprint: { entities: [{ tags: { blueprint: "nonsense", unreadable: expect.stringContaining("not a blueprint string") } }] } });
  });

  it("differences names every place two values differ at", () => {
    expect(differences({ a: [1, { b: 2 }], c: "x" }, { a: [1, { b: 2 }], c: "x" })).toEqual([]);
    expect(differences({ a: [1, { b: 2 }], c: "x", d: 1 }, { a: [1, { b: 3 }, 4], c: "x" })).toEqual([{ path: "a[1].b", was: 2, is: 3 }, { path: "a[2]", is: 4 }, { path: "d", was: 1 }]);
  });
});
