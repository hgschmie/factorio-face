// Compakt circuits in a project: a blueprint or book of the game with processors of the mod (fixture F-31: a single processor,
// a wired one, one with a processor inside, one in a book) is kept, the circuit inside a processor is chosen as the circuit of
// the project, and the edited circuit is written back into that processor. With the game data of the mod, and without it.
import { readFileSync } from "node:fs";
import { compaktLampTags, decodeBlueprintString, encodeBlueprintString, readCompaktCircuit, type Blueprint, type CompaktPath } from "@face/blueprints";
import { createCatalog, type CatalogData } from "@face/catalog";
import { setEntityTable, STANDARD_ENTITY_TABLE } from "@face/model";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import standard from "../../../../packages/catalog/data/catalog-2.1.26.json" with { type: "json" };
import { COMPAKT_ENTITY_TABLE, COMPAKT_MODULE } from "../../../../tests/fixtures/game/compaktEntities.ts";
import type { LoadedProject, ProjectBook } from "../../../desktop/src/ipc.ts";
import { initialTarget } from "../../src/blueprint/bookText.ts";
import { COMPAKT_NEEDS_MOD, compaktAvailable, type BlueprintReading } from "../../src/session/blueprints.ts";
import { bookView, NO_CIRCUIT, storedBook } from "../../src/session/book.ts";
import { findingTexts, processorFindings, withLampTags } from "../../src/session/compakt.ts";
import { isDirty, openProjectFile, sameBook, toProjectData } from "../../src/session/persistence.ts";
import type { ProjectSession } from "../../src/session/projectSession.ts";
import { bookLine } from "../../src/workbench/statusText.ts";
import { createSession, fakeDesktop, project, replaceText, type FakeDesktop } from "./helpers.ts";

const fixture = JSON.parse(readFileSync(new URL("../../../../tests/fixtures/game/F-31-compakt-circuit.json", import.meta.url), "utf8")) as { samples: readonly { name: string; string: string }[] };
const sample = (name: string): string => fixture.samples.find((entry) => entry.name === name)!.string;

const mods = [
  { name: COMPAKT_MODULE, title: "Compakt circuits", version: "2.2.0", requires: ["base", "flib"], recommends: [], featureFlags: [] },
  { name: "flib", title: "Factorio Library", version: "0.17.2", requires: ["base"], recommends: [], featureFlags: [] },
];
const data = standard as unknown as CatalogData;
const catalog = createCatalog({ ...data, modules: [...data.modules, ...mods] });

const VERSION = 562954249109504;
const constant = (number: number, x: number, count: number) => ({
  entity_number: number,
  name: "constant-combinator",
  position: { x: x + 0.5, y: 0.5 },
  control_behavior: { sections: { sections: [{ index: 1, filters: [{ index: 1, type: "virtual", name: "signal-A", quality: "normal", comparator: "=", count }] }] } },
});
const blueprintOf = (entities: readonly object[], label?: string) => ({ blueprint: { item: "blueprint", version: VERSION, ...(label !== undefined && { label }), entities } });
const processor = (number: number, tags: object) => ({ entity_number: number, name: "compaktcircuit-processor", position: { x: 0, y: 0 }, tags });

function fresh(): { readonly session: ProjectSession; readonly desktop: FakeDesktop } {
  const desktop = fakeDesktop();
  return { desktop, session: createSession(undefined, { api: desktop.api, catalog }).session };
}

/** A session on the project that the row `processors` of the item `select` of `text` opens as. */
async function opened(text: string, select: readonly number[], processors?: readonly number[]): Promise<{ readonly session: ProjectSession; readonly desktop: FakeDesktop; readonly reading: BlueprintReading & { kind: "blueprint" } }> {
  const { session, desktop } = fresh();
  const reading = session.commands.readBlueprint(text, select, processors);
  if (reading.kind !== "blueprint") throw new Error(`Not a blueprint: ${JSON.stringify(reading).slice(0, 300)}`);
  expect(await session.commands.openBlueprint(reading.blueprint)).toBe(true);
  return { session, desktop, reading };
}

function keptString(session: ProjectSession): string {
  const exported = session.commands.exportBook();
  if (!exported.ok) throw new Error(exported.message);
  return exported.string;
}

/** The blueprint inside the processor at `path` of a blueprint string. */
function innerOf(string: string, path: CompaktPath): Blueprint {
  const decoded = decodeBlueprintString(string);
  const inner = decoded.ok ? readCompaktCircuit(decoded.data, path) : undefined;
  if (!inner?.ok) throw new Error(`No circuit at ${JSON.stringify(path)}`);
  return (inner.data as unknown as { blueprint: Blueprint }).blueprint;
}

/** The counts of the constants of a blueprint, as its combinators have them. */
const counts = (blueprint: Blueprint): number[] =>
  blueprint.entities.flatMap((entity) => ((entity.control_behavior as { sections?: { sections?: { filters?: { count: number }[] }[] } } | undefined)?.sections?.sections ?? []).flatMap((section) => (section.filters ?? []).map((filter) => filter.count)));

/** Changes the first constant of the source to 77, as a user types it. */
function edit(session: ProjectSession): void {
  const found = /(virtual:signal-[A-Z]) = \d+/.exec(session.state.source);
  if (!found) throw new Error("The source has no constant");
  replaceText(session, found[0], `${found[1]} = 77`);
  expect(session.state.editable).toBe(true);
}

describe("with the game data of the mod", () => {
  beforeAll(() => setEntityTable(COMPAKT_ENTITY_TABLE));
  afterAll(() => setEntityTable(STANDARD_ENTITY_TABLE));

  describe("an import", () => {
    it("lists a blueprint with a processor as itself and its compakt circuit, and keeps the blueprint whichever is opened", () => {
      const { session } = fresh();
      const reading = session.commands.readBlueprint(sample("processor"));
      expect(reading).toMatchObject({
        kind: "book",
        item: "blueprint",
        message: "This blueprint holds 1 compakt circuit. Choose the blueprint itself or the circuit inside one of its processors.",
        unlisted: 0,
        rows: [
          { path: [], depth: 0, kind: "blueprint", label: "Blueprint without a label", detail: "17 entities, 17 known to the editor", importable: true, replaceable: false },
          { path: [], processors: [8], depth: 1, kind: "circuit", label: "Compact processor", detail: "Compakt circuit, 9 entities, at (0, 0)", importable: true, writable: true },
        ],
        book: { name: "Imported blueprint", book: { string: sample("processor"), kind: "blueprint" } },
      });
      const outer = session.commands.readBlueprint(sample("processor"), []);
      expect(outer).toMatchObject({ kind: "blueprint", blueprint: { entities: 17, total: 17, book: { string: sample("processor"), kind: "blueprint" } } });
      expect(outer.kind === "blueprint" && outer.blueprint.book).not.toHaveProperty("processors");
      expect(outer.kind === "blueprint" && outer.blueprint.source).toContain("compaktcircuit-processor ");
      const inner = session.commands.readBlueprint(sample("processor"), [], [8]);
      expect(inner).toMatchObject({ kind: "blueprint", blueprint: { name: "Imported compakt circuit", entities: 9, total: 9, book: { string: sample("processor"), kind: "blueprint", processors: [8] } } });
      expect(inner.kind === "blueprint" && inner.blueprint.source).toContain("compaktcircuit-internal_iopoint pole1");
      expect(inner.kind === "blueprint" && inner.blueprint.source).not.toContain("compaktcircuit-processor ");
    });

    it("lists a processor inside a processor under it, and the circuits of a book under their blueprint", () => {
      const { session } = fresh();
      const nested = session.commands.readBlueprint(sample("nested"));
      expect(nested.kind === "book" && nested.rows.map(({ processors, depth, label, detail }) => ({ processors, depth, label, detail }))).toEqual([
        { processors: undefined, depth: 0, label: "Blueprint without a label", detail: "17 entities, 17 known to the editor" },
        { processors: [8], depth: 1, label: "Compact processor", detail: "Compakt circuit, 8 entities, at (0, 0)" },
        { processors: [8, 3], depth: 2, label: "Mini compact processor", detail: "Compakt circuit, 5 entities, at (0.5, 0.5)" },
      ]);
      const book = session.commands.readBlueprint(sample("book"));
      expect(book).toMatchObject({ kind: "book", item: "book", rows: [{ path: [0], kind: "blueprint", depth: 0, replaceable: true }, { path: [0], processors: [9], kind: "circuit", depth: 1, importable: true }] });
      expect(book.kind === "book" && book.book.book).toEqual({ string: sample("book") });
      const circuit = session.commands.readBlueprint(sample("book"), [0], [9]);
      expect(circuit.kind === "blueprint" && circuit.blueprint.book).toEqual({ string: sample("book"), origin: [0], processors: [9] });
    });

    it("names a processor by its label and its model, and lists one that cannot be read with the reason and not as a choice", () => {
      const inner = encodeBlueprintString(blueprintOf([constant(1, 0, 5)], "Counter"));
      const text = encodeBlueprintString(
        blueprintOf(
          [
            processor(1, { blueprint: inner, label: "Adder", model: "add-2" }),
            { ...processor(2, { blueprint: "0not a blueprint string" }), position: { x: 4, y: 0 } },
            { ...processor(3, { circuits: "x" }), position: { x: 8, y: 0 } },
            { ...processor(4, { blueprint: encodeBlueprintString(blueprintOf([])) }), position: { x: 12, y: 0 } },
          ],
          "Outer",
        ),
      );
      const { session } = fresh();
      const reading = session.commands.readBlueprint(text);
      expect(reading.kind === "book" && reading.rows.slice(1).map(({ label, detail, importable, writable }) => ({ label, detail, importable, writable }))).toEqual([
        { label: "Adder", detail: 'Compact processor, model "add-2", 1 entity, at (0, 0)', importable: true, writable: true },
        { label: "Compact processor", detail: expect.stringMatching(/^Compakt circuit, cannot be opened: Inside the processor: .+[^.]$/) as unknown, importable: false, writable: false },
        { label: "Compact processor", detail: "Compakt circuit, cannot be opened: The processor has the tag 'circuits' and no tag 'blueprint': the mod builds it empty", importable: false, writable: false },
        { label: "Compact processor", detail: "Compakt circuit, no entities, at (12, 0)", importable: false, writable: true },
      ]);
      expect(session.commands.readBlueprint(text, [], [1])).toMatchObject({ kind: "error", message: expect.stringContaining("Inside the processor") as unknown });
      expect(session.commands.readBlueprint(text, [], [3])).toEqual({ kind: "error", message: "This compakt circuit has no entities." });
      expect(session.commands.readBlueprint(text, [], [7])).toMatchObject({ kind: "error" });
      // The name of the project: the label of the circuit, then that of the processor.
      expect(session.commands.readBlueprint(text, [], [0])).toMatchObject({ kind: "blueprint", blueprint: { name: "Counter" } });
      const unnamed = encodeBlueprintString(blueprintOf([processor(1, { blueprint: encodeBlueprintString(blueprintOf([constant(1, 0, 5)])), label: "Adder" })]));
      expect(session.commands.readBlueprint(unnamed, [], [0])).toMatchObject({ kind: "blueprint", blueprint: { name: "Adder" } });
    });

    it("switches the mod on for a compakt circuit, also for one without an entity of the mod", () => {
      const text = encodeBlueprintString(blueprintOf([processor(1, { blueprint: encodeBlueprintString(blueprintOf([constant(1, 0, 5)])) })]));
      const { session } = fresh();
      const reading = session.commands.readBlueprint(text, [], [0]);
      expect(reading.kind === "blueprint" && reading.blueprint.source).not.toContain("compaktcircuit");
      expect(reading.kind === "blueprint" && reading.blueprint.modules).toContain(COMPAKT_MODULE);
      expect(reading.kind === "blueprint" && reading.blueprint.report?.modules).toEqual([expect.stringMatching(/^Switched on: Compakt circuits\. /)]);
    });

    it("does not report as lost what the processor keeps of its circuit when the circuit is written back", () => {
      const inner = encodeBlueprintString({ blueprint: { ...blueprintOf([constant(1, 0, 5)]).blueprint, description: "Adds", "snap-to-grid": { x: 2, y: 2 }, tiles: [{ name: "landfill", position: { x: 0, y: 0 } }] } });
      const { session } = fresh();
      const reading = session.commands.readBlueprint(encodeBlueprintString(blueprintOf([processor(1, { blueprint: inner })])), [], [0]);
      expect(reading.kind === "blueprint" && reading.blueprint.report?.remarks).toEqual(["Not kept from the blueprint itself: tiles."]);
    });

    it("keeps nothing of a blueprint without a processor", () => {
      const { session } = fresh();
      const reading = session.commands.readBlueprint(encodeBlueprintString(blueprintOf([constant(1, 0, 5)], "Plain")));
      expect(reading).toMatchObject({ kind: "blueprint", blueprint: { name: "Plain", report: null } });
      expect(reading.kind === "blueprint" && reading.blueprint).not.toHaveProperty("book");
    });
  });

  describe("a project that opened the circuit of a processor", () => {
    it("keeps the blueprint, names the processor in the status line and saves both in the project file", async () => {
      const { session, desktop } = await opened(sample("processor"), [], [8]);
      expect(session.state).toMatchObject({ displayMode: "blueprint", project: { name: "Imported compakt circuit", dirty: true }, book: { kind: "blueprint", origin: [], originProcessors: [8], originWay: ["Compact processor"], problem: null } });
      expect(session.state.catalog.modules.find((module) => module.name === COMPAKT_MODULE)?.enabled).toBe(true);
      expect(bookLine(session.state.book!)).toEqual({
        label: "Blueprint: Blueprint without a label",
        origin: "Processor 'Compact processor'",
        title: 'The project keeps the blueprint "Blueprint without a label". The circuit came from the circuit inside its processor "Compact processor", or was last exported to it. Press to choose a circuit of the blueprint.',
      });
      expect(await session.commands.save()).toBe(true);
      const saved = desktop.disk.get("/projects/saved")!;
      expect(saved.book).toEqual({ string: sample("processor"), kind: "blueprint", processors: [8] });
      expect(session.state.project.dirty).toBe(false);
      // Opened again, it is the same project.
      await session.commands.loadProject("/projects/saved");
      expect(session.state).toMatchObject({ project: { dirty: false }, book: { kind: "blueprint", originProcessors: [8] } });
      expect(keptString(session)).toBe(sample("processor"));
    });

    it("writes the edited circuit back into its processor and leaves everything around it as it was", async () => {
      const { session } = await opened(sample("processor"), [], [8]);
      const before = innerOf(sample("processor"), { item: [], processors: [8] });
      expect(counts(before)).not.toContain(77);
      edit(session);
      const preview = session.commands.previewProcessorExport();
      expect(preview).toEqual({ ok: true, findings: [], warnings: [], lamps: "1 lamp of the circuit gets the tags of the mod that say where on the processor it is drawn, as the mod's editor writes them on a save." });
      expect(keptString(session)).toBe(sample("processor"));

      expect(session.commands.exportToProcessor()).toEqual({ ok: true, path: { item: [], processors: [8] }, warnings: [] });
      const string = keptString(session);
      expect(string).not.toBe(sample("processor"));
      const after = innerOf(string, { item: [], processors: [8] });
      expect(counts(after)).toContain(77);
      expect(after.entities.map((entity) => entity.name).sort()).toEqual(before.entities.map((entity) => entity.name).sort());
      expect(after.wires).toHaveLength(before.wires!.length);
      // The tags of the mod's own entities are as they came, and the lamp has the tags the mod's editor computes.
      const tagsOf = (blueprint: Blueprint, name: string): unknown[] => blueprint.entities.filter((entity) => entity.name === name).map((entity) => entity.tags);
      for (const name of ["compaktcircuit-internal_iopoint", "compaktcircuit-display", "compaktcircuit-input"]) expect(tagsOf(after, name)).toEqual(tagsOf(before, name));
      const lamp = after.entities.find((entity) => entity.name === "small-lamp")!;
      expect(lamp.tags).toEqual(compaktLampTags([lamp.position], "compaktcircuit-processor")[0]);
      // Around the processor: the same entities, and of the processor everything but the string.
      const outer = (text: string): { entities: { name: string; tags?: Record<string, unknown> }[] } => (decodeBlueprintString(text) as unknown as { data: { blueprint: { entities: { name: string; tags?: Record<string, unknown> }[] } } }).data.blueprint;
      const [was, is] = [outer(sample("processor")), outer(string)];
      expect(is.entities.map((entity, index) => (index === 8 ? { ...entity, tags: { ...entity.tags, blueprint: "" } } : entity))).toEqual(was.entities.map((entity, index) => (index === 8 ? { ...entity, tags: { ...entity.tags, blueprint: "" } } : entity)));
      // The kept blueprint is the new root: the project counts as changed, the origin stays, and the string is what a save writes.
      expect(session.state).toMatchObject({ project: { dirty: true }, book: { originProcessors: [8] } });
      expect(await session.commands.save()).toBe(true);
      expect(session.state.project.dirty).toBe(false);
    });

    it("is no part of the history: an undo takes the edit back and leaves the written circuit in the kept blueprint", async () => {
      const { session } = await opened(sample("processor"), [], [8]);
      edit(session);
      session.commands.exportToProcessor();
      const string = keptString(session);
      session.commands.undo();
      expect(session.state.source).not.toContain("= 77");
      expect(keptString(session)).toBe(string);
      expect(session.state.book).toMatchObject({ originProcessors: [8] });
    });

    it("chooses another circuit or the blueprint itself as one undo step, and the origin follows undo and redo", async () => {
      const { session } = await opened(sample("nested"), [], [8]);
      const first = session.state.source;
      expect(session.state.canUndo).toBe(false);
      expect(session.commands.chooseFromBook([], [8, 3])).toMatchObject({ ok: true, name: "inner" });
      expect(session.state).toMatchObject({ canUndo: true, displayMode: "blueprint", book: { originProcessors: [8, 3], originWay: ["Compact processor", "Mini compact processor"] } });
      expect(session.state.source).not.toBe(first);
      expect(bookLine(session.state.book!).origin).toBe("... > Processor 'Mini compact processor'");
      expect(bookLine(session.state.book!).title).toContain('the circuit inside its processors "Compact processor" > "Mini compact processor"');
      session.commands.undo();
      expect(session.state).toMatchObject({ source: first, canUndo: false, book: { originProcessors: [8] } });
      session.commands.redo();
      expect(session.state.book).toMatchObject({ originProcessors: [8, 3] });
      // The blueprint itself: the processors are entities of the circuit, and the circuit is none of the compakt circuits.
      expect(session.commands.chooseFromBook([])).toMatchObject({ ok: true });
      expect(session.state.source).toContain("compaktcircuit-processor ");
      expect(session.state.book).toMatchObject({ origin: [], originProcessors: [], originWay: [] });
      expect(bookLine(session.state.book!)).toMatchObject({ origin: null, title: expect.stringContaining("The circuit is none of its compakt circuits.") as unknown });
      expect(session.commands.exportToProcessor()).toEqual({ ok: false, reason: "book", message: NO_CIRCUIT });
      session.commands.undo();
      expect(session.state.book).toMatchObject({ originProcessors: [8, 3] });
    });

    it("refuses a processor that is not there or cannot be chosen, with nothing changed", async () => {
      const { session } = await opened(sample("processor"), [], [8]);
      const source = session.state.source;
      for (const processors of [[0], [99], [8, 0], [1.5]]) expect(session.commands.chooseFromBook([], processors), JSON.stringify(processors)).toMatchObject({ ok: false });
      expect(session.commands.exportToProcessor({ item: [], processors: [0] })).toEqual({ ok: false, reason: "book", message: NO_CIRCUIT });
      expect(session.commands.previewProcessorExport({ item: [3], processors: [8] })).toEqual({ ok: false, reason: "book", message: NO_CIRCUIT });
      expect(session.state).toMatchObject({ source, canUndo: false, book: { originProcessors: [8] } });
      expect(keptString(session)).toBe(sample("processor"));
    });

    it("does not export a source with errors", async () => {
      const { session } = await opened(sample("processor"), [], [8]);
      replaceText(session, "wire red", "wire purple");
      expect(session.commands.exportToProcessor()).toMatchObject({ ok: false, reason: "circuit", problems: [{ code: "invalid-source" }] });
      expect(session.commands.previewProcessorExport()).toMatchObject({ ok: false, reason: "circuit" });
      expect(keptString(session)).toBe(sample("processor"));
    });
  });

  describe("a processor inside a processor", () => {
    it("is written back with every level above it encoded again", async () => {
      const { session } = await opened(sample("nested"), [], [8, 3]);
      const path = { item: [], processors: [8, 3] };
      expect(session.state.book).toMatchObject({ originProcessors: [8, 3] });
      const outerBefore = innerOf(sample("nested"), { item: [], processors: [8] });
      edit(session);
      expect(session.commands.exportToProcessor()).toMatchObject({ ok: true, path });
      const string = keptString(session);
      expect(counts(innerOf(string, path))).toContain(77);
      // The circuit around it has the same entities, with the one processor changed, and its connection points still name it.
      const outerAfter = innerOf(string, { item: [], processors: [8] });
      expect(outerAfter.entities.map((entity) => entity.name)).toEqual(outerBefore.entities.map((entity) => entity.name));
      expect(outerAfter.entities.filter((entity) => entity.name === "compaktcircuit-iopoint").map((entity) => entity.tags)).toEqual(outerBefore.entities.filter((entity) => entity.name === "compaktcircuit-iopoint").map((entity) => entity.tags));
      expect(session.state.book).toMatchObject({ originProcessors: [8, 3], rows: [{ kind: "blueprint" }, { processors: [8] }, { processors: [8, 3] }] });
    });

    it("stays in the circuit around it as a processor with its string, which goes along when that circuit is written", async () => {
      const { session } = await opened(sample("nested"), [], [8]);
      const innermost = innerOf(sample("nested"), { item: [], processors: [8, 3] });
      edit(session);
      expect(session.commands.exportToProcessor()).toMatchObject({ ok: true });
      const string = keptString(session);
      expect(counts(innerOf(string, { item: [], processors: [8] }))).toContain(77);
      // The export numbers the entities anew; the processor may stand elsewhere in the list, with its circuit as it was.
      const nestedRow = session.state.book!.rows.find((row) => row.processors?.length === 2)!;
      expect(innerOf(string, { item: [], processors: nestedRow.processors! })).toEqual(innermost);
    });
  });

  describe("a book", () => {
    it("opens the circuit of a processor of one of its blueprints, names both in the status line and writes it back", async () => {
      const { session, desktop } = await opened(sample("book"), [0], [9]);
      expect(session.state.book).toMatchObject({ kind: "book", label: "compakt circuit", origin: [0], originProcessors: [9], originWay: ["Compact processor"] });
      expect(bookLine(session.state.book!)).toMatchObject({ label: "Book: compakt circuit", origin: "Blueprint: Blueprint without a label > Processor 'Compact processor'" });
      edit(session);
      expect(session.commands.exportToProcessor()).toEqual({ ok: true, path: { item: [0], processors: [9] }, warnings: [] });
      expect(counts(innerOf(keptString(session), { item: [0], processors: [9] }))).toContain(77);
      expect(await session.commands.save()).toBe(true);
      expect(desktop.disk.get("/projects/saved")!.book).toEqual({ string: keptString(session), origin: [0], processors: [9] });
      expect(await session.commands.saveBookFile()).toBe(true);
      expect(desktop.blueprintExports.at(-1)).toMatchObject({ text: keptString(session) });
      expect(session.state.error).toBe("Blueprint book exported to /blueprints/exported.txt.");
    });

    it("does not take the blueprint around the processor for where the circuit came from", async () => {
      const { session } = await opened(sample("book"), [0], [9]);
      // The export into the book starts as a new blueprint, not over the blueprint that holds the processor.
      expect(initialTarget(session.state.book!)).toEqual({ type: "add", path: [] });
      expect(session.commands.exportToBook({ type: "add", path: [] })).toMatchObject({ ok: true, path: [1] });
      expect(session.state.book).toMatchObject({ origin: [1], originProcessors: [], originWay: [] });
      expect(session.commands.exportToProcessor()).toEqual({ ok: false, reason: "book", message: NO_CIRCUIT });
      // The processor of the first blueprint is still there to write into.
      expect(session.commands.exportToProcessor({ item: [0], processors: [9] })).toMatchObject({ ok: true });
      expect(session.state.book).toMatchObject({ origin: [0], originProcessors: [9] });
    });

    it("chooses a compakt circuit of the book of an open project and switches the mod on", () => {
      const desktop = fakeDesktop();
      const loaded: LoadedProject = { ...project('circuit "Empty" {\n}\n', {}, "/projects/p"), data: { ...project('circuit "Empty" {\n}\n').data, book: { string: sample("book") } } };
      const { session } = createSession(undefined, { api: desktop.api, catalog, project: loaded });
      expect(session.state.catalog.modules.find((module) => module.name === COMPAKT_MODULE)?.enabled).toBe(false);
      const choice = session.commands.chooseFromBook([0], [9]);
      expect(choice).toMatchObject({ ok: true, report: { modules: ["Switched on: Compakt circuits. The blueprint has its signals or entities; the project had them off."] } });
      expect(session.state.catalog.modules.find((module) => module.name === COMPAKT_MODULE)?.enabled).toBe(true);
      expect(session.state).toMatchObject({ canUndo: true, book: { origin: [0], originProcessors: [9] }, project: { dirty: true } });
    });
  });

  describe("a kept blueprint", () => {
    it("exports as a file and as a string like a book, and is removed like one", async () => {
      const { session, desktop } = await opened(sample("wired"), []);
      expect(session.state.book).toMatchObject({ kind: "blueprint", origin: [], originProcessors: [] });
      expect(session.commands.exportBook()).toEqual({ ok: true, string: sample("wired") });
      expect(await session.commands.saveBookFile()).toBe(true);
      expect(desktop.blueprintExports).toEqual([{ name: "Imported blueprint", text: sample("wired") }]);
      expect(session.state.error).toBe("Kept blueprint exported to /blueprints/exported.txt.");
      // Into a book the circuit does not go: the kept item is none.
      expect(session.commands.exportToBook({ type: "add", path: [] })).toMatchObject({ ok: false, reason: "book" });
      session.commands.removeBook();
      expect(session.state.book).toBeNull();
      expect(session.commands.exportToProcessor({ item: [], processors: [9] })).toEqual({ ok: false, reason: "book", message: "The project holds no blueprint book." });
    });

    it("gives way to a book that is attached, and the project is then one with a book", async () => {
      const { session, desktop } = await opened(sample("processor"), [], [8]);
      expect(session.commands.attachBook(sample("processor"))).toMatchObject({ ok: false });
      expect(session.commands.attachBook(sample("book"))).toEqual({ ok: true });
      expect(session.state.book).toMatchObject({ kind: "book", origin: null, originProcessors: [] });
      await session.commands.save();
      expect(desktop.disk.get("/projects/saved")!.book).toEqual({ string: sample("book") });
    });
  });

  describe("what the project file says", () => {
    const withBook = (book: ProjectBook): LoadedProject => ({ ...project('circuit "Empty" {\n}\n', {}, "/projects/p"), data: { ...project('circuit "Empty" {\n}\n').data, book } });
    const sessionOn = (book: ProjectBook): ProjectSession => createSession(undefined, { api: fakeDesktop().api, catalog, project: withBook(book) }).session;

    it("is taken as it is: an origin that names no processor is none, and stays in the file", () => {
      const session = sessionOn({ string: sample("book"), origin: [0], processors: [3] });
      // Not the blueprint around it either: an export would overwrite that.
      expect(session.state.book).toMatchObject({ origin: null, originLabel: null, originProcessors: [] });
      expect(session.state.project.dirty).toBe(false);
      expect(session.commands.exportToProcessor()).toEqual({ ok: false, reason: "book", message: NO_CIRCUIT });
      const single = sessionOn({ string: sample("processor"), kind: "blueprint", processors: [2, 2] });
      expect(single.state.book).toMatchObject({ kind: "blueprint", origin: [], originProcessors: [] });
      expect(single.state.project.dirty).toBe(false);
    });

    it("decides what is kept: a book in the place of a kept blueprint, or a blueprint in the place of a book, cannot be read", () => {
      const asBlueprint = sessionOn({ string: sample("book"), kind: "blueprint" });
      const problem = "The kept blueprint of this project cannot be read. This is a blueprint book, not a blueprint. It stays in the project file as it is until it is removed.";
      expect(asBlueprint.state.book).toEqual({ kind: "blueprint", label: "Kept blueprint", rows: [], unlisted: 0, origin: null, originLabel: null, originProcessors: [], originWay: [], problem });
      expect(asBlueprint.state.project.dirty).toBe(false);
      expect(asBlueprint.commands.chooseFromBook([0])).toEqual({ ok: false, message: problem });
      expect(asBlueprint.commands.exportToProcessor({ item: [0], processors: [9] })).toEqual({ ok: false, reason: "book", message: problem });
      expect(bookLine(asBlueprint.state.book!)).toEqual({ label: "Kept blueprint cannot be read", origin: null, title: problem });
      const asBook = sessionOn({ string: sample("processor") });
      expect(asBook.state.book).toMatchObject({ kind: "book", problem: expect.stringContaining("This is a blueprint, not a blueprint book.") as unknown });
    });

    it("has the kind and the processors of the origin, and nothing new for a project without them", () => {
      const { file, source, settings } = openProjectFile(withBook({ string: sample("book"), origin: [0] }));
      expect(toProjectData(file, source, settings, undefined, { string: "0abc", origin: [0] }).book).toEqual({ string: "0abc", origin: [0] });
      expect(toProjectData(file, source, settings, undefined, { string: "0abc", origin: [0], processors: [] }).book).toEqual({ string: "0abc", origin: [0] });
      expect(toProjectData(file, source, settings, undefined, { string: "0abc", origin: [0], processors: [9] }).book).toEqual({ string: "0abc", origin: [0], processors: [9] });
      expect(toProjectData(file, source, settings, undefined, { string: "0abc", kind: "blueprint", processors: [8, 3] }).book).toEqual({ string: "0abc", kind: "blueprint", processors: [8, 3] });
      expect(sameBook({ string: "0abc", origin: [0] }, { string: "0abc", origin: [0], processors: [9] })).toBe(false);
      expect(sameBook({ string: "0abc", origin: [0], processors: [9] }, { string: "0abc", origin: [0], processors: [9] })).toBe(true);
      expect(sameBook({ string: "0abc", kind: "blueprint", processors: [9] }, { string: "0abc", kind: "blueprint", processors: [9, 1] })).toBe(false);
      expect(isDirty(file, source, settings, { string: sample("book"), origin: [0], processors: [9] })).toBe(true);
    });
  });

  describe("what the mod makes of a circuit", () => {
    const lampAt = (number: number, x: number, extra: object = {}) => ({ entity_number: number, name: "small-lamp", position: { x: x + 0.5, y: 0.5 }, ...extra });
    const circuit = (entities: readonly object[], wires: readonly number[][] = []): Blueprint => ({ item: "blueprint", version: VERSION, entities, wires } as unknown as Blueprint);

    it("gives every lamp the tags of the mod's editor, anew, and keeps its other tags", () => {
      const blueprint = circuit([constant(1, 0, 1), lampAt(2, 2, { control_behavior: { circuit_enabled: true } }), lampAt(3, 5, { tags: { mine: 1, ext_name: "stale", ext_position: { x: 9, y: 9 } } })]);
      const tagged = withLampTags(blueprint, "compaktcircuit-processor_1x1");
      const expected = compaktLampTags([{ x: 2.5, y: 0.5 }, { x: 5.5, y: 0.5 }], "compaktcircuit-processor_1x1");
      expect(tagged.entities[0]).toBe(blueprint.entities[0]);
      expect(tagged.entities[1]!.tags).toEqual(expected[0]);
      expect(tagged.entities[2]!.tags).toEqual({ mine: 1, ...expected[1] });
      expect(blueprint.entities[1]).not.toHaveProperty("tags");
      // The size of the processor is part of it.
      expect(withLampTags(blueprint, "compaktcircuit-processor").entities[1]!.tags).not.toEqual(expected[0]);
      const none = circuit([constant(1, 0, 1)]);
      expect(withLampTags(none, "compaktcircuit-processor")).toBe(none);
      expect(withLampTags(blueprint, "assembling-machine-1")).toBe(blueprint);
    });

    it("so that no lamp of an export stops the game, with or without settings", () => {
      const blueprint = circuit([lampAt(1, 0, { control_behavior: { circuit_enabled: true } }), lampAt(2, 2)]);
      expect(processorFindings(blueprint, "compaktcircuit-processor", ["a", "b"])).toEqual([]);
    });

    it("says each finding in a sentence, the loss of the circuit first and as what it is", () => {
      const iopoint = (number: number, x: number, tags?: object) => ({ entity_number: number, name: "compaktcircuit-internal_iopoint", position: { x: x + 0.5, y: 0.5 }, ...(tags && { tags }) });
      const blueprint = circuit(
        [constant(1, 0, 1), constant(2, 20, 1), constant(3, -30, 1), iopoint(4, 2), iopoint(5, 4, { index: 2 }), iopoint(6, 6, { index: 2 }), iopoint(7, 8, { index: 40 }), { entity_number: 8, name: "compaktcircuit-iopoint", position: { x: 0, y: 3 }, tags: { proc_index: 1, iopoint_index: 1 } }],
        [[1, 1, 6, 1]],
      );
      const names = ["near", "far", "west", "open", "left", "right", "beyond", "point"];
      expect(processorFindings(blueprint, "compaktcircuit-processor", names)).toEqual([
        { code: "outside-area", text: "'far', 'west' stand outside the 32 by 32 tiles of the mod's editor. The circuit runs, but the next time it is opened in the mod's editor in the game it is saved empty and lost." },
        { code: "iopoint-without-tags", text: "'open' has no index: it is connected to no connection point of the processor." },
        { code: "iopoint-index-out-of-range", text: "'beyond' has an index the processor has no connection point for: it is connected to nothing." },
        { code: "nested-iopoint", text: "'point' names no connection point of a processor in the circuit: the nested processor is not connected there." },
        { code: "iopoint-index-twice", text: "'left', 'right' have the same index: their networks are joined on that connection point of the processor." },
      ]);
      const far = circuit([constant(1, 0, 1), iopoint(2, 14, { index: 1 })], [[1, 1, 2, 1]]);
      expect(processorFindings(far, "compaktcircuit-processor", ["source", "out"])).toEqual([{ code: "wire-too-long", text: "The wire between 'source' and 'out' is longer than it reaches in the game: it carries nothing in the processor." }]);
      // An entity without a name of the circuit is named by its place.
      expect(findingTexts([{ code: "outside-area", message: "", entities: [4] }], [])).toEqual([{ code: "outside-area", text: expect.stringMatching(/^'entity 5' stands outside /) as unknown }]);
      expect(findingTexts([{ code: "lamp-without-tags", message: "", entities: [0] }], ["light"])[0]!.text).toBe("'light' has circuit settings and not the tags of the mod for a lamp: the mod stops the game with an error when the processor is built.");
    });

    it("is shown before the write and does not stop it", async () => {
      const { session } = await opened(sample("processor"), [], [8]);
      replaceText(session, "tile (0.5, -2.5)", "tile (40.5, -2.5)");
      expect(session.state.editable).toBe(true);
      const preview = session.commands.previewProcessorExport();
      expect(preview.ok && preview.findings.map((finding) => finding.code)).toContain("outside-area");
      expect(preview.ok && preview.findings[0]).toMatchObject({ code: "outside-area", text: expect.stringMatching(/^'constant2' stands outside the 32 by 32 tiles/) as unknown });
      expect(session.commands.exportToProcessor()).toMatchObject({ ok: true });
      expect(innerOf(keptString(session), { item: [], processors: [8] }).entities.some((entity) => entity.position.x > 30)).toBe(true);
    });
  });
});

describe("without the game data of the mod", () => {
  it("has no compakt circuits: a blueprint with a processor imports as any other, and its report says once what it holds", () => {
    expect(compaktAvailable()).toBe(false);
    const { session } = fresh();
    const text = encodeBlueprintString(blueprintOf([constant(1, 0, 5), { ...processor(2, { blueprint: encodeBlueprintString(blueprintOf([constant(1, 0, 5)])) }), position: { x: 4, y: 0 } }], "Mixed"));
    const reading = session.commands.readBlueprint(text);
    expect(reading).toMatchObject({ kind: "blueprint", blueprint: { name: "Mixed", entities: 1, total: 2, report: { dropped: ["1 x compaktcircuit-processor"], remarks: [COMPAKT_NEEDS_MOD] } } });
    expect(reading.kind === "blueprint" && reading.blueprint).not.toHaveProperty("book");
    expect(session.commands.readBlueprint(text, [], [1])).toEqual({ kind: "error", message: COMPAKT_NEEDS_MOD });
    // Nothing the editor knows: the same sentence after the one that says so.
    expect(session.commands.readBlueprint(sample("processor"))).toEqual({ kind: "error", message: `The editor knows none of the 17 entities of this blueprint (compaktcircuit-iopoint, compaktcircuit-processor), so there is nothing to import. ${COMPAKT_NEEDS_MOD}` });
    // A blueprint without a processor says nothing of it.
    expect(session.commands.readBlueprint(encodeBlueprintString(blueprintOf([constant(1, 0, 5)], "Plain")))).toMatchObject({ kind: "blueprint", blueprint: { report: null } });
  });

  it("lists the blueprints of a book without circuits under them, and says it in the report of the one with a processor", () => {
    const { session } = fresh();
    const book = encodeBlueprintString({ blueprint_book: { item: "blueprint-book", label: "Mods", blueprints: [{ index: 0, ...blueprintOf([constant(1, 0, 5), processor(2, { blueprint: "0x" })], "With") }, { index: 1, ...blueprintOf([constant(1, 0, 5)], "Without") }], version: VERSION } });
    const reading = session.commands.readBlueprint(book);
    expect(reading.kind === "book" && reading.rows.map((row) => row.kind)).toEqual(["blueprint", "blueprint"]);
    expect(session.commands.readBlueprint(book, [0])).toMatchObject({ kind: "blueprint", blueprint: { report: { remarks: [COMPAKT_NEEDS_MOD] } } });
    expect(session.commands.readBlueprint(book, [1])).toMatchObject({ kind: "blueprint", blueprint: { report: null } });
  });

  it("keeps a project that was made with it as it is: the kept blueprint and the origin stay in the file, and nothing is written into a processor", async () => {
    const desktop = fakeDesktop();
    const book: ProjectBook = { string: sample("processor"), kind: "blueprint", processors: [8] };
    desktop.disk.set("/projects/p", { ...project('circuit "Inner" {\n}\n').data, book });
    const { session } = createSession(undefined, { api: desktop.api, catalog });
    await session.commands.loadProject("/projects/p");
    expect(session.state).toMatchObject({ project: { dirty: false }, book: { kind: "blueprint", origin: [], originProcessors: [], rows: [{ kind: "blueprint", importable: false }], problem: null } });
    expect(session.commands.exportToProcessor()).toEqual({ ok: false, reason: "book", message: NO_CIRCUIT });
    expect(session.commands.chooseFromBook([], [8])).toEqual({ ok: false, message: COMPAKT_NEEDS_MOD });
    expect(await session.commands.save()).toBe(true);
    expect(desktop.disk.get("/projects/p")!.book).toEqual(book);
    expect(bookView(storedBook(sample("book")), [0], [9])).toMatchObject({ origin: null, originProcessors: [] });
  });
});
