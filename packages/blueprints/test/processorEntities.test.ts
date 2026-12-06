// The entities of the mod "Compakt circuits" through the editor, against the blueprints the game exported (fixture F-31,
// docs/factorio-audit.md 16): with the mod in the game data a processor is kept although no wire connects to it, every entity of
// the mod keeps its tags and its wires, and a connection point of a nested processor is exported naming the place its processor
// has by then. "The mod on" is here what it is in the application: the entity table has the mod's entities.
import { existsSync, readFileSync } from "node:fs";
import { analyze, printCircuit } from "@face/language";
import { setEntityTable, STANDARD_ENTITY_TABLE, type Circuit, type Entity } from "@face/model";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMPAKT_ENTITY_TABLE } from "../../../tests/fixtures/game/compaktEntities.ts";
import { decodeBlueprintString, exportBlueprint, importBlueprint, type ExportWarning } from "../src/index.ts";

interface Record_ { readonly entity_number: number; readonly name: string; readonly position: { readonly x: number; readonly y: number }; readonly direction?: number; readonly tags?: Readonly<Record<string, unknown>>; readonly control_behavior?: unknown }
type Wire = readonly [number, number, number, number];
interface Body { readonly entities: readonly Record_[]; readonly wires?: readonly Wire[]; readonly icons?: unknown }
interface File { readonly blueprint: Body }
interface Sample { readonly name: string; readonly exported: unknown }
interface Step { readonly op: string; readonly sent?: File }
interface Fixture { readonly samples: readonly Sample[]; readonly cases: readonly { readonly label: string; readonly steps: readonly Step[] }[] }

const FIXTURE = new URL("../../../tests/fixtures/game/F-31-compakt-circuit.json", import.meta.url);
const fixture = existsSync(FIXTURE) ? (JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture) : undefined;

const PROCESSORS = new Set(["compaktcircuit-processor", "compaktcircuit-processor_1x1", "compaktcircuit-processor-1x1_8"]);
const POINT = "compaktcircuit-iopoint";

/** Every blueprint of a sample: the one the game exported, those of a book, and the circuit inside every processor, decoded by the package, down to the last one. */
function blueprintsOf(data: unknown, where: string): [string, File][] {
  const node = data as { blueprint?: Body; blueprint_book?: { blueprints?: unknown[] } };
  if (node.blueprint_book) return (node.blueprint_book.blueprints ?? []).flatMap((item, index) => blueprintsOf(item, `${where}[${index}]`));
  if (!node.blueprint) return [];
  const inner = node.blueprint.entities.flatMap((entity) => {
    if (typeof entity.tags?.blueprint !== "string") return [];
    const decoded = decodeBlueprintString(entity.tags.blueprint);
    if (!decoded.ok) throw new Error(`${where}: the circuit of entity ${entity.entity_number} does not decode: ${decoded.message}`);
    return blueprintsOf(decoded.data, `${where} > ${entity.entity_number}`);
  });
  return [[where, { blueprint: node.blueprint }], ...inner];
}

const ALL: [string, File][] = (fixture?.samples ?? []).flatMap((sample) => blueprintsOf(sample.exported, sample.name));
const blueprintAt = (where: string): File => ALL.find(([name]) => name === where)![1];

function imported(data: unknown): Circuit {
  const result = importBlueprint(data);
  if (!result.ok) throw new Error(result.message);
  return result.circuit;
}

/** The blueprint of a circuit after the circuit went through its source text, which is all the editor holds of it. */
function exportedFromSource(circuit: Circuit): { blueprint: Body; warnings: readonly ExportWarning[]; source: string } {
  const source = printCircuit(circuit);
  const parsed = analyze(source);
  const errors = parsed.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  if (!parsed.circuit || errors.length) throw new Error(`The source has errors: ${errors.map((error) => error.message).join("; ")}`);
  const result = exportBlueprint(parsed.circuit);
  if (!result.ok) throw new Error(result.problems.map((problem) => problem.message).join("; "));
  return { blueprint: result.data.blueprint as unknown as Body, warnings: result.warnings, source };
}

/** Wires as a set: each with its lower end first, sorted. The game and the editor list them in orders of their own. */
const wireSet = (wires: readonly Wire[] | undefined): string[] => (wires ?? []).map(([a, b, c, d]) => (a < c || (a === c && b <= d) ? [a, b, c, d] : [c, d, a, b]).join(" ")).sort();
const withoutSettings = ({ control_behavior: _settings, ...rest }: Record_): unknown => rest;

describe.skipIf(!fixture)("the entities of compakt circuits, Factorio 2.1.26 with compaktcircuit 2.2.0 (fixture F-31)", () => {
  describe("with the mod in the game data", () => {
    beforeAll(() => setEntityTable(COMPAKT_ENTITY_TABLE));
    afterAll(() => setEntityTable(STANDARD_ENTITY_TABLE));

    it("has the eight samples and the circuits inside their processors, nested ones among them", () => {
      expect(ALL.map(([where]) => where)).toEqual([
        "processor", "processor > 9", "wired", "wired > 10", "book[0]", "book[0] > 10", "processor_1x1", "processor_1x1 > 3", "processor-1x1_8", "processor-1x1_8 > 5", "nested", "nested > 9", "nested > 9 > 4",
        "model", "model > 3", "nested-model", "nested-model > 9", "nested-model > 9 > 4",
      ]);
    });

    // Compared are the entities in their order, which an import and an export keep, each as its whole record: number, name,
    // position, direction, variation, settings, tags; and the wires as a set. One blueprint was written by hand for the probe
    // and has no icons: the editor writes a decider combinator as the game does, not as that hand did, so its settings are left out.
    it.each(ALL)("%s: imported and exported again it has the same entities, tags and wires", (_where, file) => {
      const result = importBlueprint(file);
      expect(result.ok && { entities: result.report.entities, dropped: result.report.dropped, wires: { ...result.report.wires, imported: 0 }, settings: result.report.settings }).toEqual({
        entities: file.blueprint.entities.length, dropped: [], wires: { imported: 0, copper: 0, toDropped: 0, invalid: 0 }, settings: [],
      });
      const { blueprint, warnings } = exportedFromSource(imported(file));
      expect(warnings).toEqual([]);
      const form = file.blueprint.icons === undefined ? withoutSettings : (entity: Record_): unknown => entity;
      expect(blueprint.entities.map(form)).toEqual(file.blueprint.entities.map(form));
      for (const [index, entity] of file.blueprint.entities.entries()) expect(JSON.stringify(blueprint.entities[index]!.tags), `${entity.entity_number} ${entity.name}`).toBe(JSON.stringify(entity.tags));
      expect(wireSet(blueprint.wires)).toEqual(wireSet(file.blueprint.wires));
      expect(wireSet(blueprint.wires)).toHaveLength(new Set(wireSet(file.blueprint.wires)).size);
    });

    it("reads every entity of the mod as what the game data says it is", () => {
      const kinds = new Map<string, Set<string>>();
      for (const [, file] of ALL) for (const entity of imported(file).entities) if (entity.prototype.startsWith("compaktcircuit-")) kinds.set(entity.prototype, (kinds.get(entity.prototype) ?? new Set()).add(entity.kind));
      expect(Object.fromEntries([...kinds].sort().map(([name, set]) => [name, [...set].join()]))).toEqual({
        "compaktcircuit-display": "lamp",
        "compaktcircuit-input": "constant",
        "compaktcircuit-internal_connector": "pole",
        "compaktcircuit-internal_iopoint": "pole",
        "compaktcircuit-iopoint": "lamp",
        "compaktcircuit-processor": "entity",
        "compaktcircuit-processor-1x1_8": "entity",
        "compaktcircuit-processor_1x1": "entity",
      });
    });

    it("keeps a processor with all it says and the place it had in the list, and its connection points on it", () => {
      const file = blueprintAt("wired");
      const circuit = imported(file);
      const record = file.blueprint.entities.find((entity) => PROCESSORS.has(entity.name))!;
      const processor = circuit.entities.find((entity) => PROCESSORS.has(entity.prototype))!;
      expect(processor).toMatchObject({ kind: "entity", name: "compaktcircuit_processor1", settings: {}, placement: { tile: record.position, direction: "north" } });
      expect(JSON.parse(processor.blueprintData!)).toEqual({ entity_number: record.entity_number, variation: 1, tags: record.tags });
      expect(Object.keys(JSON.parse(processor.blueprintData!) as object)).toEqual(["entity_number", "variation", "tags"]);
      const points = circuit.entities.filter((entity) => entity.prototype === POINT);
      expect(points).toHaveLength(16);
      // A connection point of a processor in the open has neither tags nor settings: nothing is kept for it.
      for (const point of points) expect(point).not.toHaveProperty("blueprintData");
      // The wires from outside go to the points, never to the processor.
      const ends = new Set(circuit.wires.flatMap((wire) => [wire.a.entity, wire.b.entity]));
      expect(circuit.wires).toHaveLength(3);
      expect(ends.has(processor.id)).toBe(false);
      expect(points.filter((point) => ends.has(point.id)).length).toBeGreaterThan(0);
    });

    it("keeps the direction of a processor that does not face north", () => {
      const [processor] = blueprintAt("processor").blueprint.entities.filter((entity) => PROCESSORS.has(entity.name));
      for (const direction of [4, 8, 12]) {
        const { blueprint } = exportedFromSource(imported({ blueprint: { item: "blueprint", version: 562954250092544, entities: [{ ...processor, entity_number: 1, direction }] } }));
        expect(blueprint.entities).toEqual([{ entity_number: 1, name: processor!.name, position: processor!.position, direction, variation: 1, tags: processor!.tags }]);
      }
    });

    describe("proc_index of the connection points of a nested processor", () => {
      const file = (): File => blueprintAt("nested > 9");
      const place = (blueprint: Body): number => blueprint.entities.find((entity) => PROCESSORS.has(entity.name))!.entity_number;
      const links = (blueprint: Body): unknown[] => blueprint.entities.filter((entity) => entity.name === POINT).map((entity) => entity.tags);
      /** The wires with names in place of numbers, so that two blueprints with other numbers compare. */
      const namedWires = (blueprint: Body, names: readonly string[]): string[] => (blueprint.wires ?? []).map(([a, b, c, d]) => [`${names[a - 1]}.${b}`, `${names[c - 1]}.${d}`].sort().join(" ")).sort();
      const namesOf = (circuit: Circuit): string[] => circuit.entities.map((entity) => entity.name);

      it("is in the source as it was read, beside the place the processor kept", () => {
        const { source } = exportedFromSource(imported(file()));
        const at = place(file().blueprint);
        expect(at).toBe(4);
        expect(source).toContain(`blueprint-data = "{\\"entity_number\\":${at},\\"variation\\":1,\\"tags\\":{\\"blueprint\\":\\"0eN`);
        expect(source.match(/blueprint-data = "\{\\"tags\\":\{\\"iopoint_index\\":\d,\\"proc_index\\":4\}\}"/g)).toHaveLength(4);
      });

      it("comes back as it was when nothing changed", () => {
        const { blueprint, warnings } = exportedFromSource(imported(file()));
        expect(links(blueprint)).toEqual(links(file().blueprint));
        expect(links(blueprint)).toEqual([4, 3, 1, 2].map((point) => ({ iopoint_index: point, proc_index: 4 })));
        expect(warnings).toEqual([]);
      });

      it("follows the processor when an entity is written into the source in front of it", () => {
        const circuit = imported(file());
        const source = printCircuit(circuit).replace("{\n", "{\n    constant-combinator added at (0, 0) tile (10.5, 10.5) {\n    }\n\n");
        const parsed = analyze(source);
        expect(parsed.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
        expect(parsed.circuit!.entities.map((entity) => entity.name)).toEqual(["added", ...namesOf(circuit)]);
        const result = exportBlueprint(parsed.circuit!);
        const blueprint = (result.ok ? result.data.blueprint : undefined) as unknown as Body;
        expect(place(blueprint)).toBe(5);
        expect(links(blueprint)).toEqual([4, 3, 1, 2].map((point) => ({ iopoint_index: point, proc_index: 5 })));
        expect(namedWires(blueprint, ["added", ...namesOf(circuit)])).toEqual(namedWires(file().blueprint, namesOf(circuit)));
        // What the source says has not changed: the link is found again from it the next time, wherever the processor stands then.
        expect(source.match(/\\"proc_index\\":4/g)).toHaveLength(4);
      });

      it("follows the processor when the entities come in another order", () => {
        const circuit = imported(file());
        for (const order of [[...circuit.entities].reverse(), [...circuit.entities.slice(5), ...circuit.entities.slice(0, 5)], [...circuit.entities].sort((a, b) => a.name.localeCompare(b.name))]) {
          const { blueprint, warnings } = exportedFromSource({ ...circuit, entities: order });
          const at = order.findIndex((entity) => PROCESSORS.has(entity.prototype)) + 1;
          expect(place(blueprint)).toBe(at);
          expect(links(blueprint).map((tags) => (tags as { proc_index: number }).proc_index)).toEqual([at, at, at, at]);
          expect((links(blueprint) as { iopoint_index: number }[]).map((tags) => tags.iopoint_index).sort()).toEqual([1, 2, 3, 4]);
          expect(Object.keys(links(blueprint)[0] as object)).toEqual(["iopoint_index", "proc_index"]);
          expect(namedWires(blueprint, order.map((entity) => entity.name))).toEqual(namedWires(file().blueprint, namesOf(circuit)));
          expect(warnings).toEqual([]);
        }
      });

      it("writes a point whose processor is gone as the mod does, deleted, and says so", () => {
        const circuit = imported(file());
        const remaining = circuit.entities.filter((entity) => !PROCESSORS.has(entity.prototype));
        const { blueprint, warnings } = exportedFromSource({ ...circuit, entities: remaining });
        const points = remaining.filter((entity) => entity.prototype === POINT).map((entity) => entity.name);
        expect(links(blueprint)).toEqual([{ __delete: true }, { __delete: true }, { __delete: true }, { __delete: true }]);
        expect(warnings).toEqual([{
          code: "unlinked", entities: points,
          message: `${points.map((name) => `'${name}'`).join(", ")} name an entity by its place in the blueprint ('proc_index') that is not in the circuit. They are written as deleted ('__delete') and without their wires, which removes them when the blueprint is built`,
        }]);
        // The wires of such a point go with it: the mod stops the game at a wire to a point it has deleted ("g: a connection point marked deleted that has a wire").
        const deleted = new Set(blueprint.entities.filter((entity) => entity.name === POINT).map((entity) => entity.entity_number));
        expect(file().blueprint.wires!.filter(([from, , to]) => [from, to].some((end) => file().blueprint.entities[end - 1]!.name === POINT))).toHaveLength(3);
        expect((blueprint.wires ?? []).filter(([from, , to]) => deleted.has(from) || deleted.has(to))).toEqual([]);
        expect(blueprint.wires).toHaveLength(file().blueprint.wires!.length - 3);
        // Everything else is as it was, the tags of the other entities included.
        const others = (body: Body): unknown[] => body.entities.filter((entity) => entity.name !== POINT && !PROCESSORS.has(entity.name)).map(({ entity_number: _number, ...rest }) => rest);
        expect(others(blueprint)).toEqual(others(file().blueprint));
        // Read again, such a point has nothing to follow and stays as it is.
        const again = exportedFromSource(imported({ blueprint: { ...blueprint, item: "blueprint", version: 562954250092544 } }));
        expect(links(again.blueprint)).toEqual(links(blueprint));
        expect(again.warnings).toEqual([]);
      });

      it("takes the nearer one of two processors that kept the same place, as a copy in the editor makes them", () => {
        const circuit = imported(file());
        const shifted = (entity: Entity): Entity => ({ ...entity, id: `${entity.id}c`, name: `${entity.name}_copy`, placement: { ...entity.placement, tile: { x: entity.placement!.tile!.x + 40, y: entity.placement!.tile!.y } } }) as Entity;
        const group = circuit.entities.filter((entity) => PROCESSORS.has(entity.prototype) || entity.prototype === POINT);
        // The copy of the processor first, so that it is the first with that place for the points of both.
        const copies = group.map(shifted).sort((a, b) => Number(PROCESSORS.has(b.prototype)) - Number(PROCESSORS.has(a.prototype)));
        const { blueprint, warnings } = exportedFromSource({ ...circuit, entities: [...copies, ...circuit.entities] });
        const processors = blueprint.entities.filter((entity) => PROCESSORS.has(entity.name));
        expect(processors.map((entity) => entity.entity_number)).toEqual([1, 9]);
        for (const point of blueprint.entities.filter((entity) => entity.name === POINT)) {
          const own = processors.find((processor) => Math.abs(processor.position.x - point.position.x) < 1)!;
          expect(point.tags!.proc_index, `point ${point.entity_number}`).toBe(own.entity_number);
        }
        expect(warnings.map((warning) => warning.code)).toEqual([]);
      });

      it("reads the tag as the game does, as a place in the list and not as an entity number", () => {
        const sent = (label: string): File => fixture!.cases.find((entry) => entry.label === label)!.steps.find((step) => step.op === "reexport")!.sent!;
        // In another order, numbered anew, the tag following: the game builds the same circuit, and so the export says the same.
        const renumbered = sent("e: entities in reverse order, renumbered");
        const kept = exportedFromSource(imported(renumbered));
        expect(links(kept.blueprint)).toEqual(links(renumbered.blueprint));
        expect(place(kept.blueprint)).toBe((links(renumbered.blueprint)[0] as { proc_index: number }).proc_index);
        expect(kept.warnings).toEqual([]);
        // What the game cuts off without a word (the tag names a place where no processor stands) the export says, and writes the points as deleted.
        for (const label of ["e: entities in reverse order, numbers kept", "e: proc_index left behind", "e: numbers with gaps"]) {
          const cut = exportedFromSource(imported(sent(label)));
          expect(links(cut.blueprint), label).toEqual(Array(4).fill({ __delete: true }));
          expect(cut.warnings.map((warning) => [warning.code, warning.entities.length]), label).toEqual([["unlinked", 4]]);
        }
      });
    });
  });

  describe("without the mod in the game data", () => {
    it("drops the entities of the mod as every entity the editor does not know, with their wires, as before", () => {
      const wired = blueprintAt("wired");
      const outer = importBlueprint(wired);
      expect(outer.ok && { entities: outer.circuit.entities.map((entity) => entity.prototype), dropped: outer.report.dropped, wires: outer.report.wires }).toEqual({
        entities: wired.blueprint.entities.filter((entity) => !entity.name.startsWith("compaktcircuit-")).map((entity) => entity.name),
        dropped: [{ name: "compaktcircuit-iopoint", count: 16, reason: "unknown" }, { name: "compaktcircuit-processor", count: 1, reason: "unknown" }],
        wires: { imported: 0, copper: 0, toDropped: 3, invalid: 0 },
      });
      const plain = importBlueprint(blueprintAt("processor"));
      expect(plain.ok && plain.circuit.entities).toEqual([]);
      const inner = importBlueprint(blueprintAt("nested > 9"));
      expect(inner.ok && inner.report.dropped).toEqual([{ name: "compaktcircuit-iopoint", count: 4, reason: "unknown" }, { name: "compaktcircuit-internal_iopoint", count: 2, reason: "unknown" }, { name: "compaktcircuit-processor_1x1", count: 1, reason: "unknown" }]);
    });

    it("keeps the tags of the entities it knows, a lamp inside a processor among them", () => {
      const file = blueprintAt("processor > 9");
      const lamp = file.blueprint.entities.find((entity) => entity.name === "small-lamp")!;
      const circuit = imported(file);
      expect(circuit.entities.map((entity) => entity.prototype).sort()).toEqual(["arithmetic-combinator", "constant-combinator", "decider-combinator", "small-lamp"]);
      expect(JSON.parse(circuit.entities.find((entity) => entity.kind === "lamp")!.blueprintData!)).toEqual({ tags: lamp.tags });
      expect(exportedFromSource(circuit).blueprint.entities.find((entity) => entity.name === "small-lamp")!.tags).toEqual(lamp.tags);
    });
  });
});
