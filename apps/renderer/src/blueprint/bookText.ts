// What the dialogs of the blueprint book and of the kept blueprint start with and say: the row that is chosen when one opens,
// where an export goes, what overwriting a blueprint destroys, which processor a circuit was written into. Labels of a book are
// untrusted text that the session has bounded; here they only become part of sentences, which are rendered as text. Pure.
import type { CompaktPath } from "@face/blueprints";
import type { BookRow } from "../session/blueprints.ts";
import { bookView, readBookText, type BookTarget, type BookView } from "../session/book.ts";

/** A path as the key of its row in a list; "" is the book itself. */
export const pathKey = (path: readonly number[]): string => path.join(".");

/** The key of a row: that of its path, and for a compakt circuit the processors that lead to it after a slash. */
export const rowKey = (row: Pick<BookRow, "path" | "processors">): string => (row.processors ? `${pathKey(row.path)}/${pathKey(row.processors)}` : pathKey(row.path));

const count = (amount: number, one: string, many = `${one}s`): string => `${amount} ${amount === 1 ? one : many}`;

type Origin = Pick<BookView, "origin"> & Partial<Pick<BookView, "originProcessors">>;

/** The key of the row the circuit of the project came from; undefined when it came from none. */
export function originKey(book: Origin): string | undefined {
  return book.origin === null ? undefined : rowKey({ path: book.origin, ...(book.originProcessors?.length ? { processors: book.originProcessors } : {}) });
}

/** True for the row of the blueprint, or of the compakt circuit, the circuit of the project came from. A blueprint is not where the circuit of one of its processors came from. */
export function isOrigin(book: Origin, row: Pick<BookRow, "path" | "processors">): boolean {
  return originKey(book) === rowKey(row);
}

/** What a text holds as a blueprint book, as the workbench shows a book (without an origin); or why it is none, as a sentence. */
export function readBookPreview(text: string): BookView | string {
  const read = readBookText(text);
  return read.ok ? bookView(read.book, undefined) : read.message;
}

/** The blueprint the choice of one starts with: the one the circuit came from when it can be imported, otherwise the first that can. */
export function initialChoice(book: Pick<BookView, "rows"> & Origin): BookRow | undefined {
  const importable = book.rows.filter((row) => row.importable);
  return importable.find((row) => isOrigin(book, row)) ?? importable[0];
}

/**
 * Where an export into the book goes when its dialog opens: over the blueprint the circuit came from, and as a new blueprint of
 * the book itself when it came from none (or from one beyond the rows, which the dialog cannot show).
 */
export function initialTarget(book: Pick<BookView, "rows"> & Origin): BookTarget {
  const from = book.rows.find((row) => row.replaceable && isOrigin(book, row));
  return from ? { type: "replace", path: from.path } : { type: "add", path: [] };
}

/** What choosing the row with `key` means for an export: "" is the book itself, a book takes a new blueprint, a blueprint is overwritten. Undefined for a planner and for no row. */
export function targetOf(rows: readonly BookRow[], key: string): BookTarget | undefined {
  if (key === "") return { type: "add", path: [] };
  const row = rows.find((candidate) => rowKey(candidate) === key);
  return row?.addable ? { type: "add", path: row.path } : row?.replaceable ? { type: "replace", path: row.path } : undefined;
}

/** What the chosen target does, in a sentence. `row` is the row of the target; undefined for the book itself. */
export function targetText(target: BookTarget, row: Pick<BookRow, "label"> | undefined): string {
  if (target.type === "replace") return `The circuit takes the place of the blueprint "${row?.label ?? ""}". The next step says what is lost by that.`;
  return row ? `The circuit is added as a new blueprint at the end of "${row.label}", a book inside the book.` : "The circuit is added as a new blueprint at the end of the book.";
}

/**
 * What overwriting a blueprint of the book with the circuit destroys, as sentences. `fromHere`: it is the blueprint the circuit
 * came from, which is when the session keeps its description, icons and snapping.
 */
export function overwriteWarning(row: Pick<BookRow, "lost">, fromHere: boolean): string[] {
  const { entities, tiles } = row.lost;
  const lost = [...(entities > 0 ? [count(entities, "entity", "entities")] : []), ...(tiles > 0 ? [count(tiles, "tile")] : [])];
  return [
    "The whole blueprint is replaced by the circuit of the project: its entities, its wires and its label.",
    ...(lost.length > 0 ? [`${lost.join(" and ")} that the editor does not hold ${entities + tiles === 1 ? "is" : "are"} gone from it.`] : []),
    `Its description, icons and snapping are ${fromHere ? "kept, because the circuit came from this blueprint" : "not kept: the circuit did not come from this blueprint"}.`,
    "Undo does not bring the replaced blueprint back.",
  ];
}

/** The book inside the book that the blueprint the circuit came from stands in; undefined when it stands in the book itself. */
function innerBook(book: Pick<BookView, "origin" | "rows">): BookRow | undefined {
  if (book.origin === null || book.origin.length < 2) return undefined;
  const parent = pathKey(book.origin.slice(0, -1));
  return book.rows.find((row) => pathKey(row.path) === parent);
}

/** What an export into the book did. `replaced` is the label the overwritten blueprint had; null for a new blueprint. `book` is the book afterwards, whose origin is the written blueprint. */
export function exportedText(book: Pick<BookView, "label" | "origin" | "originLabel" | "rows">, replaced: string | null): string {
  const now = book.originLabel;
  const inner = innerBook(book);
  const holder = inner ? `"${inner.label}", a book inside the book "${book.label}"` : `the book "${book.label}"`;
  if (replaced === null) return `The circuit was added to ${holder}${inner ? "," : ""} as ${now === null ? "a new blueprint" : `the blueprint "${now}"`}.`;
  return `The circuit was written over the blueprint "${replaced}" of ${holder}.${now !== null && now !== replaced ? ` It is now "${now}".` : ""}`;
}

type Kept = Pick<BookView, "label" | "problem"> & Partial<Pick<BookView, "kind">>;

/** What the project keeps, in words: "blueprint book", or "kept blueprint" for a single blueprint. */
export const keptWords = (book: Partial<Pick<BookView, "kind">>): string => (book.kind === "blueprint" ? "kept blueprint" : "blueprint book");

/** Which book or kept blueprint a new book replaces, said before it does; null for a project without one. */
export function replacedBookNote(current: Kept | null): string | null {
  if (current === null) return null;
  if (current.problem !== null) return `This replaces the ${keptWords(current)} of the project, which cannot be read.`;
  const lost = current.kind === "blueprint" ? "Circuits that were written into its processors" : "Blueprints that were written into it";
  return `This replaces the ${keptWords(current)} "${current.label}" of the project. ${lost} and not exported are lost with it; Undo does not bring it back.`;
}

/** The question of the dialog that removes the book or the kept blueprint. */
export function removeBookText(book: Kept): string {
  return book.problem !== null ? `Remove the ${keptWords(book)} that cannot be read from the project?` : `Remove the ${keptWords(book)} "${book.label}" from the project?`;
}

// Compakt circuits: the circuit inside a processor of a blueprint of the kept item.

/** The compakt circuit a row is, as the session takes it; undefined for a row that is none. */
export function circuitOf(row: Pick<BookRow, "path" | "processors">): CompaktPath | undefined {
  return row.processors && { item: row.path, processors: row.processors };
}

/**
 * The processor an export into a compakt circuit starts with: the one the circuit came from when it can be written, otherwise
 * the first that can; undefined when the kept item has none (or none among the rows, which is all the dialog can show).
 */
export function initialProcessor(book: Pick<BookView, "rows"> & Origin): BookRow | undefined {
  const writable = book.rows.filter((row) => row.writable);
  return writable.find((row) => isOrigin(book, row)) ?? writable[0];
}

/** The labels of the rows on the way to a compakt circuit, the outermost processor first and the circuit's own last. */
function wayOf(rows: readonly BookRow[], row: Pick<BookRow, "path" | "processors" | "label">): readonly string[] {
  const processors = row.processors ?? [];
  return processors.map((_, index) => (index === processors.length - 1 ? row.label : (rows.find((candidate) => rowKey(candidate) === rowKey({ path: row.path, processors: processors.slice(0, index + 1) }))?.label ?? "a processor")));
}

/** `the processor "B", inside the processor "A"`: a processor by the way to it, the innermost first. */
function processorWords(way: readonly string[]): string {
  return [...way].reverse().map((label, index) => `${index === 0 ? "" : "inside "}the processor "${label}"`).join(", ");
}

/** The blueprint of the kept item a row stands in, in words: `the blueprint "X" of the book "B"`, or `the kept blueprint "X"`. */
function holderWords(book: Pick<BookView, "kind" | "label" | "rows">, path: readonly number[]): string {
  if (book.kind === "blueprint") return `the kept blueprint "${book.label}"`;
  const blueprint = book.rows.find((row) => row.kind === "blueprint" && pathKey(row.path) === pathKey(path));
  return `the blueprint "${blueprint?.label ?? ""}" of the book "${book.label}"`;
}

/** What writing the circuit into the processor of `row` does, in sentences. `fromHere`: it is the processor the circuit came from. */
export function processorTargetText(book: Pick<BookView, "kind" | "label" | "rows">, row: BookRow, fromHere: boolean): string {
  const where = `${processorWords(wayOf(book.rows, row))} of ${holderWords(book, row.path)}`;
  return fromHere ? `The circuit goes back into ${where}, where it came from.` : `The circuit takes the place of the circuit inside ${where}. The circuit of the project did not come from that processor; Undo does not bring the replaced circuit back.`;
}

/** What an export into a compakt circuit did. `book` is the kept item afterwards, whose origin is the processor that was written. */
export function processorExportedText(book: Pick<BookView, "kind" | "label" | "rows" | "origin" | "originWay">): string {
  return `The circuit was written into ${processorWords(book.originWay)} of ${holderWords(book, book.origin ?? [])}.`;
}

/**
 * Why there is no compakt circuit to write the circuit into, with what to do about it. `book` is the kept item that can be
 * read, null without one; `available` says whether the game data in use has the mod.
 */
export function noProcessorText(book: Pick<BookView, "kind" | "label"> | null, available: boolean): string {
  const needs = "Compakt circuits are read with the game data of a game that has the mod Compakt circuits: the settings of the application read it from the game.";
  if (book === null) return `The project keeps no blueprint with a compakt circuit. File > Import Blueprint opens a blueprint or a book of the game as a new project and keeps it for its compakt circuits.${available ? "" : ` ${needs}`}`;
  const kept = `The ${keptWords(book)} "${book.label}"`;
  return available ? `${kept} has no compakt circuit that can be written: none of its blueprints has a processor with a circuit that can be read.` : `${kept} is kept as it is, and its compakt circuits cannot be opened or written. ${needs}`;
}

/** Said when the circuit is to go into a book and the project keeps a single blueprint. */
export const KEPT_IS_NO_BOOK = "The project keeps a single blueprint, not a blueprint book. File > Export Blueprint > To Compakt Circuit writes the circuit into one of its processors; File > Kept Blueprint > Load Book From File or Paste Book puts a book in its place.";
