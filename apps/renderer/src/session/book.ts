// What a project keeps of the game: a blueprint book, or a single blueprint that holds compakt circuits. The string as the game
// wrote it, decoded once, what the window shows of it, and the things done with it: a text becomes the book, a blueprint or a
// compakt circuit of it becomes the circuit, the circuit is written into it. The format and the edits themselves are in
// @face/blueprints. Pure; the session keeps the item and applies the results.
import {
  addToBook, canonicalBlueprintString, decodeBlueprintString, inspectBlueprint, ITEM_WORDS, listCompaktCircuits, replaceCompaktCircuit, replaceInBook,
  type Blueprint, type BlueprintInspection, type BookEntry, type CompaktEntry, type CompaktPath,
} from "@face/blueprints";
import type { KeptItemKind } from "../../../desktop/src/ipc.ts";
import { BOOK_ROWS, compaktAvailable, importedProjectName, itemLabel, keptRows, processorTitle, rootEntry, sentence, type BlueprintProblem, type BookRow, type ImportReportView } from "./blueprints.ts";
import { lampNote, processorFindings, sameCompaktPath, withLampTags, type ProcessorFinding } from "./compakt.ts";

/** The stored string of a book or kept blueprint, decoded. One that does not decode or is neither is kept as it is, with what is wrong. */
export type StoredBook = ReadableBook | { readonly ok: false; readonly string: string; readonly problem: string };

export interface ReadableBook {
  readonly ok: true;
  readonly string: string;
  /** The decoded object of `string`: what `addToBook`, `replaceInBook` and `replaceCompaktCircuit` take, and an import with `select`. */
  readonly data: unknown;
  /** What the string holds: a book, or a single blueprint. */
  readonly kind: KeptItemKind;
  /** The label as the book or blueprint has it: any text, "" without one. */
  readonly label: string;
  /** The items of a book; for a blueprint the blueprint itself as the one entry, with the path `[]`. */
  readonly entries: readonly BookEntry[];
  /** The compakt circuits of every blueprint, nested ones after their processor; none without the game data of the mod. */
  readonly circuits: readonly CompaktEntry[];
}

/** What the workbench shows of the book or kept blueprint of the project. */
export interface BookView {
  /** What the project keeps: a book, or a single blueprint. A `problem` is said of a book unless the project file says otherwise. */
  readonly kind: KeptItemKind;
  /** The label of the book or blueprint, bounded like every text of a blueprint; "Blueprint book without a label" without one. */
  readonly label: string;
  /**
   * The first `BOOK_ROWS` items in the order and the nesting of the book, each blueprint followed by its compakt circuits; for
   * a kept blueprint the blueprint itself and its circuits. None while there is a `problem`.
   */
  readonly rows: readonly BookRow[];
  /** How many items the book has beyond the rows (`unlistedNote` says it in words). */
  readonly unlisted: number;
  /**
   * The path of the blueprint the circuit of the project came from or was last written to (`BookRow.path`); null when it came
   * from none, or when the book has no blueprint there. It may name a blueprint beyond the rows. `[]` for a kept blueprint.
   */
  readonly origin: readonly number[] | null;
  /** The label of that blueprint as a row shows it; null without an origin. */
  readonly originLabel: string | null;
  /**
   * The compakt circuit of that blueprint the circuit came from or was last written to (`BookRow.processors`); empty when it is
   * the blueprint itself. A circuit the kept item does not have (any more, or without the game data of the mod) is no origin:
   * in a book the circuit then counts as from none of its blueprints, so that nothing takes it for the blueprint around it.
   */
  readonly originProcessors: readonly number[];
  /** The processors on the way to that circuit, the outermost first, each as a line names it (`processorTitle`). As long as `originProcessors`. */
  readonly originWay: readonly string[];
  /**
   * What is wrong with the stored string, as sentences: it does not decode, or it is no book (a damaged or a foreign project
   * file). The string stays in the project and is saved with it; of the commands only `removeBook` does something then.
   */
  readonly problem: string | null;
}

/** Where an export of the circuit goes in the book. A path is what `BookRow.path` is; `[]` is the book itself. */
export type BookTarget =
  /** As a new blueprint at the end of the book at `path`: the book itself, or a row that is `addable`. */
  | { readonly type: "add"; readonly path: readonly number[] }
  /** In the place of the blueprint at `path`: a row that is `replaceable`. Of the blueprint that was there, what `BookRow.lost` counts is gone. */
  | { readonly type: "replace"; readonly path: readonly number[] };

export type BookExport =
  /** `path` is where the blueprint stands now, which is the new origin; `warnings` are those of the export of the circuit. */
  | { readonly ok: true; readonly path: readonly number[]; readonly warnings: readonly string[] }
  /** The circuit cannot become a blueprint: the problems `exportBlueprint` gives. */
  | { readonly ok: false; readonly reason: "circuit"; readonly problems: readonly BlueprintProblem[] }
  /** The book did not take it (no book, no such item, the book is full, its string would be too long), as a sentence. */
  | { readonly ok: false; readonly reason: "book"; readonly message: string };

/** Whether a command on the book did what it says, and why not, as a sentence for a dialog. */
export type BookResult = { readonly ok: true } | { readonly ok: false; readonly message: string };

export type BookChoice =
  /** `name` is the label of the blueprint ("Imported blueprint" without one) and `report` what the import left out, changed or switched on; null when nothing. */
  | { readonly ok: true; readonly name: string; readonly report: ImportReportView | null }
  | { readonly ok: false; readonly message: string };

export type BookStringExport = { readonly ok: true; readonly string: string } | { readonly ok: false; readonly message: string };

/** What writing the circuit into a compakt circuit processor would do, said before it is done. */
export type ProcessorPreview =
  | {
      readonly ok: true;
      /** What the mod makes of the circuit (`checkCompaktCircuit`), as sentences; none of them stops the write. */
      readonly findings: readonly ProcessorFinding[];
      /** That the lamps get the tags of the mod; null for a circuit without a lamp. */
      readonly lamps: string | null;
      /** The warnings of the export of the circuit. */
      readonly warnings: readonly string[];
    }
  | { readonly ok: false; readonly reason: "circuit"; readonly problems: readonly BlueprintProblem[] }
  | { readonly ok: false; readonly reason: "book"; readonly message: string };

export type ProcessorExport =
  /** `path` is the circuit that was written, which is the new origin; `warnings` are those of the export of the circuit. */
  | { readonly ok: true; readonly path: CompaktPath; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly reason: "circuit"; readonly problems: readonly BlueprintProblem[] }
  | { readonly ok: false; readonly reason: "book"; readonly message: string };

export const NO_BOOK = "The project holds no blueprint book.";
export const NO_CIRCUIT = "The kept blueprint has no such compakt circuit.";

const notABook = (inspection: Exclude<BlueprintInspection, { kind: "book" }>): string => (inspection.kind === "unknown" ? "This is not a blueprint book." : `This is ${ITEM_WORDS[inspection.kind]}, not a blueprint book.`);

/**
 * The book that decoded `data` is, with `string` as its blueprint string; or what `data` is instead, as a sentence. As a
 * `blueprint` it is the single blueprint a project keeps: what is kept is what the project says it is, and anything else in
 * its place is a problem and never read as the other.
 */
function bookOf(string: string, data: unknown, kind: KeptItemKind = "book"): ReadableBook | string {
  const inspection = inspectBlueprint(data);
  const circuits = (): readonly CompaktEntry[] => (compaktAvailable() ? listCompaktCircuits(data) : []);
  if (kind === "book") return inspection.kind === "book" ? { ok: true, string, data, kind, label: inspection.label, entries: inspection.entries, circuits: circuits() } : notABook(inspection);
  const root = rootEntry(data);
  if (root) return { ok: true, string, data, kind, label: inspection.label, entries: [root], circuits: circuits() };
  return inspection.kind === "unknown" ? "This is not a blueprint." : `This is ${ITEM_WORDS[inspection.kind]}, not a blueprint.`;
}

/** The book or kept blueprint of a project from its stored string. Never throws: the string comes from a file. `kind` is what the file says it is. */
export function storedBook(string: string, kind: KeptItemKind = "book"): StoredBook {
  const decoded = decodeBlueprintString(string);
  const book = decoded.ok ? bookOf(string, decoded.data, kind) : sentence(decoded.message);
  const what = kind === "blueprint" ? "kept blueprint" : "blueprint book";
  return typeof book === "string" ? { ok: false, string, problem: `The ${what} of this project cannot be read. ${book} It stays in the project file as it is until it is removed.` } : book;
}

/** The book or kept blueprint after an edit: `string` and `data` are the result of `addToBook`, `replaceInBook` or `replaceCompaktCircuit` on one of that `kind`. */
export function editedBook(string: string, data: unknown, kind: KeptItemKind = "book"): StoredBook {
  const book = bookOf(string, data, kind);
  return typeof book === "string" ? { ok: false, string, problem: book } : book;
}

/**
 * The book a text holds, pasted or read from a file, as a project keeps it: the string is the text without its blanks, and for
 * plain JSON its encoding (`canonicalBlueprintString`). A single blueprint, a planner and text that is no blueprint string are
 * refused with a sentence.
 */
export function readBookText(text: string): { readonly ok: true; readonly book: ReadableBook } | { readonly ok: false; readonly message: string } {
  const canonical = canonicalBlueprintString(text);
  if (!canonical.ok) return { ok: false, message: sentence(canonical.message) };
  const book = bookOf(canonical.string, canonical.data);
  if (typeof book !== "string") return { ok: true, book };
  return { ok: false, message: inspectBlueprint(canonical.data).kind === "blueprint" ? `${book} File > Import Blueprint opens a blueprint as a project.` : book };
}

const samePath = (a: readonly number[], b: readonly number[] | undefined): boolean => b !== undefined && a.length === b.length && a.every((position, index) => position === b[index]);

/** The compakt circuit of a book or kept blueprint at `path`, when it has one there that can be read. */
export function circuitAt(book: ReadableBook, path: CompaktPath): CompaktEntry | undefined {
  return book.circuits.find((entry) => !entry.problem && sameCompaktPath(entry.path, path));
}

/** The processors on the way to the circuit at `path`, the outermost first, as lines name them; undefined when one of them is not there. */
function wayTo(book: ReadableBook, path: CompaktPath): readonly string[] | undefined {
  const way = path.processors.map((_, index) => circuitAt(book, { item: path.item, processors: path.processors.slice(0, index + 1) }));
  return way.every((entry) => entry !== undefined) ? way.map(processorTitle) : undefined;
}

const NO_PROCESSORS: readonly number[] = [];

/**
 * What the workbench shows of a stored book or kept blueprint. `origin` and `processors` are the origin the project has, which
 * a file may have made up. `kind` is what the project file says is kept, for an item that cannot be read.
 */
export function bookView(book: StoredBook, origin: readonly number[] | undefined, processors: readonly number[] = NO_PROCESSORS, kind: KeptItemKind = "book"): BookView {
  const none = { origin: null, originLabel: null, originProcessors: NO_PROCESSORS, originWay: [] };
  if (!book.ok) return { kind, label: kind === "blueprint" ? "Kept blueprint" : "Blueprint book", rows: [], unlisted: 0, ...none, problem: book.problem };
  const rows = keptRows(book.entries, book.circuits);
  // The circuit of a project with a kept blueprint came from that blueprint: nothing else makes a blueprint the kept item.
  const path = book.kind === "blueprint" ? [] : origin;
  const from = book.entries.find((entry) => entry.kind === "blueprint" && samePath(entry.path, path));
  const way = from && processors.length > 0 ? wayTo(book, { item: from.path, processors }) : [];
  const known = from && (way !== undefined || book.kind === "blueprint");
  return {
    kind: book.kind,
    label: itemLabel(book.kind, book.label),
    rows: rows.slice(0, BOOK_ROWS),
    unlisted: Math.max(0, rows.length - BOOK_ROWS),
    ...(known ? { origin: from.path, originLabel: itemLabel("blueprint", from.label), originProcessors: way?.length ? processors : NO_PROCESSORS, originWay: way ?? [] } : none),
    problem: null,
  };
}

/**
 * The book with `blueprint` (of an export of the circuit) written to `target`. Over the blueprint the circuit came from
 * (`origin`) the description, the icons and the snapping of that blueprint stay (`keep` of `replaceInBook`); over any other
 * nothing of the replaced one does. The message of a refusal is a sentence.
 */
export function writeToBook(book: ReadableBook, origin: readonly number[] | undefined, target: BookTarget, blueprint: Blueprint): { readonly ok: true; readonly book: StoredBook; readonly path: readonly number[] } | { readonly ok: false; readonly message: string } {
  const edit = target.type === "add" ? addToBook(book.data, target.path, blueprint) : replaceInBook(book.data, target.path, blueprint, { keep: samePath(target.path, origin) });
  return edit.ok ? { ok: true, book: editedBook(edit.string, edit.data), path: edit.path } : { ok: false, message: sentence(edit.message) };
}

/** The blueprint of an export as it goes into the processor of `entry`, and what the mod makes of it there. `names` are the entities of the circuit in the order of the blueprint. */
export function processorPreview(entry: CompaktEntry, blueprint: Blueprint, names: readonly string[], warnings: readonly string[]): ProcessorPreview & { readonly ok: true } {
  return { ok: true, findings: processorFindings(blueprint, entry.name, names), lamps: lampNote(blueprint), warnings };
}

/**
 * The book or kept blueprint with `blueprint` (of an export of the circuit) written into the processor at `target`, its lamps
 * tagged for that processor (`withLampTags`). The description, the icons and the snapping of the circuit that was there stay
 * (`keep` of `replaceCompaktCircuit`); its entities and wires do not. The message of a refusal is a sentence.
 */
export function writeToProcessor(book: ReadableBook, target: CompaktPath, blueprint: Blueprint): { readonly ok: true; readonly book: StoredBook; readonly path: CompaktPath } | { readonly ok: false; readonly message: string } {
  const entry = circuitAt(book, target);
  if (!entry) return { ok: false, message: NO_CIRCUIT };
  const edit = replaceCompaktCircuit(book.data, target, withLampTags(blueprint, entry.name), { keep: true });
  return edit.ok ? { ok: true, book: editedBook(edit.string, edit.data, book.kind), path: edit.path } : { ok: false, message: sentence(edit.message) };
}

/** The name a file of the book is suggested under: its label as a project name is written (one line, bounded), or the name of the project without one. */
export function bookFileName(book: ReadableBook, projectName: string): string {
  return importedProjectName(book.label, projectName);
}
