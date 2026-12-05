// Fixture F-31: how the mod "Compakt circuits" stores the circuit of a processor in a blueprint. tests/fixtures/game/F-31-compakt-circuit.json
// is recorded from the installed game with the mod switched on by `make probe-compakt-circuit` (tools/game-probe/compakt-circuit.mjs):
// `samples` are blueprints the game exported for processors the mod built and its editor saved, `cases` what the game and the mod
// made of blueprints written or changed outside the game. The package has no reader for a processor yet; what is held against the
// fixture today is its decoder, and the facts an importer and an exporter for processors have to follow are pinned here as the
// recording has them.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeBlueprintString, inspectBlueprint } from "../src/index.ts";

type Tags = Readonly<Record<string, unknown>>;
type Wire = readonly [number, number, number, number];
interface Position { readonly x: number; readonly y: number }
interface Entity { readonly entity_number: number; readonly name: string; readonly position: Position; readonly direction?: number; readonly tags?: Tags; readonly control_behavior?: unknown }
interface Body { readonly entities?: readonly Entity[]; readonly wires?: readonly Wire[]; readonly label?: string; readonly icons?: unknown; readonly version: number }
interface Exported { readonly blueprint: Body }
type Signals = Readonly<Record<string, number>>;

interface Kept {
  readonly name: string;
  readonly position: Position;
  readonly direction: number;
  readonly model?: string;
  readonly tick?: number;
  readonly hasBlueprint: boolean;
  readonly hasCircuits: boolean;
  readonly iopoints: readonly Position[];
  readonly standing: Readonly<Record<string, number>>;
}

interface Step {
  readonly op: string;
  readonly as?: string;
  readonly tick: number;
  readonly processor?: number;
  readonly iopoint?: number;
  readonly sent?: Exported;
  readonly result?: number;
  readonly exported?: Exported;
  readonly modEvent?: boolean;
  readonly innerAsImported?: readonly boolean[];
  readonly differences?: readonly { readonly path: string; readonly was?: unknown; readonly is?: unknown }[];
  readonly ghosts?: Readonly<Record<string, number>>;
  readonly left?: Readonly<Record<string, number>>;
  readonly errors?: readonly string[];
  readonly counts?: Readonly<Record<string, number>>;
  readonly processors?: readonly Kept[];
  readonly red?: Signals;
  readonly green?: Signals;
  readonly expected?: { readonly red: Signals; readonly green: Signals };
  readonly offset?: Position;
  readonly wires?: readonly { readonly connector: number; readonly to: string; readonly to_connector: number; readonly origin: string }[];
  readonly entities?: readonly { readonly name: string; readonly position: Position }[];
  readonly internalIopoints?: readonly Tags[];
  readonly models?: readonly { readonly name: string; readonly tick: number; readonly blueprint: Exported }[];
}

interface Case { readonly label: string; readonly run: number; readonly steps: readonly Step[] }
interface Sample { readonly name: string; readonly string: string; readonly exported: Record<string, unknown>; readonly expanded: Record<string, unknown> }
interface Fixture { readonly gameVersion: string; readonly mod: { readonly name: string; readonly version: string }; readonly samples: readonly Sample[]; readonly cases: readonly Case[] }

const FIXTURE = new URL("../../../tests/fixtures/game/F-31-compakt-circuit.json", import.meta.url);
const fixture = existsSync(FIXTURE) ? (JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture) : undefined;

const PROCESSOR = "compaktcircuit-processor", SMALL = "compaktcircuit-processor_1x1", EIGHT = "compaktcircuit-processor-1x1_8";
const IOPOINT = "compaktcircuit-iopoint", INTERNAL = "compaktcircuit-internal_iopoint";
const POINTS: Readonly<Record<string, number>> = { [PROCESSOR]: 16, [SMALL]: 4, [EIGHT]: 8 };
const isProcessor = (entity: Entity): boolean => entity.name in POINTS;
const keys = (tags: Tags | undefined): string[] => Object.keys(tags ?? {}).sort();

/** The JSON of a blueprint or book with every `tags.blueprint` decoded in place by the package, as the fixture's `expanded` has it. */
function expand(data: unknown): unknown {
  const record = data as { blueprint?: Body; blueprint_book?: { blueprints?: unknown[] } };
  if (record.blueprint_book) return { ...record, blueprint_book: { ...record.blueprint_book, ...(record.blueprint_book.blueprints && { blueprints: record.blueprint_book.blueprints.map(expand) }) } };
  if (!record.blueprint?.entities) return data;
  const entity = (entry: Entity): unknown => {
    if (typeof entry.tags?.blueprint !== "string") return entry;
    const decoded = decodeBlueprintString(entry.tags.blueprint);
    if (!decoded.ok) throw new Error(`the inner blueprint of entity ${entry.entity_number} does not decode: ${decoded.message}`);
    return { ...entry, tags: { ...entry.tags, blueprint: expand(decoded.data) } };
  };
  return { ...record, blueprint: { ...record.blueprint, entities: record.blueprint.entities.map(entity) } };
}

describe.skipIf(!fixture)(fixture ? `compakt circuits, Factorio ${fixture.gameVersion} with ${fixture.mod.name} ${fixture.mod.version} (fixture F-31)` : "compakt circuits (fixture F-31): SKIPPED, not recorded; run `make probe-compakt-circuit`", () => {
  if (!fixture) return it("holds the package against tests/fixtures/game/F-31-compakt-circuit.json", () => {});
  const { samples, cases } = fixture;

  const sample = (name: string): Exported => samples.find((entry) => entry.name === name)!.expanded as unknown as Exported;
  const caseOf = (label: string): Case => {
    const found = cases.find((entry) => entry.label === label);
    if (!found) throw new Error(`the fixture has no case '${label}'`);
    return found;
  };
  const stepsOf = (label: string, op: string): readonly Step[] => caseOf(label).steps.filter((step) => step.op === op);
  const exportOf = (label: string, as: string): Exported => stepsOf(label, "blueprint").find((step) => step.as === as)!.exported!;
  const processorsOf = (data: Exported): readonly Entity[] => data.blueprint.entities!.filter(isProcessor);
  const innerOf = (data: Exported, at = 0): Body => (processorsOf(data)[at]!.tags!.blueprint as Exported).blueprint;
  const signalsOf = (label: string): (readonly [number, number, Signals, Signals])[] => stepsOf(label, "signals").map((step) => [step.processor!, step.iopoint!, step.red!, step.green!]);
  const OUT = [{ "signal-A": 5 }, { "signal-C": 1 }] as const;
  const NESTED_OUT = [{ "signal-A": 5, "signal-D": 4 }, { "signal-C": 1 }] as const;
  const constantOf = (body: Body, signal: string): number | undefined =>
    body.entities!.flatMap((entity) => (entity.control_behavior as { sections?: { sections?: { filters?: { name: string; count: number }[] }[] } } | undefined)?.sections?.sections?.flatMap((section) => section.filters ?? []) ?? []).find((filter) => filter.name === signal)?.count;

  describe("the samples", () => {
    it.each(samples.map((entry) => [entry.name, entry] as const))("%s: the string decodes to what the game wrote, and so does every inner blueprint string, at any depth", (_name, entry) => {
      expect(decodeBlueprintString(entry.string)).toEqual({ ok: true, data: entry.exported });
      expect(expand(entry.exported)).toEqual(entry.expanded);
    });

    it("the reader of today lists a sample as a blueprint and knows the entities of the game in it, none of the mod's", () => {
      const wired = samples.find((entry) => entry.name === "wired")!.exported;
      expect(inspectBlueprint(wired)).toMatchObject({ kind: "blueprint", entities: 19, known: 2 });
      expect(inspectBlueprint(samples.find((entry) => entry.name === "book")!.exported)).toMatchObject({ kind: "book", label: "compakt circuit", entries: [{ path: [0], kind: "blueprint", entities: 19, known: 2 }] });
    });

    it("every probe expectation about signals was met", () => {
      const missed = cases.flatMap((entry) => entry.steps.filter((step) => step.expected && JSON.stringify([step.expected.red, step.expected.green]) !== JSON.stringify([step.red, step.green])).map((step) => `${entry.label}, processor ${step.processor}`));
      expect(missed).toEqual([]);
    });
  });

  describe("a: the outer blueprint", () => {
    it.each([["processor", PROCESSOR], ["processor_1x1", SMALL], ["processor-1x1_8", EIGHT], ["nested", PROCESSOR]] as const)("%s: one processor and all of its connection points as entities without tags, and no wires", (name, kind) => {
      const { entities, wires } = sample(name).blueprint;
      expect([...new Set(entities!.map((entity) => entity.name))].sort()).toEqual([IOPOINT, kind].sort());
      expect(entities!.filter((entity) => entity.name === IOPOINT)).toHaveLength(POINTS[kind]!);
      expect(entities!.filter((entity) => entity.name === IOPOINT && entity.tags !== undefined)).toEqual([]);
      expect(entities!.map((entity) => entity.entity_number)).toEqual(entities!.map((_entity, index) => index + 1));
      expect(wires).toBeUndefined();
    });

    it("the processor has the tags blueprint, input_values, tick and value_id; never circuits or wires", () => {
      expect(keys(processorsOf(exportOf(`sample: ${PROCESSOR}`, "as built"))[0]!.tags)).toEqual(["blueprint", "input_values", "tick", "value_id"]);
      const { tags } = processorsOf(sample("processor"))[0]!;
      expect(keys(tags)).toEqual(["blueprint", "input_values", "tick", "value_id"]);
      expect(tags!.input_values).toBe("{}");
      // The tick is the game tick of the export, not of the last change to the circuit.
      expect(tags!.tick).toBe(stepsOf(`sample: ${PROCESSOR}`, "blueprint").find((step) => step.as === "plain")!.tick);
      const all = cases.flatMap((entry) => entry.steps.filter((step) => step.op === "blueprint" && step.exported?.blueprint.entities).flatMap((step) => processorsOf(step.exported!)));
      expect(all.length).toBeGreaterThan(30);
      expect(all.filter((entity) => entity.tags && ("circuits" in entity.tags || "wires" in entity.tags))).toEqual([]);
    });

    it("the game alone writes no tags: they are there only after the mod's event for a blueprint that was set up", () => {
      const alone = stepsOf(`sample: ${PROCESSOR}`, "blueprint").find((step) => step.modEvent === false)!.exported!;
      expect(processorsOf(alone)[0]!.tags).toBeUndefined();
      expect(alone.blueprint.entities).toHaveLength(17);
    });

    it("a wire from outside is an ordinary wire to the connection point entity, which is told from the others by where it stands", () => {
      const { entities, wires } = sample("wired").blueprint;
      const [kept] = stepsOf(`sample: ${PROCESSOR}`, "processors")[0]!.processors!;
      const processor = entities!.find(isProcessor)!;
      const pointAt = (number: number): number => {
        const { position } = entities!.find((entity) => entity.entity_number === number)!;
        return kept!.iopoints.findIndex((offset) => Math.abs(offset.x - (position.x - processor.position.x)) < 0.01 && Math.abs(offset.y - (position.y - processor.position.y)) < 0.01) + 1;
      };
      const named = wires!.map(([from, fromConnector, to, toConnector]) => {
        const [a, b] = [from, to].map((number) => entities!.find((entity) => entity.entity_number === number)!);
        return a!.name === IOPOINT ? `point ${pointAt(from)} ${fromConnector} to ${b!.name} ${toConnector}` : `point ${pointAt(to)} ${toConnector} to ${a!.name} ${fromConnector}`;
      });
      expect(named.sort()).toEqual(["point 1 1 to constant-combinator 1", "point 2 1 to medium-electric-pole 1", "point 2 2 to medium-electric-pole 2"]);
      expect(keys(processor.tags)).toEqual(["blueprint", "input_values", "tick", "value_id"]);
    });

    it("the connection points turn with the processor: point 1 of one that faces east stands where point 13 of 16 stands facing north", () => {
      const kept = stepsOf("a: connection points by direction", "processors")[0]!.processors!;
      for (const kind of [PROCESSOR, SMALL, EIGHT]) {
        const count = POINTS[kind]!;
        // A position is a multiple of 1/256 of a tile on the map, so the same offset comes out as 0.796875 here and 0.80078125 there.
        const facing = (direction: number): readonly Position[] => kept.find((entry) => entry.name === kind && entry.direction === direction)!.iopoints.map(({ x, y }) => ({ x: Math.round(x * 10) / 10 + 0, y: Math.round(y * 10) / 10 + 0 }));
        const north = facing(0);
        expect(north).toHaveLength(count);
        for (const [direction, quarters] of [[4, 3], [8, 2], [12, 1]] as const) expect(facing(direction)).toEqual(north.map((_offset, index) => north[(index + (quarters * count) / 4) % count]));
      }
      const turned = exportOf("a: connection points by direction", "as built").blueprint.entities!.filter(isProcessor).map((entity) => entity.direction ?? 0);
      expect(turned.sort((a, b) => a - b)).toEqual([0, 0, 0, 4, 4, 4, 8, 8, 8, 12, 12, 12]);
    });

    it("a blueprint that lists only the wired connection points builds the same, and the game's own export builds again as it was", () => {
      const partial = caseOf("a: only the wired connection points listed");
      expect(partial.steps.find((step) => step.op === "import")!.sent!.blueprint.entities).toHaveLength(5);
      const circuitChanges = (step: Step): string[] => step.differences!.map((difference) => difference.path).filter((path) => !/\.tags\.(tick|value_id)$/.test(path));
      expect(circuitChanges(partial.steps.find((step) => step.op === "blueprint")!)).toEqual([]);
      expect(circuitChanges(stepsOf("h: the game's export built again", "blueprint")[0]!)).toEqual([]);
      expect(stepsOf("h: the game's export built again", "connected")[0]!.wires).toContainEqual({ connector: 1, to: "constant-combinator", to_connector: 1, origin: "player" });
      expect(signalsOf("a: the sample inside a book")).toEqual([[1, 2, { "signal-A": 5, "signal-B": 6 }, { "signal-C": 1 }]]);
    });

    it("the tag `wires` is read when a processor is built, makes a wire of the mod's, and is in no blueprint of the result", () => {
      const label = "a: the tag wires";
      expect(stepsOf(label, "connected")[0]!.wires).toContainEqual({ connector: 1, to: "constant-combinator", to_connector: 1, origin: "script" });
      const again = exportOf(label, "as built");
      expect(again.blueprint.wires).toBeUndefined();
      expect(keys(processorsOf(again)[0]!.tags)).toEqual(["blueprint", "input_values", "tick", "value_id"]);
    });
  });

  describe("b: the inner blueprint", () => {
    it("as the mod's editor saves it: entities numbered in the game's order, icons, no label, and tags on every entity of the mod and on the lamp", () => {
      const body = innerOf(sample("processor"));
      expect(body.entities!.map((entity) => entity.entity_number)).toEqual(body.entities!.map((_entity, index) => index + 1));
      expect(body.label).toBeUndefined();
      expect(body.icons).toBeDefined();
      const tagged = Object.fromEntries(body.entities!.filter((entity) => entity.tags).map((entity) => [entity.name, keys(entity.tags)]));
      expect(tagged).toEqual({
        [INTERNAL]: ["green_display", "index", "input", "label", "output", "red_display"],
        "compaktcircuit-input": ["default_value", "label", "signal", "type", "value_id", "width"],
        "compaktcircuit-display": ["color", "halign", "is_internal", "offsetx", "offsety", "orientation", "scale", "text", "type", "valign"],
        "small-lamp": ["ext_name", "ext_position"],
      });
      expect(body.entities!.filter((entity) => !entity.tags).map((entity) => entity.name).sort()).toEqual(["arithmetic-combinator", "compaktcircuit-internal_connector", "constant-combinator", "decider-combinator"]);
      expect(body.entities!.filter((entity) => entity.name === INTERNAL).map((entity) => entity.tags)).toEqual([
        { green_display: 0, index: 1, input: true, label: "in", output: false, red_display: 0 }, { green_display: 0, index: 2, input: false, label: "out", output: true, red_display: 0 },
      ]);
      expect(body.wires!.every(([from, , to]) => from < to)).toBe(true);
    });

    it("the same for every size of processor", () => {
      const [large, small, eight] = ["processor", "processor_1x1", "processor-1x1_8"].map((name) => innerOf(sample(name))) as [Body, Body, Body];
      const lamp = (body: Body): { ext_name: string; ext_position: Position } => body.entities!.find((entity) => entity.name === "small-lamp")!.tags as { ext_name: string; ext_position: Position };
      // Where a lamp shows on the processor depends on the size of the processor; nothing else in the circuit does.
      const withoutLamp = (body: Body): unknown => ({ ...body, entities: body.entities!.map((entity) => (entity.name === "small-lamp" ? { ...entity, tags: undefined } : entity)) });
      expect(withoutLamp(small)).toEqual(withoutLamp(large));
      expect(withoutLamp(eight)).toEqual(withoutLamp(large));
      expect([large, small, eight].map((body) => lamp(body).ext_name)).toEqual(["compaktcircuit-lamp1", "compaktcircuit-lamp1", "compaktcircuit-lamp1"]);
      expect(lamp(small).ext_position).toEqual(lamp(eight).ext_position);
      expect(lamp(small).ext_position).not.toEqual(lamp(large).ext_position);
    });

    it("the string of a processor that was built and not opened is the string of its blueprint, byte for byte; the editor writes another", () => {
      const steps = stepsOf(`sample: ${PROCESSOR}`, "blueprint");
      expect(steps.find((step) => step.as === "as built")!.innerAsImported).toEqual([true]);
      expect(steps.find((step) => step.as === "plain")!.innerAsImported).toEqual([false]);
      expect(innerOf(exportOf(`sample: ${PROCESSOR}`, "as built")).label).toBe("inner");
    });

    it("a nested processor is an entity with tags of its own, and its connection points name it by proc_index and themselves by iopoint_index", () => {
      const body = innerOf(sample("nested"));
      const nested = body.entities!.find(isProcessor)!;
      expect(nested.name).toBe(SMALL);
      expect(keys(nested.tags)).toEqual(["blueprint", "input_values", "tick"]);
      const points = body.entities!.filter((entity) => entity.name === IOPOINT);
      expect(points.map((entity) => entity.tags!.proc_index)).toEqual([nested.entity_number, nested.entity_number, nested.entity_number, nested.entity_number]);
      expect(points.map((entity) => entity.tags!.iopoint_index).sort()).toEqual([1, 2, 3, 4]);
      expect(points.every((entity) => keys(entity.tags).join() === "iopoint_index,proc_index")).toBe(true);
      // The circuit inside the nested processor was not opened: it is the blueprint written by hand, label and all.
      expect((nested.tags!.blueprint as Exported).blueprint.label).toBe("inner");
      expect(signalsOf("sample: nested processor")).toEqual([[1, 2, ...NESTED_OUT], [1, 2, ...NESTED_OUT]]);
    });
  });

  describe("c: blueprint and circuits", () => {
    it("with both the blueprint is built and circuits is gone from the export", () => {
      const label = "c: blueprint and circuits disagree";
      expect(signalsOf(label)).toEqual([[1, 2, ...OUT]]);
      expect(keys(processorsOf(exportOf(label, "as built"))[0]!.tags)).toEqual(["blueprint", "input_values", "tick", "value_id"]);
      expect(stepsOf(label, "blueprint")[0]!.innerAsImported).toEqual([true]);
    });

    it("circuits alone builds a processor with nothing in it, which is exported without tags", () => {
      const label = "c: circuits alone";
      const [kept] = stepsOf(label, "processors")[0]!.processors!;
      expect(kept).toMatchObject({ hasBlueprint: false, hasCircuits: false, standing: { "compaktcircuit-device": 1, [IOPOINT]: 16, [PROCESSOR]: 1 } });
      expect(signalsOf(label)).toEqual([[1, 2, {}, {}]]);
      expect(processorsOf(exportOf(label, "as built"))[0]!.tags).toBeUndefined();
    });
  });

  describe("d: models", () => {
    it("two processors of one model with different circuits are both built as they are when the mod has no such model, and none is stored", () => {
      const label = "d: one model, two circuits, no model stored";
      expect(signalsOf(label)).toEqual([[1, 2, { "signal-A": 5 }, { "signal-C": 1 }], [2, 2, { "signal-A": 7 }, { "signal-C": 1 }]]);
      expect(stepsOf(label, "models")[0]!.models).toEqual([]);
      const written = processorsOf(exportOf(label, "as built"));
      expect(written.map((entity) => entity.tags!.model)).toEqual(["face-twins", "face-twins"]);
      expect(written.map((entity) => constantOf((entity.tags!.blueprint as Exported).blueprint, "signal-A"))).toEqual([5, 7]);
    });

    it("a stored model replaces the circuit of a processor whose tick is before the model's, silently; a later tick or none keeps the processor's own", () => {
      const label = "d: a stored model and the tick of a processor";
      const [stored, after] = stepsOf(label, "models").map((step) => step.models!);
      expect(stored).toHaveLength(1);
      expect(constantOf(stored![0]!.blueprint.blueprint, "signal-A")).toBe(5);
      expect(after).toEqual(stored);
      const sent = caseOf(label).steps.filter((step) => step.op === "import")[1]!.sent!;
      expect(processorsOf(sent).map((entity) => [entity.tags!.model, entity.tags!.tick])).toEqual([["face-model", 1], ["face-model", 100000], ["face-model", undefined], [undefined, undefined]]);
      expect(stored![0]!.tick).toBeGreaterThan(1);
      expect(signalsOf(label).map(([processor, , red]) => [processor, red["signal-A"]])).toEqual([[1, 5], [2, 5], [3, 7], [4, 7], [5, 5]]);
      const written = processorsOf(exportOf(label, "as built"));
      expect(written.map((entity) => [entity.name, entity.tags!.model, constantOf((entity.tags!.blueprint as Exported).blueprint, "signal-A")])).toEqual([
        [SMALL, "face-model", 5], [SMALL, "face-model", 5], [SMALL, "face-model", 7], [SMALL, "face-model", 7], [PROCESSOR, undefined, undefined],
      ]);
      // The nested processor is built from the model, and the blueprint of the processor around it still has the circuit it came with.
      const nested = innerOf(exportOf(label, "as built"), 4).entities!.find(isProcessor)!;
      expect([nested.tags!.model, nested.tags!.tick, constantOf((nested.tags!.blueprint as Exported).blueprint, "signal-A")]).toEqual(["face-model", 1, 7]);
    });
  });

  describe("e: proc_index", () => {
    const sentOrder = (label: string): unknown => stepsOf(label, "reexport")[0]!.sent!.blueprint.entities!.map((entity) => [entity.entity_number, entity.tags?.proc_index]);
    const readOrder = (label: string): unknown => stepsOf(label, "reexport")[0]!.exported!.blueprint.entities!.map((entity) => [entity.entity_number, entity.tags?.proc_index]);

    it("the game numbers the entities of a blueprint anew in the order of the list when it reads one, moves the wires along and leaves tags alone", () => {
      expect(sentOrder("e: entities in reverse order, numbers kept")).toEqual([[8, undefined], [7, undefined], [6, 4], [5, 4], [4, undefined], [3, 4], [2, 4], [1, undefined]]);
      expect(readOrder("e: entities in reverse order, numbers kept")).toEqual([[1, undefined], [2, undefined], [3, 4], [4, 4], [5, undefined], [6, 4], [7, 4], [8, undefined]]);
      expect(readOrder("e: numbers with gaps")).toEqual([[1, undefined], [2, 40], [3, 40], [4, undefined], [5, 40], [6, 40], [7, undefined], [8, undefined]]);
      for (const label of ["e: entities in reverse order, numbers kept", "e: entities in reverse order, renumbered"]) expect(stepsOf(label, "reexport")[0]!.exported!.blueprint.wires).toEqual([[1, 1, 3, 1], [1, 1, 2, 1], [1, 2, 3, 2], [4, 1, 8, 1]]);
    });

    it("proc_index is the place of the nested processor in the list, from 1: entities in another order with proc_index following build the same", () => {
      expect(sentOrder("e: entities in reverse order, renumbered")).toEqual([[1, undefined], [2, undefined], [3, 5], [4, 5], [5, undefined], [6, 5], [7, 5], [8, undefined]]);
      expect(signalsOf("e: entities in reverse order, renumbered")).toEqual([[1, 2, ...NESTED_OUT], [1, 2, ...NESTED_OUT]]);
    });

    it.each(["e: entities in reverse order, numbers kept", "e: proc_index left behind", "e: numbers with gaps"])("%s: the nested processor is cut off without an error, until the mod's editor saves the circuit", (label) => {
      expect(stepsOf(label, "build")[0]).toMatchObject({ left: {} });
      expect(stepsOf(label, "build")[0]!.errors).toBeUndefined();
      expect(signalsOf(label)).toEqual([[1, 2, { "signal-D": 4 }, {}], [1, 2, ...NESTED_OUT]]);
      const saved = innerOf(exportOf(label, "edited"));
      expect(saved.entities!.filter((entity) => entity.name === IOPOINT).map((entity) => entity.tags!.proc_index)).toEqual(Array(4).fill(saved.entities!.find(isProcessor)!.entity_number));
    });
  });

  describe("f: tags of ours", () => {
    const label = "f: tags of ours";
    const ours = { "face-note": "kept", "face-list": [1, 2, { deep: true }] };
    const outside = (as: string): unknown => exportOf(label, as).blueprint.entities!.filter((entity) => !entity.name.startsWith("compaktcircuit-")).map((entity) => [entity.name, entity.tags]);

    it("ghosts keep every tag", () => {
      expect(outside("ghosts")).toEqual([["decider-combinator", ours], ["constant-combinator", ours]]);
      expect(processorsOf(exportOf(label, "ghosts"))[0]!.tags).toMatchObject(ours);
    });

    it("built entities have none: the game keeps no tags on an entity, and the mod writes its own on a processor", () => {
      expect(outside("built")).toEqual([["decider-combinator", undefined], ["constant-combinator", undefined]]);
      expect(keys(processorsOf(exportOf(label, "built"))[0]!.tags)).toEqual(["blueprint", "input_values", "tick", "value_id"]);
    });

    it("inside the processor they last as long as the inner string does, which is until the mod's editor saves the circuit", () => {
      const tagsOf = (as: string, name: string): unknown => innerOf(exportOf(label, as)).entities!.filter((entity) => entity.name === name).map((entity) => entity.tags);
      expect(tagsOf("built", "decider-combinator")).toEqual([ours]);
      expect((tagsOf("built", INTERNAL) as Tags[])[0]).toMatchObject(ours);
      expect(tagsOf("edited", "decider-combinator")).toEqual([undefined]);
      expect(keys((tagsOf("edited", INTERNAL) as Tags[])[0])).toEqual(["green_display", "index", "input", "label", "output", "red_display"]);
    });
  });

  describe("g: what the mod does not check", () => {
    it("a lamp with settings and without the tags ext_name and ext_position stops the mod with an error while the processor is built", () => {
      const label = "g: lamp without the mod's tags";
      const [error] = stepsOf(label, "build")[0]!.errors!;
      expect(error).toContain("The mod Compakt circuits (2.2.0) caused a non-recoverable error.");
      expect(error).toContain("Error while running event compaktcircuit::script_raised_revive");
      expect(error).toContain("LuaConstantCombinatorControlBehavior doesn't contain key use_colors.");
      expect(signalsOf(label)).toEqual([[1, 2, {}, {}]]);
    });

    it("an entity on the last tile of the editing area is built and saved", () => {
      const label = "g: inner blueprint out to x = 16.5";
      expect(signalsOf(label)).toEqual([[1, 2, ...OUT], [1, 3, { "signal-E": 8 }, {}], [1, 2, ...OUT], [1, 3, { "signal-E": 8 }, {}]]);
      expect(innerOf(exportOf(label, "edited")).entities).toHaveLength(7);
    });

    it.each([17.5, 40.5])("with an entity at x = %s the packed circuit works, the mod's editor builds none of the circuit and saves an empty blueprint", (x) => {
      const label = `g: inner blueprint out to x = ${x}`;
      expect(signalsOf(label).slice(0, 2)).toEqual([[1, 2, ...OUT], [1, 3, { "signal-E": 8 }, {}]]);
      expect(stepsOf(label, "inner")[0]!.entities!.filter((entity) => !/energy|radar/.test(entity.name))).toEqual([]);
      expect(innerOf(exportOf(label, "edited")).entities).toBeUndefined();
      expect(signalsOf(label)[2]).toEqual([1, 2, {}, {}]);
    });

    it("a wire longer than the game lets it be is gone once the editor built the circuit", () => {
      const label = "g: a wire longer than its reach";
      expect(caseOf(label).steps.find((step) => step.op === "import")!.sent!.blueprint.entities![0]!.tags!.blueprint).toMatchObject({ blueprint: { wires: expect.arrayContaining([[5, 1, 6, 1]]) } });
      expect(signalsOf(label)).toEqual([[1, 2, ...OUT], [1, 2, ...OUT]]);
      expect(innerOf(exportOf(label, "edited")).wires).toEqual([[1, 1, 2, 1], [2, 3, 5, 1], [3, 1, 5, 1], [3, 2, 4, 2], [4, 4, 5, 2]]);
    });

    it("an internal iopoint without tags is connected to nothing; the editor gives it the first free index and saves it with index and label alone", () => {
      const label = "g: internal iopoint without tags";
      expect(signalsOf(label)).toEqual([[1, 1, {}, {}], [1, 2, {}, {}], [1, 1, {}, {}], [1, 2, ...OUT]]);
      expect(stepsOf(label, "inner")[0]!.internalIopoints).toEqual([{ index: 1, label: "in", input: true, output: false, red_display: 0, green_display: 0 }, { index: 2, label: "" }]);
      expect(innerOf(exportOf(label, "edited")).entities!.filter((entity) => entity.name === INTERNAL).map((entity) => entity.tags)[1]).toEqual({ index: 2, label: "" });
    });

    it("two internal iopoints with one index are both on that connection point, and stay so", () => {
      const label = "g: index used twice";
      const both = [1, 2, { "signal-A": 5, "signal-B": 3 }, {}];
      expect(signalsOf(label)).toEqual([[1, 1, {}, {}], both, [1, 1, {}, {}], both]);
      expect(innerOf(exportOf(label, "edited")).entities!.filter((entity) => entity.name === INTERNAL).map((entity) => [entity.tags!.index, entity.tags!.label])).toEqual([[2, "one"], [2, "two"]]);
    });

    it("an index the processor has no connection point for is connected to nothing, raises nothing, and is saved as it is", () => {
      const label = "g: index out of range";
      expect(stepsOf(label, "build")[0]!.errors).toBeUndefined();
      expect(signalsOf(label)).toEqual([1, 2, 3, 4, 1, 2, 3, 4].map((point) => [1, point, {}, {}]));
      expect(innerOf(exportOf(label, "edited")).entities!.filter((entity) => entity.name === INTERNAL).map((entity) => entity.tags!.index)).toEqual([7, 0]);
    });
  });

  describe("h: a round trip", () => {
    const label = "h: a constant changed outside the game";
    // The tick is that of the export and the value_id is counted up by the mod per game: neither says anything about the circuit.
    const changes = (as: string): unknown =>
      stepsOf(label, "blueprint").find((step) => step.as === as)!.differences!.map(({ path, was, is }) => [path.replace(/^blueprint\.entities\[8\]\.tags\./, ""), was, is]).filter(([path]) => path !== "tick" && path !== "value_id");
    const count = "blueprint.blueprint.entities[3].control_behavior.sections.sections[0].filters[0].count";

    it("the changed constant is in the circuit the mod builds and in the export, whose inner string is the one that was sent", () => {
      expect(signalsOf(label)).toEqual([[1, 2, { "signal-A": 11 }, { "signal-C": 1 }], [1, 2, { "signal-A": 11 }, { "signal-C": 1 }]]);
      expect(stepsOf(label, "blueprint")[0]!.innerAsImported).toEqual([true]);
      expect(changes("as built")).toEqual([[count, 5, 11]]);
    });

    it("after the mod's editor saved the circuit nothing but the constant differs from the sample", () => {
      expect(changes("edited")).toEqual([[count, 5, 11]]);
    });
  });
});
