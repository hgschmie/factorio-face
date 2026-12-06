// What the compakt circuit probe sends to the game in its second run as the work of the editor: blueprints the game itself
// exported in the first run (the samples of fixture F-31), read, changed and written by the functions the editor's session uses,
// in its order: `readBlueprint` (the source text of the circuit inside a processor, or of the blueprint itself), `analyze` (the
// circuit of that text; an edit is an edit of the text, as a user types it), `circuitBlueprint` (its export) and
// `writeToProcessor` (the lamps tagged with `withLampTags`, then `replaceCompaktCircuit`) or, for the blueprint itself,
// `exportCircuit` and `writeToBook`. The entity table is the one of a game with the mod (tests/fixtures/game/compaktEntities.ts).
// The session analyzes with the signals and prototypes of its catalog; here the text is analyzed without one. Bundled with
// esbuild by compaktCircuitCases.mjs, because the language package is not plain enough for Node's type stripping.

import { analyze } from "../../../packages/language/src/index.ts";
import { setEntityTable, type Circuit } from "../../../packages/model/src/index.ts";
import type { CompaktPath } from "../../../packages/blueprints/src/index.ts";
import { circuitBlueprint, exportCircuit, readBlueprint, type ImportedBlueprint } from "../../../apps/renderer/src/session/blueprints.ts";
import { processorPreview, storedBook, writeToBook, writeToProcessor, type ReadableBook } from "../../../apps/renderer/src/session/book.ts";
import { COMPAKT_ENTITY_TABLE } from "../../../tests/fixtures/game/compaktEntities.ts";

/** The exports of the first run the editor works on, by the name the fixture has for each among its samples. */
export const EDIT_INPUTS = ["processor", "wired", "book", "processor_1x1", "processor-1x1_8", "nested", "model", "nested-model"] as const;
export type EditInput = (typeof EDIT_INPUTS)[number];

export interface EditSpec {
  readonly key: string;
  readonly input: EditInput;
  /** The blueprint of a book (`ImportOptions.select`); the root without it. */
  readonly select?: readonly number[];
  /** How many processors deep the circuit is: 1 the circuit of the first processor of the blueprint, 2 that of the first processor inside it, 0 the blueprint itself. */
  readonly depth: number;
  /** What a user changes in the source text; nothing without it. */
  readonly change?: (source: string) => string;
  readonly what: string;
}

/** `from` replaced by `to` in a source text; throws when it is not there, so that a case never silently sends the sample itself. */
function replaced(source: string, from: string | RegExp, to: string): string {
  const next = source.replace(from, to);
  if (next === source) throw new Error(`the source has no ${String(from)}`);
  return next;
}

const constant = (name: string, was: number, is: number) => (source: string): string => replaced(source, `virtual:signal-${name} = ${was}`, `virtual:signal-${name} = ${is}`);
/** An entity written in front of every other, so that the entity numbers of all of them go up by one. */
const inFront = (entity: string) => (source: string): string => replaced(source, "{\n", `{\n${entity}\n`);
const ADDED_CONSTANT = "    constant-combinator added at (0, 0) tile (10.5, 10.5) facing north {\n        virtual:signal-E = 8\n    }\n";
/** A second lamp with a circuit condition two tiles below the one of the sample, on its green wire. */
const ADDED_LAMP = "    small-lamp added at (0, 0) tile (0.5, 5.5) {\n        when virtual:signal-A > 0\n    }\n";
const lampAdded = (source: string): string => replaced(inFront(ADDED_LAMP)(source), /\}\n$/, "    wire green lamp1.in <-> added.in\n}\n");
const withoutNested = (source: string): string => replaced(source, /    compaktcircuit-processor_1x1 [^\n]*\{\n(?:        [^\n]*\n)*    \}\n\n/, "");

const untouched = (input: EditInput, select?: readonly number[]): EditSpec => ({
  key: `untouched, ${input}`, input, select, depth: 1,
  what: `the circuit inside the processor of the sample '${input}' read by the editor and written back into the processor, nothing changed`,
});

export const EDITS: readonly EditSpec[] = [
  untouched("processor"), untouched("wired"), untouched("nested"), untouched("book", [0]), untouched("processor_1x1"), untouched("processor-1x1_8"),
  { key: "a constant changed", input: "processor", depth: 1, change: constant("A", 5, 13), what: "the sample 'processor' with A of the constant combinator inside changed from 5 to 13 in the editor" },
  {
    key: "an entity in front, proc_index follows", input: "nested", depth: 1, change: (source) => constant("D", 4, 6)(inFront(ADDED_CONSTANT)(source)),
    what: "the sample 'nested': in the circuit around the nested processor a constant combinator (E = 8, no wire) is written in front of every other entity, so that the nested processor is entity 5 and no longer 4, and D is changed from 4 to 6",
  },
  { key: "a write two levels down", input: "nested", depth: 2, change: constant("A", 5, 13), what: "the sample 'nested': A of the constant combinator inside the nested processor changed from 5 to 13, which encodes the nested processor, the processor around it and the blueprint again" },
  { key: "a model, the tick dropped", input: "model", depth: 1, change: constant("A", 7, 13), what: "a processor that names a model and has a tick: A changed from 7 to 13 in the editor, whose write drops the tick" },
  { key: "a nested model, the tick dropped", input: "nested-model", depth: 2, change: constant("A", 7, 13), what: "a nested processor that names a model: A inside it changed from 7 to 13 in the editor, whose write drops a tick of the nested processor" },
  { key: "a lamp added, processor", input: "processor", depth: 1, change: lampAdded, what: "the sample 'processor' with a second lamp that has a circuit condition, two tiles below the first and on its green wire; the editor writes ext_name and ext_position of both" },
  { key: "a lamp added, processor_1x1", input: "processor_1x1", depth: 1, change: lampAdded, what: "the same in the small processor" },
  { key: "the nested processor removed", input: "nested", depth: 1, change: withoutNested, what: "the sample 'nested' with the nested processor removed in the editor and its four connection points left: the editor writes each of them with the tags { __delete: true }" },
  { key: "the blueprint itself, wired", input: "wired", depth: 0, what: "the sample 'wired' opened as the blueprint itself (the processor and its connection points as entities) and exported, nothing changed" },
  { key: "the blueprint itself, nested", input: "nested", depth: 0, what: "the sample 'nested' opened as the blueprint itself and exported, nothing changed" },
  { key: "the blueprint itself, book", input: "book", select: [0], depth: 0, what: "the blueprint of the sample 'book' opened as itself and written over itself in the book, nothing changed" },
];

export interface EditCase {
  readonly key: string;
  readonly input: EditInput;
  readonly what: string;
  /** Where the circuit was read from and written to; without processors the blueprint itself. */
  readonly path: CompaktPath;
  /** What the editor wrote: the blueprint or book as a string. */
  readonly string: string;
  /** What the export said, and what the export dialog says the mod makes of the circuit. */
  readonly warnings: readonly string[];
  readonly findings: readonly string[];
}

function circuitOf(source: string, key: string): Circuit {
  const parsed = analyze(source);
  const errors = parsed.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  if (!parsed.circuit || errors.length) throw new Error(`${key}: the source has errors: ${errors.map((error) => error.message).join("; ")}`);
  return parsed.circuit;
}

function opened(text: string, key: string, select?: readonly number[], processors?: readonly number[]): ImportedBlueprint {
  const reading = readBlueprint(text, [], select, undefined, processors);
  if (reading.kind !== "blueprint") throw new Error(`${key}: the editor does not open it: ${reading.message}`);
  return reading.blueprint;
}

function kept(blueprint: ImportedBlueprint, key: string): ReadableBook {
  if (!blueprint.book) throw new Error(`${key}: the import keeps no blueprint`);
  const book = storedBook(blueprint.book.string, blueprint.book.kind);
  if (!book.ok) throw new Error(`${key}: ${book.problem}`);
  return book;
}

function editCase(spec: EditSpec, text: string): EditCase {
  const { key, input, what, depth } = spec;
  const item = spec.select ?? [];
  const done = (processors: readonly number[], string: string, warnings: readonly string[], findings: readonly string[] = []): EditCase => ({ key, input, what, path: { item, processors }, string, warnings, findings });
  if (depth === 0) {
    const blueprint = opened(text, key, spec.select ?? []);
    const circuit = circuitOf(spec.change?.(blueprint.source) ?? blueprint.source, key);
    if (!spec.select) {
      const exported = exportCircuit(circuit, []);
      if (!exported.ok) throw new Error(`${key}: ${exported.problems.map((problem) => problem.message).join(" ")}`);
      return done([], exported.string, exported.warnings);
    }
    const exported = circuitBlueprint(circuit, []);
    if (!exported.ok) throw new Error(`${key}: ${exported.problems.map((problem) => problem.message).join(" ")}`);
    const written = writeToBook(kept(blueprint, key), item, { type: "replace", path: item }, exported.blueprint);
    if (!written.ok) throw new Error(`${key}: ${written.message}`);
    return done([], written.book.string, exported.warnings);
  }
  // The rows of the import list name the circuits; the one asked for is the first that deep in the blueprint.
  const listed = kept(opened(text, key, spec.select ?? []), key);
  const entry = listed.circuits.find((circuit) => circuit.path.item.join() === item.join() && circuit.path.processors.length === depth && !circuit.problem);
  if (!entry) throw new Error(`${key}: the sample has no circuit ${depth} processors deep`);
  const blueprint = opened(text, key, item, entry.path.processors);
  const circuit = circuitOf(spec.change?.(blueprint.source) ?? blueprint.source, key);
  const exported = circuitBlueprint(circuit, []);
  if (!exported.ok) throw new Error(`${key}: ${exported.problems.map((problem) => problem.message).join(" ")}`);
  const book = kept(blueprint, key);
  const preview = processorPreview(entry, exported.blueprint, circuit.entities.map((entity) => entity.name), exported.warnings);
  const written = writeToProcessor(book, entry.path, exported.blueprint);
  if (!written.ok) throw new Error(`${key}: ${written.message}`);
  return done(entry.path.processors, written.book.string, exported.warnings, preview.findings.map((finding) => finding.text));
}

/** Every edit applied to the string the game exported for its input. Throws when a string is none or the editor refuses. */
export function editCases(strings: Readonly<Record<EditInput, string>>): EditCase[] {
  setEntityTable(COMPAKT_ENTITY_TABLE);
  return EDITS.map((spec) => editCase(spec, strings[spec.input] ?? ""));
}
