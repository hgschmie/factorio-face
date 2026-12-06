// Compakt circuits: listing, reading and writing the circuit of a processor (src/compakt.ts), held against what the game and the
// mod recorded in fixture F-31 (tests/fixtures/game/F-31-compakt-circuit.json; docs/factorio-audit.md 16) and against hostile data.
import { existsSync, readFileSync } from "node:fs";
import { strToU8, zlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  checkCompaktCircuit, compaktLampTags, isCompaktPath, listCompaktCircuits, MAX_PROCESSOR_DEPTH, PROCESSOR_POINTS, readCompaktCircuit, replaceCompaktCircuit,
  type CompaktEdit, type CompaktEntry, type CompaktPath, type CompaktRead,
} from "../src/compakt.ts";
import { decodeBlueprintString, encodeBlueprintString, importBlueprint, packVersion, type Blueprint } from "../src/index.ts";

type Tags = Record<string, unknown>;
interface Position { readonly x: number; readonly y: number }
interface Entity { readonly entity_number: number; readonly name: string; readonly position: Position; readonly tags?: Tags; readonly control_behavior?: unknown }
interface Body { readonly entities: readonly Entity[]; readonly wires?: readonly unknown[]; readonly label?: string; readonly icons?: unknown; readonly version: number }
interface Exported { readonly blueprint: Body }
interface Step { readonly op: string; readonly sent?: Exported; readonly exported?: Exported }
interface Case { readonly label: string; readonly steps: readonly Step[] }
interface Sample { readonly name: string; readonly string: string; readonly exported: Record<string, unknown>; readonly expanded: Record<string, unknown> }
interface Fixture { readonly gameVersion: string; readonly mod: { readonly name: string; readonly version: string }; readonly samples: readonly Sample[]; readonly cases: readonly Case[] }

const FIXTURE = new URL("../../../tests/fixtures/game/F-31-compakt-circuit.json", import.meta.url);
const fixture = existsSync(FIXTURE) ? (JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture) : undefined;

const VERSION = packVersion(2, 1, 26);
const LARGE = "compaktcircuit-processor", SMALL = "compaktcircuit-processor_1x1", EIGHT = "compaktcircuit-processor-1x1_8";
const INTERNAL = "compaktcircuit-internal_iopoint";
const at = (...processors: number[]): CompaktPath => ({ item: [], processors });

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/** Blueprint data with every `tags.blueprint` that is a string decoded in place, as the fixture's `expanded` has it. */
function expand(data: unknown): unknown {
  if (Array.isArray(data)) return data.map(expand);
  if (typeof data !== "object" || data === null) return data;
  return Object.fromEntries(Object.entries(data).map(([key, value]) => {
    if (key !== "tags" || typeof (value as Tags | null)?.blueprint !== "string") return [key, expand(value)];
    const decoded = decodeBlueprintString((value as Tags).blueprint as string);
    if (!decoded.ok) throw new Error(`an inner blueprint does not decode: ${decoded.message}`);
    return [key, { ...(value as Tags), blueprint: expand(decoded.data) }];
  }));
}

/** The reverse: every `tags.blueprint` that is an object encoded, the innermost first. What the probe sent to the game. */
function collapse<T>(data: T): T {
  if (Array.isArray(data)) return data.map(collapse) as T;
  if (typeof data !== "object" || data === null) return data;
  return Object.fromEntries(Object.entries(data).map(([key, value]) => {
    const inner = key === "tags" ? (value as Tags | null)?.blueprint : undefined;
    return typeof inner === "object" && inner !== null ? [key, { ...(value as Tags), blueprint: encodeBlueprintString(collapse(inner)) }] : [key, collapse(value)];
  })) as T;
}

const read = (result: CompaktRead): Extract<CompaktRead, { ok: true }> => {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result;
};
const done = (result: CompaktEdit): Extract<CompaktEdit, { ok: true }> => {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result;
};
const codeOf = (result: CompaktRead | CompaktEdit): string => (result.ok ? "ok" : result.code);
const bodyOf = (result: CompaktRead): Blueprint => (read(result).data as unknown as { blueprint: Blueprint }).blueprint;
const row = (entry: CompaktEntry): unknown[] => [entry.path.item, entry.path.processors, entry.name, entry.blueprintLabel, entry.entities, entry.problem?.code ?? "ok"];

const constant = (number: number, x: number, count = 1): Entity => ({
  entity_number: number, name: "constant-combinator", position: { x, y: 0.5 },
  control_behavior: { sections: { sections: [{ index: 1, filters: [{ index: 1, type: "virtual", name: "signal-A", quality: "normal", comparator: "=", count }] }] } },
});
const iopoint = (number: number, x: number, index?: unknown): Entity => ({ entity_number: number, name: INTERNAL, position: { x, y: 0.5 }, ...(index !== undefined && { tags: { index, label: "p" } }) });
const blueprint = (entities: readonly unknown[], extra: object = {}): Blueprint => ({ item: "blueprint", entities, version: VERSION, ...extra }) as unknown as Blueprint;
const processor = (number: number, tags: unknown, name = LARGE): Record<string, unknown> => ({ entity_number: number, name, position: { x: number * 3, y: 0 }, variation: 1, ...(tags !== undefined && { tags }) });
const holding = (inner: unknown, tags: Tags = {}, name = LARGE): Record<string, unknown> => processor(1, { blueprint: encodeBlueprintString({ blueprint: inner }), ...tags }, name);
/** A zlib stream of bytes that the decoder did not write. */
const stringOf = (bytes: Uint8Array): string => `0${Buffer.from(zlibSync(bytes)).toString("base64")}`;

const CIRCUIT = blueprint([iopoint(1, 0.5, 1), constant(2, 1.5)], { wires: [[1, 1, 2, 1]], label: "Inner", description: "kept", icons: [{ signal: { name: "small-lamp" }, index: 1 }] });
const NEW = blueprint([iopoint(1, 0.5, 2), constant(2, 2.5, 7)], { wires: [[1, 2, 2, 2]], label: "New", icons: [{ signal: { name: "constant-combinator" }, index: 1 }] });
// Frozen through and through: a function that changed what it is given would throw.
const ROOT = deepFreeze({
  blueprint: blueprint(
    [
      { entity_number: 1, name: "compaktcircuit-iopoint", position: { x: -0.8, y: 0.8 } },
      holding(blueprint([iopoint(1, 0.5, 1), holding(CIRCUIT, { tick: 5, model: "m", circuits: "[]", ours: { a: 1 } }, SMALL), constant(3, 4.5)], { label: "Outer" }), { input_values: "{}", tick: 40, value_id: 3, circuits: "[1]" }),
      { ...holding(CIRCUIT, { tick: 9 }), entity_number: 3 },
    ],
    { wires: [[1, 1, 2, 1]], label: "Root" },
  ),
});

describe("compakt circuits: the path", () => {
  it("is two lists of numbers", () => {
    expect(isCompaktPath({ item: [], processors: [0] })).toBe(true);
    expect(isCompaktPath({ item: [1, 2], processors: [], more: 1 })).toBe(true);
    for (const junk of [undefined, null, 1, "x", [], {}, { item: [] }, { processors: [] }, { item: [0], processors: ["0"] }, { item: 1, processors: [] }]) expect(isCompaktPath(junk)).toBe(false);
  });
});

describe("compakt circuits: listing", () => {
  it("lists every processor with what it says of itself and of its circuit, a nested one behind the one around it", () => {
    const entries = listCompaktCircuits(ROOT);
    expect(entries.map(row)).toEqual([[[], [1], LARGE, "Outer", 3, "ok"], [[], [1, 1], SMALL, "Inner", 2, "ok"], [[], [2], LARGE, "Inner", 2, "ok"]]);
    expect(entries[1]).toEqual({ path: at(1, 1), name: SMALL, points: 4, position: { x: 3, y: 0 }, model: "m", blueprintLabel: "Inner", entities: 2 });
    expect(listCompaktCircuits({ blueprint: blueprint([holding(blueprint([]), { model: 7, label: "shown" })]) })).toMatchObject([{ label: "shown", blueprintLabel: "", entities: 0 }]);
  });

  it("goes through a book and the books in it, and lists nothing for planners and junk", () => {
    const book = { blueprint_book: { blueprints: [{ index: 0, upgrade_planner: {} }, { index: 1, "blueprint-book": { blueprints: [7, ROOT] } }, { index: 2, blueprint: blueprint([holding(CIRCUIT)]) }] } };
    expect(listCompaktCircuits(book).map((entry) => [entry.path.item, entry.path.processors])).toEqual([[[1, 1], [1]], [[1, 1], [1, 1]], [[1, 1], [2]], [[2], [0]]]);
    for (const none of [undefined, 7, {}, { blueprint: 1 }, { blueprint: {} }, { blueprint: { entities: 5 } }, { upgrade_planner: {} }, { blueprint_book: {} }]) expect(listCompaktCircuits(none)).toEqual([]);
  });

  it("lists a processor whose circuit cannot be read with the reason, and does not enter it", () => {
    const entities = [
      processor(1, undefined), processor(2, { blueprint: 5 }), processor(3, { circuits: "[]" }), processor(4, { blueprint: "0eJw" }), processor(5, { blueprint: encodeBlueprintString({ blueprint_book: {} }) }),
      processor(6, { blueprint: encodeBlueprintString({ other: 1 }) }), processor(7, "tags"), processor(8, { blueprint: false, circuits: false }),
    ];
    const entries = listCompaktCircuits({ blueprint: blueprint(entities) });
    expect(entries.map((entry) => entry.problem?.code)).toEqual(["no-circuit", "no-circuit", "circuits-only", "invalid-compression", "not-a-blueprint", "not-a-blueprint", "no-circuit", "no-circuit"]);
    expect(entries.map((entry) => entry.problem?.message)).toEqual([
      "The processor has no circuit: its tag 'blueprint' is missing or not a text",
      "The processor has no circuit: its tag 'blueprint' is missing or not a text",
      "The processor has the tag 'circuits' and no tag 'blueprint': the mod builds it empty",
      "Inside the processor: The blueprint string is damaged or incomplete: it cannot be unpacked",
      "The tag 'blueprint' of the processor holds a blueprint book, not a blueprint",
      "The tag 'blueprint' of the processor holds no blueprint",
      "The processor has no circuit: its tag 'blueprint' is missing or not a text",
      "The processor has no circuit: its tag 'blueprint' is missing or not a text",
    ]);
    for (const entry of entries) expect(codeOf(readCompaktCircuit({ blueprint: blueprint(entities) }, entry.path))).toBe(entry.problem!.code);
  });
});

describe("compakt circuits: reading", () => {
  it("gives the decoded string of the processor, which the importer takes", () => {
    const { data, processor: entity } = read(readCompaktCircuit(ROOT, at(1, 1)));
    expect(data).toEqual({ blueprint: CIRCUIT });
    expect(entity).toEqual((read(readCompaktCircuit(ROOT, at(1))).data.blueprint as Body).entities[1]);
    expect(read(readCompaktCircuit(ROOT, at(1))).processor).toBe(ROOT.blueprint.entities[1]);
    const result = importBlueprint(data);
    expect(result.ok && result.circuit.entities.map((found) => found.prototype)).toEqual(["constant-combinator"]);
  });

  it("says what is wrong with a path", () => {
    const book = { blueprint_book: { blueprints: [ROOT, { index: 1, blueprint_book: {} }] } };
    expect(readCompaktCircuit(ROOT, at())).toEqual({ ok: false, code: "invalid-selection", message: "The path names no processor" });
    for (const junk of [undefined, null, 5, {}, { item: [] }, { item: "x", processors: [1] }, { item: [], processors: ["1"] }]) expect(codeOf(readCompaktCircuit(ROOT, junk as unknown as CompaktPath))).toBe("invalid-selection");
    expect(readCompaktCircuit({ upgrade: 1 }, at(1))).toEqual({ ok: false, code: "not-a-blueprint", message: "This is not a blueprint: the data holds neither a blueprint nor a blueprint book" });
    expect(readCompaktCircuit(book, at(1))).toEqual({ ok: false, code: "not-a-blueprint", message: "The item is a blueprint book, not a blueprint" });
    expect(readCompaktCircuit(book, { item: [1], processors: [1] })).toMatchObject({ code: "not-a-blueprint" });
    expect(readCompaktCircuit(book, { item: [2], processors: [1] })).toEqual({ ok: false, code: "invalid-selection", message: "The blueprint book has no such blueprint" });
    expect(readCompaktCircuit(ROOT, { item: [0], processors: [1] })).toMatchObject({ code: "invalid-selection" });
    expect(codeOf(readCompaktCircuit(book, { item: [0], processors: [1, 1] }))).toBe("ok");
    for (const index of [3, -1, 0.5, NaN]) expect(readCompaktCircuit(ROOT, at(index))).toEqual({ ok: false, code: "invalid-selection", message: "The blueprint has no such entity" });
    expect(readCompaktCircuit(ROOT, at(0))).toEqual({ ok: false, code: "not-a-processor", message: "The entity is not a compakt circuit processor" });
    expect(codeOf(readCompaktCircuit(ROOT, at(1, 0)))).toBe("not-a-processor");
    expect(codeOf(readCompaktCircuit(ROOT, at(1, 1, 0)))).toBe("not-a-processor");
  });

  it("passes every failure of the decoder on", () => {
    const bytes = (text: string): Uint8Array => strToU8(text);
    const strings: Readonly<Record<string, string>> = {
      empty: " ",
      "unsupported-encoding": "1abc",
      "invalid-base64": "0!!!!",
      "invalid-compression": "0eJw",
      "invalid-utf8": stringOf(new Uint8Array([0xff, 0xfe])),
      "invalid-json": stringOf(bytes("{")),
      "too-deep": stringOf(bytes(`{"a":${"[".repeat(70)}${"]".repeat(70)}}`)),
      "not-an-object": stringOf(bytes("[1]")),
    };
    for (const [code, string] of Object.entries(strings)) expect(codeOf(readCompaktCircuit({ blueprint: blueprint([processor(1, { blueprint: string })]) }, at(0)))).toBe(code);
    const root = { blueprint: blueprint([holding(blueprint([], { label: "x".repeat(5000) }))]) };
    expect(codeOf(readCompaktCircuit(root, at(0), { maxStringLength: 20 }))).toBe("too-long");
    expect(codeOf(readCompaktCircuit(root, at(0), { maxDecodedBytes: 1000 }))).toBe("too-large");
    expect(codeOf(readCompaktCircuit(root, at(0), { maxDepth: 1 }))).toBe("too-deep");
    // Plain JSON is a blueprint string to the game and to the decoder.
    expect(codeOf(readCompaktCircuit({ blueprint: blueprint([processor(1, { blueprint: JSON.stringify({ blueprint: CIRCUIT }) })]) }, at(0)))).toBe("ok");
  });
});

describe("compakt circuits: writing", () => {
  const tagsAt = (data: unknown, ...processors: number[]): Tags => read(readCompaktCircuit(data, at(...processors))).processor.tags as Tags;

  it("writes the circuit into the processor and encodes every level above it again", () => {
    const edit = done(replaceCompaktCircuit(ROOT, at(1, 1), NEW));
    expect(edit.path).toEqual(at(1, 1));
    expect(decodeBlueprintString(edit.string)).toEqual({ ok: true, data: edit.data });
    expect(read(readCompaktCircuit(edit.data, at(1, 1))).data).toEqual({ blueprint: NEW });
    // Around the path everything is the object it was; on it, everything but the tags of the two processors.
    const [was, is] = [ROOT.blueprint, (edit.data as unknown as typeof ROOT).blueprint];
    expect({ ...is, entities: 0 }).toEqual({ ...was, entities: 0 });
    expect(is.wires).toBe(was.wires);
    expect(is.entities[0]).toBe(was.entities[0]);
    expect(is.entities[2]).toBe(was.entities[2]);
    expect({ ...is.entities[1], tags: 0 }).toEqual({ ...was.entities[1], tags: 0 });
    const [outerWas, outerIs] = [bodyOf(readCompaktCircuit(ROOT, at(1))), bodyOf(readCompaktCircuit(edit.data, at(1)))] as unknown as [Body, Body];
    expect({ ...outerIs, entities: 0 }).toEqual({ ...outerWas, entities: 0 });
    expect([outerIs.entities[0], outerIs.entities[2]]).toEqual([outerWas.entities[0], outerWas.entities[2]]);
    expect({ ...outerIs.entities[1], tags: 0 }).toEqual({ ...outerWas.entities[1], tags: 0 });
  });

  it("drops 'circuits', and 'tick' where the processor names a model, and keeps every other tag in its place (audit 16.3)", () => {
    const edit = done(replaceCompaktCircuit(ROOT, at(1, 1), NEW));
    // The nested one names a model: no tick, so that the mod builds this circuit and not a model stored later.
    expect(Object.keys(tagsAt(edit.data, 1, 1))).toEqual(["blueprint", "model", "ours"]);
    expect(tagsAt(edit.data, 1, 1)).toMatchObject({ model: "m", ours: { a: 1 } });
    // The one around it names none: its tick is never looked at and stays.
    expect(Object.keys(tagsAt(edit.data, 1))).toEqual(["blueprint", "input_values", "tick", "value_id"]);
    expect(tagsAt(edit.data, 1)).toMatchObject({ input_values: "{}", tick: 40, value_id: 3 });
    for (const model of [null, false]) {
      const root = { blueprint: blueprint([holding(CIRCUIT, { tick: 5, model })]) };
      expect(tagsAt(done(replaceCompaktCircuit(root, at(0), NEW)).data, 0)).toMatchObject({ tick: 5 });
    }
    expect(tagsAt(done(replaceCompaktCircuit({ blueprint: blueprint([holding(CIRCUIT, { tick: 5, model: "" })]) }, at(0), NEW)).data, 0)).not.toHaveProperty("tick");
  });

  it("keeps the fields the editor does not model of the replaced circuit when asked to", () => {
    expect(bodyOf(readCompaktCircuit(done(replaceCompaktCircuit(ROOT, at(2), NEW)).data, at(2)))).toEqual(NEW);
    expect(bodyOf(readCompaktCircuit(done(replaceCompaktCircuit(ROOT, at(2), NEW, { keep: true })).data, at(2)))).toEqual({ ...NEW, description: "kept", icons: CIRCUIT.icons });
  });

  it("keeps what stands next to the blueprint in the string of a processor, and writes into a book", () => {
    const inner = encodeBlueprintString({ blueprint: CIRCUIT, beside: [1, 2] });
    const book = deepFreeze({ blueprint_book: { label: "B", blueprints: [{ index: 4, blueprint: blueprint([]) }, { index: 7, blueprint: blueprint([processor(1, { blueprint: inner })]), beside: "item" }], active_index: 1 } });
    const path = { item: [1], processors: [0] };
    const edit = done(replaceCompaktCircuit(book, path, NEW));
    expect(read(readCompaktCircuit(edit.data, path)).data).toEqual({ blueprint: NEW, beside: [1, 2] });
    expect(edit.data).toMatchObject({ blueprint_book: { label: "B", active_index: 1, blueprints: [{ index: 4 }, { index: 7, beside: "item" }] } });
    expect((edit.data as unknown as typeof book).blueprint_book.blueprints[0]).toBe(book.blueprint_book.blueprints[0]);
    expect(decodeBlueprintString(edit.string)).toEqual({ ok: true, data: edit.data });
  });

  it("refuses what it cannot read, with the code of the read", () => {
    for (const path of [at(), at(0), at(5), at(1, 0), { item: [0], processors: [1] }]) expect(codeOf(replaceCompaktCircuit(ROOT, path, NEW))).toBe(codeOf(readCompaktCircuit(ROOT, path)));
    expect(codeOf(replaceCompaktCircuit({ blueprint: blueprint([processor(1, { circuits: "[]" })]) }, at(0), NEW))).toBe("circuits-only");
  });

  it("holds every string it writes against the limit", () => {
    const edit = done(replaceCompaktCircuit(ROOT, at(1, 1), NEW));
    const lengths = [edit.string.length, (tagsAt(edit.data, 1).blueprint as string).length, (tagsAt(edit.data, 1, 1).blueprint as string).length];
    expect(lengths[0]).toBeGreaterThan(lengths[1]!);
    expect(lengths[1]).toBeGreaterThan(lengths[2]!);
    expect(codeOf(replaceCompaktCircuit(ROOT, at(1, 1), NEW, { limits: { maxStringLength: lengths[0]! } }))).toBe("ok");
    expect(replaceCompaktCircuit(ROOT, at(1, 1), NEW, { limits: { maxStringLength: lengths[0]! - 1 } })).toEqual({ ok: false, code: "too-long", message: "With this circuit the blueprint string of the blueprint is longer than 0 MB" });
    // A circuit that is larger than the limit by itself is refused at its own string.
    const large = blueprint([], { label: Array.from({ length: 4000 }, (_, index) => index).join(" ") });
    const limit = Math.max(...Object.values(ROOT.blueprint.entities).map((entity) => (((entity as { tags?: Tags }).tags?.blueprint as string) ?? "").length));
    expect(replaceCompaktCircuit(ROOT, at(1, 1), large, { limits: { maxStringLength: limit } })).toEqual({ ok: false, code: "too-long", message: "With this circuit the blueprint string of a processor is longer than 0 MB" });
    const inBook = replaceCompaktCircuit({ blueprint_book: { blueprints: [ROOT] } }, { item: [0], processors: [2] }, NEW, { limits: { maxStringLength: limit } });
    expect(inBook).toMatchObject({ code: "too-long", message: "With this circuit the blueprint string of the book is longer than 0 MB" });
  });
});

describe("compakt circuits: limits across the levels", () => {
  /** `depth` processors, each in the circuit of the one before. */
  const nest = (depth: number): Blueprint => blueprint(depth === 0 ? [] : [holding(nest(depth - 1))], { label: `level ${depth}` });

  it(`follows ${MAX_PROCESSOR_DEPTH} processors inwards and lists the next one without entering it`, () => {
    const root = { blueprint: nest(MAX_PROCESSOR_DEPTH + 3) };
    const entries = listCompaktCircuits(root);
    expect(entries.map((entry) => entry.path.processors.length)).toEqual(Array.from({ length: MAX_PROCESSOR_DEPTH + 1 }, (_, index) => index + 1));
    expect(entries.map((entry) => entry.problem?.code).filter(Boolean)).toEqual(["nested-too-deep"]);
    expect(entries.at(-1)).toMatchObject({ problem: { code: "nested-too-deep", message: `The processor is nested deeper than ${MAX_PROCESSOR_DEPTH} processors` }, entities: 0 });
    const deepest = at(...new Array<number>(MAX_PROCESSOR_DEPTH).fill(0));
    expect(read(readCompaktCircuit(root, deepest)).data).toEqual({ blueprint: nest(3) });
    expect(codeOf(readCompaktCircuit(root, at(...deepest.processors, 0)))).toBe("nested-too-deep");
    expect(codeOf(replaceCompaktCircuit(root, at(...deepest.processors, 0), NEW))).toBe("nested-too-deep");
    const edit = done(replaceCompaktCircuit(root, deepest, NEW));
    expect(read(readCompaktCircuit(edit.data, deepest)).data).toEqual({ blueprint: NEW });
  });

  it("lets all circuits of a root together unpack to no more than one string may", () => {
    const inner = blueprint([], { label: Array.from({ length: 400 }, (_, index) => index).join(" ") });
    const size = JSON.stringify({ blueprint: inner }).length;
    const root = { blueprint: blueprint([1, 2, 3, 4, 5].map((number) => ({ ...holding(inner), entity_number: number }))) };
    expect(listCompaktCircuits(root).map((entry) => entry.problem?.code ?? "ok")).toEqual(["ok", "ok", "ok", "ok", "ok"]);
    const entries = listCompaktCircuits(root, { maxDecodedBytes: Math.floor(size * 2.5) });
    expect(entries.map((entry) => entry.problem?.code ?? "ok")).toEqual(["ok", "ok", "too-large", "too-large", "too-large"]);
    expect(entries[2]!.problem!.message).toBe("The circuits inside are larger than 0 MB together when unpacked");
    expect(entries[4]!.problem!.message).toBe(entries[2]!.problem!.message);
    // One circuit that is too large by itself says so.
    expect(listCompaktCircuits(root, { maxDecodedBytes: size - 1 })[0]!.problem).toEqual({ code: "too-large", message: "Inside the processor: The blueprint is larger than 0 MB when unpacked" });
    // On a path the levels count together as well.
    const nested = { blueprint: blueprint([holding(blueprint([holding(inner)]))]) };
    expect(codeOf(readCompaktCircuit(nested, at(0, 0), { maxDecodedBytes: size * 4 }))).toBe("ok");
    expect(codeOf(readCompaktCircuit(nested, at(0, 0), { maxDecodedBytes: Math.floor(size * 1.5) }))).toBe("too-large");
    // A stream that fails after unpacking counts with the most it can have unpacked.
    const broken = { blueprint: blueprint([processor(1, { blueprint: stringOf(strToU8(`{"a":${"x".repeat(200)}`)) }), { ...holding(inner), entity_number: 2 }]) };
    expect(listCompaktCircuits(broken, { maxDecodedBytes: size }).map((entry) => entry.problem?.code ?? "ok")).toEqual(["invalid-json", "too-large"]);
    expect(listCompaktCircuits(broken, { maxDecodedBytes: size * 100 }).map((entry) => entry.problem?.code ?? "ok")).toEqual(["invalid-json", "ok"]);
  });
});

describe("compakt circuits: what the mod would make of a circuit", () => {
  const codes = (body: unknown, name = LARGE): string[] => checkCompaktCircuit(body, name).map((finding) => finding.code);
  const lamp = (number: number, x: number, extra: object = {}): unknown => ({ entity_number: number, name: "small-lamp", position: { x, y: 0.5 }, ...extra });

  it("finds an entity off the ground of the mod's editor: the tiles -16 to 16", () => {
    const one = (x: number, y = 0.5): string[] => codes(blueprint([{ entity_number: 1, name: "constant-combinator", position: { x, y } }]));
    for (const inside of [16.5, -15.5, 0.5]) expect([one(inside), one(0.5, inside)]).toEqual([[], []]);
    for (const outside of [17.5, 40.5, -16.5, 1e9]) expect([one(outside), one(0.5, outside)]).toEqual([["outside-area"], ["outside-area"]]);
    // A center on a tile border is an entity two tiles wide: both tiles count.
    expect([one(16), one(17), one(-15), one(-16)]).toEqual([[], ["outside-area"], [], ["outside-area"]]);
    expect(checkCompaktCircuit(blueprint([iopoint(1, 0.5, 1), constant(2, 17.5)]), LARGE)).toEqual([
      { code: "outside-area", entities: [1], message: "entity 2 (constant-combinator) at (17.5, 0.5) is outside the 32 by 32 tiles of the mod's editor: opened and left there, the whole circuit is lost" },
    ]);
  });

  it("finds a lamp with settings and without the mod's two tags", () => {
    const settings = { control_behavior: { circuit_enabled: true } };
    const tags = { ext_name: "compaktcircuit-lamp1", ext_position: { x: 0, y: -0.1 } };
    expect(codes(blueprint([lamp(1, 0.5), lamp(2, 1.5, { tags: {} }), lamp(3, 2.5, { ...settings, tags })]))).toEqual([]);
    expect(codes(blueprint([lamp(1, 0.5, settings), lamp(2, 1.5, { ...settings, tags: { ext_name: tags.ext_name } }), lamp(3, 2.5, { ...settings, tags: { ...tags, ext_position: 1 } }), lamp(4, 3.5, { ...settings, tags: 5 })]))).toEqual(new Array(4).fill("lamp-without-tags"));
    expect(checkCompaktCircuit(blueprint([lamp(1, 0.5, settings)]), SMALL)[0]!.message).toBe("entity 1 (small-lamp) has circuit settings and not the tags 'ext_name' and 'ext_position': the mod stops the game with an error when the processor is built");
  });

  it("finds a wire longer than its reach, measured as the game does", () => {
    const wired = (x: number, wires: unknown = [[1, 1, 2, 1]]): unknown => blueprint([constant(1, 0.5), constant(2, x)], { wires });
    // Nine tiles between the boxes of two entities of one tile is ten between their centers.
    expect([codes(wired(10.5)), codes(wired(11.5))]).toEqual([[], ["wire-too-long"]]);
    expect(checkCompaktCircuit(wired(11.5, [[1, 1, 2, 1], [2, 2, 1, 2], [1, 3, 2, 4]]), LARGE)).toEqual([
      { code: "wire-too-long", entities: [0, 1], message: "The wire between entity 1 (constant-combinator) and entity 2 (constant-combinator) spans 10 tiles and reaches 9: it carries nothing" },
    ]);
    // Copper, a wire to an entity that is not there or whose prototype is not known, and junk are not measured.
    expect(codes(wired(11.5, [[1, 5, 2, 5], [1, 1, 9, 1], [1, 1], 7, null, [1, "1", 2, 1]]))).toEqual([]);
    expect(codes(blueprint([constant(1, 0.5), { entity_number: 2, name: "of-a-mod", position: { x: 15.5, y: 0.5 } }], { wires: [[1, 1, 2, 1]] }))).toEqual([]);
    // The two poles of the mod reach 64 tiles and are measured from center to center.
    const poles = blueprint([iopoint(1, -15.5, 1), { entity_number: 2, name: "compaktcircuit-internal_connector", position: { x: 16.5, y: 0.5 } }, constant(3, -5.5)], { wires: [[1, 1, 2, 1], [3, 1, 2, 1]] });
    expect(checkCompaktCircuit(poles, LARGE).map((finding) => [finding.code, finding.entities])).toEqual([["wire-too-long", [2, 1]]]);
    // A combinator of two tiles reaches from the end of its box, whichever way it is turned.
    const decider = (direction: number, x: number): unknown => blueprint([{ entity_number: 1, name: "decider-combinator", position: { x: 1, y: 0.5 }, direction }, constant(2, x)], { wires: [[1, 1, 2, 1]] });
    expect([codes(decider(4, 11.5)), codes(decider(4, 12.5)), codes(decider(0, 11)), codes(decider(0, 12))].map((found) => found.length)).toEqual([0, 1, 0, 1]);
  });

  it("finds internal iopoints that are connected to nothing or to the same point", () => {
    expect(codes(blueprint([iopoint(1, 0.5, 1), iopoint(2, 1.5, 16)]))).toEqual([]);
    expect(codes(blueprint([iopoint(1, 0.5), { ...iopoint(2, 1.5), tags: {} }, { ...iopoint(3, 2.5), tags: 1 }]))).toEqual(new Array(3).fill("iopoint-without-tags"));
    expect(codes(blueprint([iopoint(1, 0.5, 5), iopoint(2, 1.5, 0), iopoint(3, 2.5, 1.5), iopoint(4, 3.5, "2"), iopoint(5, 4.5, 4)]), SMALL)).toEqual(new Array(4).fill("iopoint-index-out-of-range"));
    expect(codes(blueprint([iopoint(1, 0.5, 8), iopoint(2, 1.5, 9)]), EIGHT)).toEqual(["iopoint-index-out-of-range"]);
    expect(checkCompaktCircuit(blueprint([iopoint(1, 0.5, 2), iopoint(2, 1.5, 3), iopoint(3, 2.5, 2)]), LARGE)).toEqual([
      { code: "iopoint-index-twice", entities: [0, 2], message: "entity 1 (compaktcircuit-internal_iopoint) and entity 3 (compaktcircuit-internal_iopoint) have the index 2: their networks are joined on that connection point" },
    ]);
    // A name that is no processor counts as the large one.
    expect(codes(blueprint([iopoint(1, 0.5, 16)]), "something")).toEqual([]);
  });

  it("finds a connection point of a nested processor that names no processor or no point of it", () => {
    const point = (number: number, tags?: Tags): unknown => ({ entity_number: number, name: "compaktcircuit-iopoint", position: { x: 0.2, y: 0.5 }, ...(tags && { tags }) });
    const around = (...points: unknown[]): unknown => blueprint([...points, { entity_number: points.length + 1, name: SMALL, position: { x: 0.5, y: 0.5 } }]);
    expect(codes(around(point(1, { proc_index: 3, iopoint_index: 1 }), point(2, { proc_index: 3, iopoint_index: 4 })))).toEqual([]);
    expect(codes(around(point(1, { proc_index: 1, iopoint_index: 1 }), point(2), point(3, { proc_index: 4, iopoint_index: 5 }), point(4, { proc_index: "5", iopoint_index: 1 })))).toEqual(new Array(4).fill("nested-iopoint"));
  });

  it("never throws, whatever stands in the blueprint", () => {
    const junk: readonly unknown[] = [undefined, null, true, 0, "text", [], {}, { x: 1 }, [[]], { position: { x: "a", y: null } }, { name: 5, tags: [], position: { x: 1e400, y: 0 } }];
    for (const value of junk) {
      for (const body of [value, { entities: value }, { entities: [value] }, { wires: value }, { entities: [{ name: INTERNAL, tags: value }, { name: "small-lamp", control_behavior: value, tags: { ext_position: value } }], wires: [value, [value, 1, value, 1]] }]) {
        expect(() => checkCompaktCircuit(body, LARGE)).not.toThrow();
      }
      expect(() => checkCompaktCircuit({}, value as string)).not.toThrow();
    }
  });
});

describe("compakt circuits: the tags of lamps (build.lua, save_packed_circuits2)", () => {
  it("puts one lamp a tenth of the processor above its center", () => {
    expect(compaktLampTags([{ x: 0.5, y: 3.5 }], LARGE)).toEqual([{ ext_name: "compaktcircuit-lamp1", ext_position: { x: 0, y: -(614 / 256 / 2.4) * 0.1 } }]);
    expect(compaktLampTags([{ x: -7.5, y: 2.5 }], SMALL)).toEqual([{ ext_name: "compaktcircuit-lamp1", ext_position: { x: 0, y: -(306 / 256 / 2.4) * 0.1 } }]);
    expect(compaktLampTags([], LARGE)).toEqual([]);
    expect(compaktLampTags([{ x: 0.5, y: 0.5 }], "small-lamp")).toEqual([]);
  });

  // From the source alone: no blueprint of the recording has two lamps.
  it("scales more lamps down around their center, with a lamp size that halves as the arrangement doubles", () => {
    const scale = 614 / 256 / 2.4;
    const row = (count: number, name = LARGE) => compaktLampTags(Array.from({ length: count }, (_, index) => ({ x: index + 0.5, y: 0.5 })), name);
    // ceil(log2(ceil(n / 1.5 * 0.58 / scale))) + 1 for a row of n lamps in the large processor.
    expect([1, 2, 3, 5, 6, 10, 11, 20, 21, 33].map((count) => row(count)[0]!.ext_name.slice(-1))).toEqual(["1", "1", "2", "2", "3", "3", "4", "4", "5", "5"]);
    // The small processors have half the scale: one size smaller from the same arrangement.
    expect([row(2, SMALL)[0]!.ext_name, row(2, EIGHT)[0]!.ext_name, row(3, SMALL)[0]!.ext_name]).toEqual(["compaktcircuit-lamp2", "compaktcircuit-lamp2", "compaktcircuit-lamp3"]);
    expect(row(3)).toEqual([-1, 0, 1].map((x) => ({ ext_name: "compaktcircuit-lamp2", ext_position: { x: x * 0.29, y: -scale * 0.1 } })));
    const square = compaktLampTags([{ x: 0.5, y: 0.5 }, { x: 2.5, y: 4.5 }], LARGE);
    expect(square).toEqual([{ ext_name: "compaktcircuit-lamp2", ext_position: { x: -0.29, y: -2 * 0.29 - scale * 0.1 } }, { ext_name: "compaktcircuit-lamp2", ext_position: { x: 0.29, y: 2 * 0.29 - scale * 0.1 } }]);
    expect(row(5000)[0]!.ext_name).toBe("compaktcircuit-lamp8");
    expect(() => compaktLampTags(new Array<Position>(300000).fill({ x: 0.5, y: 0.5 }), LARGE)).not.toThrow();
  });
});

describe("compakt circuits: hostile data", () => {
  const JUNK: readonly unknown[] = [undefined, null, true, 0, -1, 1.5, "text", "0eJw", [], [[]], {}, { blueprint: 1 }, { entities: 1 }, { entities: [null, 7, "x", [], {}] }, { tags: 1 }, { name: LARGE }, { name: LARGE, tags: { blueprint: {} } }];

  it("never throws and never changes what it is given, wherever junk stands", () => {
    const shapes = JUNK.flatMap((junk) => [
      junk, { blueprint: junk }, { blueprint: { entities: junk } }, { blueprint: { entities: [junk] } }, { blueprint: { entities: [{ name: LARGE, tags: junk }] } }, { blueprint: { entities: [{ name: LARGE, tags: { blueprint: junk, circuits: junk } }] } },
      { blueprint: { entities: [{ name: junk, tags: { blueprint: encodeBlueprintString({ blueprint: junk }) } }, holding(junk), holding({ entities: [junk, holding(junk)] })] } },
      { blueprint_book: junk }, { blueprint_book: { blueprints: [junk, { blueprint: { entities: [holding(junk)] } }] } },
    ]);
    const paths = [at(), at(0), at(1), at(2, 1), at(0.5), at(-1), { item: [0], processors: [0] }, { item: [1], processors: [0] }, { item: [0.5], processors: [0] }, ...JUNK] as CompaktPath[];
    for (const shape of shapes) {
      deepFreeze(shape);
      expect(() => listCompaktCircuits(shape)).not.toThrow();
      for (const path of paths) {
        expect(() => readCompaktCircuit(shape, path)).not.toThrow();
        expect(() => replaceCompaktCircuit(shape, path, NEW, { keep: true })).not.toThrow();
      }
    }
  });

  it("keeps a key named __proto__ a key", () => {
    const inner = encodeBlueprintString(JSON.parse('{"__proto__":{"polluted":1},"blueprint":{"__proto__":{"polluted":2},"description":"d","entities":[]}}'));
    const data: unknown = JSON.parse(`{"blueprint":{"__proto__":{"polluted":3},"entities":[{"__proto__":{"polluted":4},"name":"${LARGE}","tags":{"__proto__":{"polluted":5},"blueprint":"${inner}","tick":1}}]}}`);
    const edit = done(replaceCompaktCircuit(data, at(0), NEW, { keep: true }));
    const entity = (edit.data as unknown as Exported).blueprint.entities[0]!;
    expect(JSON.parse(JSON.stringify(expand(edit.data)))).toEqual({
      blueprint: { ["__proto__"]: { polluted: 3 }, entities: [{ ["__proto__"]: { polluted: 4 }, name: LARGE, tags: { ["__proto__"]: { polluted: 5 }, tick: 1, blueprint: { ["__proto__"]: { polluted: 1 }, blueprint: { ...NEW, description: "d" } } } }] },
    });
    for (const node of [edit.data, edit.data.blueprint, entity, entity.tags]) {
      expect(Object.getPrototypeOf(node)).toBe(Object.prototype);
      expect((node as { polluted?: number }).polluted).toBeUndefined();
    }
    expect(Object.keys(entity.tags!)).toEqual(["__proto__", "blueprint", "tick"]);
  });
});

describe.skipIf(!fixture)(fixture ? `compakt circuits read and written, Factorio ${fixture.gameVersion} with ${fixture.mod.name} ${fixture.mod.version} (fixture F-31)` : "compakt circuits read and written (fixture F-31): SKIPPED, not recorded; run `make probe-compakt-circuit`", () => {
  if (!fixture) return it("holds src/compakt.ts against tests/fixtures/game/F-31-compakt-circuit.json", () => {});
  const { samples, cases } = fixture;
  const sample = (name: string): Sample => samples.find((entry) => entry.name === name)!;
  const expanded = (name: string): Exported => sample(name).expanded as unknown as Exported;
  const sentOf = (label: string, nth = 0): Exported => cases.find((entry) => entry.label === label)!.steps.filter((step) => step.op === "import")[nth]!.sent!;
  const processorsOf = (data: Exported): number[] => data.blueprint.entities.flatMap((entity, index) => (entity.name in PROCESSOR_POINTS ? [index] : []));
  const circuitOf = (data: Exported, index = processorsOf(data)[0]!): Body => (data.blueprint.entities[index]!.tags!.blueprint as Exported).blueprint;
  /** The paths of the sample's processors, the one of a book inside its first item. */
  const SAMPLES: readonly (readonly [string, CompaktPath, string, number, number])[] = [
    ["processor", at(8), LARGE, 9, 0], ["wired", at(9), LARGE, 9, 0], ["book", { item: [0], processors: [9] }, LARGE, 9, 0], ["processor_1x1", at(2), SMALL, 9, 0.5], ["processor-1x1_8", at(4), EIGHT, 9, 0.5], ["nested", at(8), LARGE, 8, 0],
  ];

  describe("listing", () => {
    it.each(SAMPLES)("%s: its processor with its place, its points and the entities of its circuit", (name, path, processorName, entities, center) => {
      const [first, ...more] = listCompaktCircuits(sample(name).exported);
      expect(first).toEqual({ path, name: processorName, points: PROCESSOR_POINTS[processorName], position: { x: center, y: center }, blueprintLabel: "", entities });
      expect(more.map(row)).toEqual(name === "nested" ? [[[], [8, 3], SMALL, "inner", 5, "ok"]] : []);
    });

    it("lists the model a processor names, and the processor nested in another with it", () => {
      const entries = listCompaktCircuits(collapse(sentOf("d: a stored model and the tick of a processor", 1)));
      expect(entries.map((entry) => [entry.path.processors.length, entry.name, entry.model])).toEqual([[1, SMALL, "face-model"], [1, SMALL, "face-model"], [1, SMALL, "face-model"], [1, LARGE, undefined], [2, SMALL, "face-model"]]);
      expect(listCompaktCircuits(collapse(sentOf("c: circuits alone"))).map((entry) => entry.problem?.code)).toEqual(["circuits-only"]);
    });
  });

  describe("reading and writing back", () => {
    it.each(SAMPLES)("%s: the circuit read is the one the game wrote, and written back unchanged the root decodes to the same data", (name, path) => {
      const { exported, expanded: whole } = sample(name);
      deepFreeze(exported);
      const { data, processor: entity } = read(readCompaktCircuit(exported, path));
      expect(expand(data)).toEqual((expand(entity) as Entity).tags!.blueprint);
      const edit = done(replaceCompaktCircuit(exported, path, (data as unknown as { blueprint: Blueprint }).blueprint));
      // No sample names a model or has `circuits`: nothing of the tags goes, and only the strings on the path are new.
      expect(expand(edit.data)).toEqual(whole);
      expect(decodeBlueprintString(edit.string)).toEqual({ ok: true, data: edit.data });
      expect(edit.path).toEqual(path);
    });

    it("nested: a write into the nested processor changes the strings on the path and nothing else", () => {
      const { exported } = sample("nested");
      const root = exported as unknown as Exported;
      const inner = bodyOf(readCompaktCircuit(exported, at(8, 3)));
      const changed = { ...inner, label: "changed" } as Blueprint;
      const edit = done(replaceCompaktCircuit(exported, at(8, 3), changed));
      const is = edit.data as unknown as Exported;
      is.blueprint.entities.forEach((entity, index) => (index === 8 ? expect(entity).not.toBe(root.blueprint.entities[8]) : expect(entity).toBe(root.blueprint.entities[index])));
      expect({ ...is.blueprint.entities[8], tags: 0 }).toEqual({ ...root.blueprint.entities[8], tags: 0 });
      const whole = expand(edit.data) as Exported;
      const was = expanded("nested");
      const [outerIs, outerWas] = [circuitOf(whole, 8), circuitOf(was, 8)];
      // The processor keeps its tags, the tick with them (it names no model), the circuit around the nested one its entities and wires.
      expect({ ...whole.blueprint.entities[8]!.tags, blueprint: 0 }).toEqual({ ...was.blueprint.entities[8]!.tags, blueprint: 0 });
      expect({ ...outerIs, entities: outerIs.entities.map((entity, index) => (index === 3 ? 0 : entity)) }).toEqual({ ...outerWas, entities: outerWas.entities.map((entity, index) => (index === 3 ? 0 : entity)) });
      expect({ ...outerIs.entities[3], tags: 0 }).toEqual({ ...outerWas.entities[3], tags: 0 });
      expect(outerIs.entities[3]!.tags).toEqual({ ...outerWas.entities[3]!.tags, blueprint: { blueprint: { ...circuitOf({ blueprint: outerWas }, 3), label: "changed" } } });
      // A write into the outer circuit leaves the string of the nested one byte for byte.
      const outer = bodyOf(readCompaktCircuit(exported, at(8)));
      const again = done(replaceCompaktCircuit(exported, at(8), outer));
      expect(read(readCompaktCircuit(again.data, at(8, 3))).processor.tags).toEqual(read(readCompaktCircuit(exported, at(8, 3))).processor.tags);
    });

    it("h: the constant changed and written back is what the probe sent to the game, which built it with the new value", () => {
      const { exported } = sample("processor");
      const inner = bodyOf(readCompaktCircuit(exported, at(8))) as unknown as Body;
      const entities = inner.entities.map((entity) => (entity.name === "constant-combinator" ? (JSON.parse(JSON.stringify(entity).replace('"count":5', '"count":11')) as Entity) : entity));
      expect(entities).not.toEqual(inner.entities);
      const edit = done(replaceCompaktCircuit(exported, at(8), { ...inner, entities } as unknown as Blueprint));
      expect(expand(edit.data)).toEqual(sentOf("h: a constant changed outside the game"));
    });

    it("d: a processor that names a model is written without its tick, the shape the game built with its own circuit", () => {
      const sent = collapse(sentOf("d: a stored model and the tick of a processor", 1));
      const tagKeys = (data: unknown, path: CompaktPath): string[] => Object.keys(read(readCompaktCircuit(data, path)).processor.tags as Tags).sort();
      // As recorded: tick 1 (built from the model), tick 100000 and no tick (both built with their own circuit).
      expect([0, 1, 2].map((index) => (sent.blueprint.entities[index]!.tags as Tags).tick)).toEqual([1, 100000, undefined]);
      for (const index of [0, 1, 2]) {
        const path = at(index);
        const edit = done(replaceCompaktCircuit(sent, path, bodyOf(readCompaktCircuit(sent, path))));
        expect(tagKeys(edit.data, path)).toEqual(tagKeys(sent, at(2)));
        expect(expand(read(readCompaktCircuit(edit.data, path)).data)).toEqual(expand(read(readCompaktCircuit(sent, path)).data));
      }
      // The nested one loses its tick as well; the processor around it names no model and has no tick to lose.
      const nested = listCompaktCircuits(sent).find((entry) => entry.path.processors.length === 2)!.path;
      expect(tagKeys(sent, nested)).toEqual(["blueprint", "model", "tick"]);
      const edit = done(replaceCompaktCircuit(sent, nested, bodyOf(readCompaktCircuit(sent, nested))));
      expect(tagKeys(edit.data, nested)).toEqual(["blueprint", "model"]);
    });

    it("c: a processor with blueprint and circuits is written without circuits", () => {
      const sent = collapse(sentOf("c: blueprint and circuits disagree"));
      const index = processorsOf(sent)[0]!;
      expect(sent.blueprint.entities[index]!.tags).toHaveProperty("circuits");
      const edit = done(replaceCompaktCircuit(sent, at(index), bodyOf(readCompaktCircuit(sent, at(index)))));
      expect(read(readCompaktCircuit(edit.data, at(index))).processor.tags).not.toHaveProperty("circuits");
    });
  });

  describe("the checks against what the game did", () => {
    const found = (label: string): unknown[][] => {
      const sent = sentOf(label);
      const index = processorsOf(sent)[0]!;
      return checkCompaktCircuit(circuitOf(sent, index), sent.blueprint.entities[index]!.name).map((finding) => [finding.code, finding.entities]);
    };

    it("finds nothing in the circuits the game and the mod's editor wrote", () => {
      for (const [name, , processorName] of SAMPLES.filter(([name]) => name !== "book")) expect([name, checkCompaktCircuit(circuitOf(expanded(name)), processorName)]).toEqual([name, []]);
      const outer = circuitOf(expanded("nested"));
      expect(checkCompaktCircuit(circuitOf({ blueprint: outer }, 3), SMALL)).toEqual([]);
      expect(found("g: inner blueprint out to x = 16.5")).toEqual([]);
      expect(found("e: entities in reverse order, renumbered")).toEqual([]);
    });

    it("finds what the game lost, cut off or stopped at", () => {
      expect(found("g: inner blueprint out to x = 17.5")).toEqual([["outside-area", [6]]]);
      // The internal iopoint the far combinator is wired to stands one tile to its left, outside as well.
      expect(found("g: inner blueprint out to x = 40.5")).toEqual([["outside-area", [5]], ["outside-area", [6]]]);
      expect(found("g: lamp without the mod's tags")).toEqual([["lamp-without-tags", [5]]]);
      expect(found("g: a wire longer than its reach")).toEqual([["wire-too-long", [4, 5]]]);
      expect(found("g: internal iopoint without tags")).toEqual([["iopoint-without-tags", [4]]]);
      expect(found("g: index used twice").map(([code]) => code)).toEqual(["iopoint-index-twice"]);
      expect(found("g: index out of range")).toEqual([["iopoint-index-out-of-range", [0]], ["iopoint-index-out-of-range", [2]]]);
      expect(new Set(found("e: proc_index left behind").map(([code]) => code))).toEqual(new Set(["nested-iopoint"]));
    });

    it("computes for the lamp of each sample the tags the mod's editor gave it", () => {
      for (const [name, , processorName] of SAMPLES.filter(([name]) => name !== "book" && name !== "nested")) {
        const lamps = circuitOf(expanded(name)).entities.filter((entity) => entity.name === "small-lamp");
        expect(lamps).toHaveLength(1);
        const [computed] = compaktLampTags(lamps.map((lamp) => lamp.position), processorName);
        const recorded = lamps[0]!.tags as { ext_name: string; ext_position: Position };
        expect([computed!.ext_name, computed!.ext_position.x]).toEqual([recorded.ext_name, recorded.ext_position.x]);
        // The large processor's -0.09993489583333336 is one unit in the last place from what the same arithmetic gives here.
        expect(Math.abs(computed!.ext_position.y - recorded.ext_position.y)).toBeLessThan(1e-16);
        expect(recorded.ext_position.y).toBeLessThan(-0.04);
      }
    });

    it("i: computes for one, two, three and eight lamps the tags the mod's editor wrote: the size and x to the last place, y to within one unit in the last place", () => {
      /** The double a hexadecimal floating point text of the probe names (-0x1.8p1 is -3). */
      const hex = (text: string): number => {
        const [, sign, fraction, exponent] = /^(-?)0x[01](?:\.([0-9a-f]+))?p(-?\d+)$/.exec(text)!;
        const value = text.includes("0x0") ? 0 : (1 + (fraction ? Number.parseInt(fraction, 16) / 16 ** fraction.length : 0)) * 2 ** Number(exponent);
        return sign ? -value : value;
      };
      interface Read { readonly op: string; readonly width: number; readonly raised: string; readonly lamps: readonly { readonly x: string; readonly y: string }[] }
      const recordings = cases.filter((entry) => entry.steps.some((step) => step.op === "lamp_tags"));
      expect(recordings.map((entry) => entry.label.replace(/^i: lamps, /, ""))).toEqual([
        ...["one", "two apart", "three in a row", "a block of two by four", "two at the corners of the editing area"].flatMap((layout) => [`${layout}, ${LARGE}`, `${layout}, ${SMALL}`]),
        "editor: a lamp added, processor", "editor: a lamp added, processor_1x1",
      ]);
      const apart: string[] = [];
      for (const entry of recordings) {
        const at = entry.steps.findIndex((step) => step.op === "lamp_tags");
        const read = entry.steps[at] as unknown as Read;
        const exported = entry.steps.slice(at).find((step) => step.op === "blueprint")!.exported!;
        const index = processorsOf(exported)[0]!;
        const lamps = circuitOf(exported, index).entities.filter((entity) => entity.name === "small-lamp");
        const computed = compaktLampTags(lamps.map((lamp) => lamp.position), exported.blueprint.entities[index]!.name);
        expect(lamps.length).toBe(read.lamps.length);
        // What the mod takes off every y, computed in the game: the arithmetic there and here gives the same number.
        const raised = hex(read.raised);
        expect(raised).toBe((read.width / 2.4) * 0.1);
        lamps.forEach((lamp, place) => {
          const recorded = lamp.tags as { ext_name: string; ext_position: Position };
          const { ext_name, ext_position } = computed[place]!;
          expect([entry.label, ext_name, ext_position.x]).toEqual([entry.label, recorded.ext_name, recorded.ext_position.x]);
          expect(Math.abs(ext_position.y - recorded.ext_position.y)).toBeLessThanOrEqual(Math.abs(recorded.ext_position.y) * Number.EPSILON);
          if (ext_position.y !== recorded.ext_position.y) apart.push(entry.label);
          // The game reads its own text of the number as it stands in the blueprint.
          expect([hex(read.lamps[place]!.x), hex(read.lamps[place]!.y)]).toEqual([recorded.ext_position.x, recorded.ext_position.y]);
          // One lamp, or a row of them, has -raised by the mod's formula, which is what is computed here. Where the blueprint has the
          // number next to it, it is the game's writing of the tag that put it there, not the arithmetic.
          if (lamps.every((other) => other.position.y === lamp.position.y)) expect(ext_position.y).toBe(-raised);
        });
      }
      expect(new Set(apart).size).toBeGreaterThan(0);
      expect(apart).toContain(`i: lamps, one, ${LARGE}`);
    });
  });
});
