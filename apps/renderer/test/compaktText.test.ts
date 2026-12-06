// What the dialogs, the status line and the inspector say about compakt circuits: the rows of a kept blueprint or book, which
// processor an export goes into and went into, and what the tags of an entity of the mod say.
import { encodeBlueprintString } from "@face/blueprints";
import type { Entity } from "@face/model";
import { describe, expect, it } from "vitest";
import {
  circuitOf, initialChoice, initialProcessor, initialTarget, isOrigin, KEPT_IS_NO_BOOK, keptWords, noProcessorText, originKey, processorExportedText, processorTargetText, removeBookText, replacedBookNote, rowKey, targetOf,
} from "../src/blueprint/bookText.ts";
import { importChoice, processorChoice } from "../src/blueprint/BookTree.tsx";
import { compaktTagRows } from "../src/entities/compaktTags.ts";
import type { BookRow } from "../src/session/blueprints.ts";
import type { BookView } from "../src/session/book.ts";
import { bookLine } from "../src/workbench/statusText.ts";

const NOTHING = { replaceable: false, addable: false, lost: { entities: 0, tiles: 0 } } as const;
const blueprintRow = (path: readonly number[], label: string): BookRow => ({ path, depth: Math.max(0, path.length - 1), kind: "blueprint", label, detail: "", importable: true, ...NOTHING, replaceable: path.length > 0 });
const circuitRow = (path: readonly number[], processors: readonly number[], label: string, writable = true): BookRow => ({ path, processors, writable, depth: processors.length, kind: "circuit", label, detail: "", importable: writable, ...NOTHING });

const view = (fields: Partial<BookView>): BookView => ({ kind: "book", label: "Probe", rows: [], unlisted: 0, origin: null, originLabel: null, originProcessors: [], originWay: [], problem: null, ...fields });

/** A book with a blueprint that has a processor with one inside, and a second blueprint with a processor that cannot be read. */
const ROWS = [blueprintRow([0], "Station"), circuitRow([0], [9], "Adder"), circuitRow([0], [9, 3], "Carry"), blueprintRow([1], "Depot"), circuitRow([1], [2], "Compact processor", false)];
const BOOK = view({ rows: ROWS });
/** A kept blueprint with the same processors. */
const KEPT = view({ kind: "blueprint", label: "Station", rows: [blueprintRow([], "Station"), circuitRow([], [9], "Adder"), circuitRow([], [9, 3], "Carry")], origin: [], originLabel: "Station" });

describe("the rows of compakt circuits", () => {
  it("have keys of their own, next to that of their blueprint", () => {
    expect(ROWS.map(rowKey)).toEqual(["0", "0/9", "0/9.3", "1", "1/2"]);
    expect(KEPT.rows.map(rowKey)).toEqual(["", "/9", "/9.3"]);
    expect(circuitOf(ROWS[2]!)).toEqual({ item: [0], processors: [9, 3] });
    expect(circuitOf(ROWS[0]!)).toBeUndefined();
  });

  it("are the origin themselves: the blueprint around a processor is not where its circuit came from", () => {
    const inside = view({ rows: ROWS, origin: [0], originLabel: "Station", originProcessors: [9], originWay: ["Adder"] });
    expect(originKey(inside)).toBe("0/9");
    expect(ROWS.map((row) => isOrigin(inside, row))).toEqual([false, true, false, false, false]);
    expect(originKey(view({ rows: ROWS, origin: [0] }))).toBe("0");
    expect(originKey(BOOK)).toBeUndefined();
    expect(originKey({ origin: [1] })).toBe("1");
    // The choice starts on it, the export into the book does not go over the blueprint around it, the export into a processor goes back.
    expect(initialChoice(inside)).toBe(ROWS[1]);
    expect(initialTarget(inside)).toEqual({ type: "add", path: [] });
    expect(initialProcessor(inside)).toBe(ROWS[1]);
    expect(initialProcessor(BOOK)).toBe(ROWS[1]);
    expect(initialProcessor(view({ rows: [ROWS[3]!, ROWS[4]!] }))).toBeUndefined();
    // In the kept blueprint the circuit is the blueprint itself until a processor is the origin.
    expect(originKey(KEPT)).toBe("");
    expect(initialChoice(KEPT)).toBe(KEPT.rows[0]);
    expect(initialProcessor(KEPT)).toBe(KEPT.rows[1]);
  });

  it("are a choice to open when they can be read, a choice to write into likewise, and nothing an export into the book takes", () => {
    expect(ROWS.map(importChoice)).toEqual(["offered", "offered", "offered", "offered", "unavailable"]);
    expect(ROWS.map(processorChoice)).toEqual(["none", "offered", "offered", "none", "unavailable"]);
    expect(targetOf(ROWS, "0/9")).toBeUndefined();
    expect(targetOf(ROWS, "0")).toEqual({ type: "replace", path: [0] });
  });
});

describe("the export into a compakt circuit", () => {
  it("names the processor, the way to a nested one and the blueprint it stands in", () => {
    expect(processorTargetText(BOOK, ROWS[1]!, true)).toBe('The circuit goes back into the processor "Adder" of the blueprint "Station" of the book "Probe", where it came from.');
    expect(processorTargetText(BOOK, ROWS[2]!, false)).toBe(
      'The circuit takes the place of the circuit inside the processor "Carry", inside the processor "Adder" of the blueprint "Station" of the book "Probe". The circuit of the project did not come from that processor; Undo does not bring the replaced circuit back.',
    );
    expect(processorTargetText(KEPT, KEPT.rows[1]!, true)).toBe('The circuit goes back into the processor "Adder" of the kept blueprint "Station", where it came from.');
  });

  it("confirms the write the same way", () => {
    expect(processorExportedText({ ...BOOK, origin: [0], originWay: ["Adder"] })).toBe('The circuit was written into the processor "Adder" of the blueprint "Station" of the book "Probe".');
    expect(processorExportedText({ ...BOOK, origin: [0], originWay: ["Adder", "Carry"] })).toBe('The circuit was written into the processor "Carry", inside the processor "Adder" of the blueprint "Station" of the book "Probe".');
    expect(processorExportedText({ ...KEPT, originWay: ["Adder", "Carry"] })).toBe('The circuit was written into the processor "Carry", inside the processor "Adder" of the kept blueprint "Station".');
  });

  it("says why there is no processor to write into", () => {
    expect(noProcessorText(null, true)).toBe("The project keeps no blueprint with a compakt circuit. File > Import Blueprint opens a blueprint or a book of the game as a new project and keeps it for its compakt circuits.");
    expect(noProcessorText(null, false)).toMatch(/keeps it for its compakt circuits\. Compakt circuits are read with the game data of a game that has the mod Compakt circuits/);
    expect(noProcessorText(BOOK, true)).toBe('The blueprint book "Probe" has no compakt circuit that can be written: none of its blueprints has a processor with a circuit that can be read.');
    expect(noProcessorText(KEPT, false)).toMatch(/^The kept blueprint "Station" is kept as it is, and its compakt circuits cannot be opened or written\. Compakt circuits are read with/);
    expect(KEPT_IS_NO_BOOK).toMatch(/^The project keeps a single blueprint, not a blueprint book\./);
  });
});

describe("a kept blueprint in the texts of the book", () => {
  it("is called what it is where it is replaced or removed", () => {
    expect(keptWords(BOOK)).toBe("blueprint book");
    expect(keptWords(KEPT)).toBe("kept blueprint");
    expect(replacedBookNote(KEPT)).toBe('This replaces the kept blueprint "Station" of the project. Circuits that were written into its processors and not exported are lost with it; Undo does not bring it back.');
    expect(replacedBookNote({ ...KEPT, problem: "x" })).toBe("This replaces the kept blueprint of the project, which cannot be read.");
    expect(removeBookText(KEPT)).toBe('Remove the kept blueprint "Station" from the project?');
    expect(removeBookText({ ...KEPT, problem: "x" })).toBe("Remove the kept blueprint that cannot be read from the project?");
    // A book reads as before.
    expect(replacedBookNote(BOOK)).toBe('This replaces the blueprint book "Probe" of the project. Blueprints that were written into it and not exported are lost with it; Undo does not bring it back.');
    expect(removeBookText({ label: "Probe", problem: null })).toBe('Remove the blueprint book "Probe" from the project?');
  });
});

describe("the status line", () => {
  it("names the processor after the blueprint of a book, and after the kept blueprint", () => {
    expect(bookLine({ label: "Probe", originLabel: "third", problem: null })).toEqual({
      label: "Book: Probe",
      origin: "Blueprint: third",
      title: 'The project holds the blueprint book "Probe". The circuit came from its blueprint "third", or was last exported to it. Press to choose a blueprint of the book.',
    });
    expect(bookLine(view({ originLabel: "third", origin: [2], originProcessors: [9], originWay: ["Adder"] }))).toEqual({
      label: "Book: Probe",
      origin: "Blueprint: third > Processor 'Adder'",
      title: 'The project holds the blueprint book "Probe". The circuit came from its blueprint "third", from the circuit inside its processor "Adder", or was last exported to it. Press to choose a blueprint of the book.',
    });
    expect(bookLine(view({ originLabel: "third", origin: [2], originProcessors: [9, 3], originWay: ["Adder", "Carry"] })).origin).toBe("Blueprint: third > ... > Processor 'Carry'");
    expect(bookLine(view({ ...KEPT, originProcessors: [9], originWay: ["Adder"] }))).toMatchObject({ label: "Blueprint: Station", origin: "Processor 'Adder'" });
    expect(bookLine(KEPT)).toEqual({ label: "Blueprint: Station", origin: null, title: 'The project keeps the blueprint "Station". The circuit is none of its compakt circuits. Press to choose a circuit of the blueprint.' });
    expect(bookLine({ ...KEPT, problem: "It cannot be read." })).toEqual({ label: "Kept blueprint cannot be read", origin: null, title: "It cannot be read." });
  });
});

describe("the tags of an entity of the mod in the inspector", () => {
  const entity = (prototype: string, kept?: object): Entity => ({ id: "e1", kind: "pole", name: "e", position: { x: 0, y: 0 }, prototype, ...(kept && { blueprintData: JSON.stringify(kept) }) }) as unknown as Entity;

  it("says of a connection point its index, its label, its direction and what is displayed of its networks", () => {
    expect(compaktTagRows(entity("compaktcircuit-internal_iopoint", { tags: { green_display: 0, index: 1, input: true, label: "in", output: false, red_display: 2 } }))).toEqual([
      { label: "Green display", value: "all signals" },
      { label: "Index", value: "1" },
      { label: "Direction", value: "input" },
      { label: "Label", value: "in" },
      { label: "Red display", value: "none" },
    ]);
    const direction = (input: boolean, output: boolean): string | undefined => compaktTagRows(entity("compaktcircuit-internal_iopoint", { tags: { input, output } })).find((row) => row.label === "Direction")?.value;
    expect([direction(true, true), direction(false, true), direction(false, false)]).toEqual(["input and output", "output", "neither input nor output"]);
    expect(compaktTagRows(entity("compaktcircuit-iopoint", { tags: { iopoint_index: 4, proc_index: 2 } }))).toEqual([{ label: "Connection point", value: "4" }, { label: "Of the processor at place", value: "2" }]);
  });

  it("says of a processor its model, its label and what is inside, and never prints the strings", () => {
    const inner = encodeBlueprintString({ blueprint: { item: "blueprint", entities: [{ entity_number: 1, name: "small-lamp", position: { x: 0, y: 0 } }, { entity_number: 2, name: "small-lamp", position: { x: 1, y: 0 } }] } });
    const rows = compaktTagRows(entity("compaktcircuit-processor", { entity_number: 4, variation: 1, tags: { blueprint: inner, circuits: "0eNpacked", model: "add-2", label: "Adder", input_values: "{}", tick: 123 } }));
    expect(rows).toEqual([
      { label: "Circuit", value: "inner circuit, 2 entities" },
      { label: "Packed circuit", value: "kept, not shown" },
      { label: "Model", value: "add-2" },
      { label: "Label", value: "Adder" },
      { label: "input_values", value: "{}" },
      { label: "tick", value: "123" },
    ]);
    expect(JSON.stringify(rows)).not.toContain(inner);
    expect(JSON.stringify(rows)).not.toContain("0eNpacked");
    expect(compaktTagRows(entity("compaktcircuit-processor_1x1", { tags: { blueprint: "0nothing" } }))).toEqual([{ label: "Circuit", value: "inner circuit, cannot be read" }]);
    expect(compaktTagRows(entity("compaktcircuit-processor", { tags: { blueprint: encodeBlueprintString({ blueprint: { item: "blueprint", entities: [{}] } }) } }))).toEqual([{ label: "Circuit", value: "inner circuit, 1 entity" }]);
  });

  it("lists the settings of a display or an input as they are, cut to a line, and nothing for other entities", () => {
    const long = "x".repeat(200);
    expect(compaktTagRows(entity("compaktcircuit-display", { tags: { type: 3, text: long, signal: { type: "virtual", name: "signal-A" } } }))).toEqual([
      { label: "type", value: "3" },
      { label: "text", value: `${"x".repeat(80)}...` },
      { label: "signal", value: '{"type":"virtual","name":"signal-A"}' },
    ]);
    expect(compaktTagRows(entity("compaktcircuit-internal_connector"))).toEqual([]);
    expect(compaktTagRows(entity("small-lamp", { tags: { ext_name: "compaktcircuit-lamp1" } }))).toEqual([]);
    expect(compaktTagRows(entity("compaktcircuit-input", { tags: ["a"] }))).toEqual([]);
    expect(compaktTagRows({ ...entity("compaktcircuit-input"), blueprintData: "{not json" } as Entity)).toEqual([]);
  });
});
