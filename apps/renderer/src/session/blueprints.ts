// Blueprints of the game, as the app deals in them: what a pasted text or a file holds, the project a blueprint opens as, what
// the report of an import says, and the blueprint string of the circuit on show. The format itself is in @face/blueprints. Pure.
import {
  canonicalBlueprintString, CARRIED_BLUEPRINT_FIELDS, EXPORT_VERSION, exportBlueprint, importBlueprint, inspectBlueprint, isProcessorName, itemOf, itemsAlong, listCompaktCircuits, PROCESSOR_POINTS, readCompaktCircuit, unpackVersion,
  type Blueprint, type BlueprintItemKind, type BookEntry, type CompaktEntry, type ExportProblemCode, type ImportReport, type NoteKind,
} from "@face/blueprints";
import { printCircuit } from "@face/language";
import { entityTable, type Circuit, type SpeakerInstrument } from "@face/model";
import type { KeptItemKind, LoadedProject, ProjectBook, ProjectData } from "../../../desktop/src/ipc.ts";
import { EDIT_UNITS_PER_TILE } from "../canvas/board.ts";
import { GRID } from "../canvas/geometry.ts";
import { DEFAULT_FILE_NAME, PROJECT_NAME_LIMIT } from "./persistence.ts";

/** The name of the project a blueprint without a label opens as. */
export const IMPORTED_PROJECT_NAME = "Imported blueprint";
/** The name of the project a blueprint book without a label opens as, when it opens without a circuit. */
export const IMPORTED_BOOK_NAME = "Imported blueprint book";
/** The name a compakt circuit opens under when neither its blueprint nor its processor has a label. */
export const IMPORTED_CIRCUIT_NAME = "Imported compakt circuit";

/**
 * How the edit positions of an imported circuit follow from its tiles: the scale at which the board derives a tile from an edit
 * position, on the grid of the edit canvas. The edit canvas then shows the arrangement of the blueprint.
 */
export const IMPORT_SCALE = { unitsPerTile: EDIT_UNITS_PER_TILE, grid: GRID } as const;

/**
 * A blueprint is untrusted text, and its labels, prototype names and field names end up in dialogs: a name is shown up to this
 * length, a message up to `MESSAGE_LENGTH`, and a list up to `REPORT_LINES` (a book up to `BOOK_ROWS`) lines.
 */
const NAME_LENGTH = 80;
const MESSAGE_LENGTH = 600;
export const REPORT_LINES = 50;
export const BOOK_ROWS = 1000;

export const clip = (text: string, length = NAME_LENGTH): string => (text.length > length ? `${text.slice(0, length)}...` : text);
const count = (amount: number, one: string, many = `${one}s`): string => `${amount} ${amount === 1 ? one : many}`;
/** The messages of the package are sentences without their full stop. */
export const sentence = (message: string): string => {
  const clipped = clip(message, MESSAGE_LENGTH);
  return /[.!?]$/.test(clipped) ? clipped : `${clipped}.`;
};

// Import

/** One note of the report on a setting of known entities. */
export interface ReportNote {
  readonly kind: NoteKind;
  /** The prototype, the field and what became of it: "lamp: control_behavior.use_colors is something the editor does not have". */
  readonly text: string;
  /** The entities it is about, by their names in the circuit: "3 entities: lamp1, lamp2, lamp3". */
  readonly entities: string;
}

/** What an import left out or changed, in words. Each list may be empty; a report with nothing in any of them is not made. */
export interface ImportReportView {
  /** "Imported 4 of 12 entities and 3 wires." */
  readonly summary: string;
  /** Per prototype: "6 x transport-belt". */
  readonly dropped: readonly string[];
  readonly wires: readonly string[];
  readonly settings: readonly ReportNote[];
  /** Warnings about the blueprint as a whole, and what of it is not kept. */
  readonly remarks: readonly string[];
  /** What the project has on that a new one has not, in a line: "Switched on: Some Mod." None when nothing was. */
  readonly modules: readonly string[];
}

/** The modules of the project an imported circuit opens as, and the titles of those among them that a new project has off, in the order of the rows of the project settings. */
export interface ImportModules {
  readonly modules: readonly string[];
  readonly switchedOn: readonly string[];
}

/** Modules named in the report before it says how many more there are; a title is a mod's own text and is cut like a name. */
const MODULES_NAMED = 12;

/** `had`: what had them off, "a new project has only the modules of the game itself on" for a blueprint that opens as one. */
function switchedOnLine(titles: readonly string[], had: string): string {
  const more = titles.length - MODULES_NAMED;
  const named = `${titles.slice(0, MODULES_NAMED).map((title) => clip(title)).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
  return `Switched on: ${named}. The blueprint has ${titles.length === 1 ? "its" : "their"} signals or entities; ${had}.`;
}

/** Why modules were off before an import switched them on: the second half of the line of the report that names them. */
export const NEW_PROJECT_HAD_OFF = "a new project has only the modules of the game itself on";
export const OPEN_PROJECT_HAD_OFF = "the project had them off";

const NOTE_WORDS: Readonly<Record<NoteKind, string>> = { ignored: "Ignored", invalid: "Invalid", changed: "Changed", reset: "Reset" };

/** The word a note of the report starts with. */
export function noteWord(kind: NoteKind): string {
  return NOTE_WORDS[kind];
}

/**
 * The report of an import, or null when the blueprint arrived whole and the project it opens as has the modules of a new one.
 * `switchedOn` are the titles of the modules it has on beyond those, `hadOff` the words for why they were off. The icons of a
 * blueprint are not worth a report: every blueprint of the game has them and an export makes new ones. `more` are remarks of
 * the caller on the blueprint as a whole, as sentences.
 */
export function importReport(report: ImportReport, switchedOn: readonly string[] = [], hadOff = NEW_PROJECT_HAD_OFF, more: readonly string[] = []): ImportReportView | null {
  const dropped = report.dropped.slice(0, REPORT_LINES).map(({ name, count: amount, reason }) => `${amount} x ${clip(name)}${reason === "invalid" ? " (without a usable entity number or position)" : ""}`);
  const unlisted = report.dropped.slice(REPORT_LINES);
  if (unlisted.length > 0) dropped.push(`${count(unlisted.reduce((sum, entry) => sum + entry.count, 0), "entity", "entities")} of ${count(unlisted.length, "more prototype")}`);
  const { toDropped, copper, invalid } = report.wires;
  const wires = [
    toDropped > 0 && `${count(toDropped, "circuit wire")} to dropped entities went with them.`,
    copper > 0 && `${count(copper, "copper wire")} (power) ${copper === 1 ? "was" : "were"} dropped: the editor has circuit wires only.`,
    invalid > 0 && `${count(invalid, "wire")} ${invalid === 1 ? "was" : "were"} dropped as invalid: ${invalid === 1 ? "it does" : "they do"} not join two connection points that exist.`,
  ].filter((line) => line !== false);
  const settings = report.settings.slice(0, REPORT_LINES).map((note): ReportNote => {
    const more = note.count - note.entities.length;
    return { kind: note.kind, text: `${note.prototype}: ${clip(note.field)} ${clip(note.message, MESSAGE_LENGTH)}`, entities: `${count(note.count, "entity", "entities")}: ${note.entities.join(", ")}${more > 0 ? ` and ${more} more` : ""}` };
  });
  const ignored = report.ignored.filter((field) => field !== "icons");
  const remarks = [
    ...report.warnings.slice(0, REPORT_LINES).map(sentence),
    ...(report.settings.length > REPORT_LINES ? [`${count(report.settings.length - REPORT_LINES, "more note")} on settings ${report.settings.length - REPORT_LINES === 1 ? "is" : "are"} not listed.`] : []),
    ...(ignored.length > 0 ? [`Not kept from the blueprint itself: ${clip(ignored.map((field) => clip(field)).join(", "), MESSAGE_LENGTH)}.`] : []),
    ...more,
  ];
  const modules = switchedOn.length > 0 ? [switchedOnLine(switchedOn, hadOff)] : [];
  if (dropped.length + wires.length + settings.length + remarks.length + modules.length === 0) return null;
  const total = report.entities + report.dropped.reduce((sum, entry) => sum + entry.count, 0);
  const entities = total === report.entities ? count(total, "entity", "entities") : `${report.entities} of ${count(total, "entity", "entities")}`;
  return { summary: `Imported ${entities} and ${count(report.wires.imported, "wire")}.`, dropped, wires, settings, remarks, modules };
}

// Compakt circuits (the mod `compaktcircuit`): the circuit inside a processor of a blueprint, and inside a processor of that circuit.

/**
 * Whether the game data in use has the mod: the entity table then knows its processors (`unwired.ts` of the model). Without it
 * a processor is an entity the editor does not know, and no compakt circuit is listed or opened.
 */
export function compaktAvailable(): boolean {
  return Object.keys(PROCESSOR_POINTS).every((name) => entityTable().byName.has(name));
}

/** The modules a compakt circuit needs on: the mod's, as the entity table names it for the processors. None without the mod. */
export function compaktModules(): readonly string[] {
  return [...new Set(Object.keys(PROCESSOR_POINTS).flatMap((name) => entityTable().byName.get(name)?.modules ?? []))];
}

/** Said of a blueprint with processors while the game data lacks the mod: once, in the report of its import. */
export const COMPAKT_NEEDS_MOD = "The blueprint holds compakt circuits, which can be opened only with the game data of a game that has the mod Compakt circuits.";

/** What the game calls a kind of processor ("Compact processor"); its prototype name without the game data of the mod. */
export function processorKind(name: string): string {
  return entityTable().byName.get(name)?.displayName ?? name;
}

/** A processor as a line names it: its label, or what kind of processor it is when it has none. Bounded: a label is any text. */
export function processorTitle(entry: Pick<CompaktEntry, "name" | "label">): string {
  return clip(entry.label?.trim() ?? "") || processorKind(entry.name);
}

/** One line of the list of a blueprint book or of a kept blueprint: an item of the book, in the order and the nesting of the book, or a compakt circuit of a blueprint. */
export interface BookRow {
  /** What an import of this item selects; for a compakt circuit the path of the blueprint it is in. `[]` for a blueprint that is the root. */
  readonly path: readonly number[];
  /**
   * For a compakt circuit: from the blueprint at `path` inwards, the positions of the processors in the entity lists
   * (`CompaktPath.processors`). Absent for every other row.
   */
  readonly processors?: readonly number[];
  /** A compakt circuit that can be read: an export of the circuit can be written into its processor. Absent for every other row. */
  readonly writable?: boolean;
  /** 0 for an item of the book itself, 1 for an item of a book inside it or a compakt circuit of a blueprint, and so on. */
  readonly depth: number;
  readonly kind: BlueprintItemKind | "circuit";
  /** The label of the item, or what it is when it has none. */
  readonly label: string;
  /** "12 entities, 4 known to the editor" for a blueprint; what the item is otherwise. */
  readonly detail: string;
  /** A blueprint with at least one entity the editor knows; a compakt circuit that can be read and has an entity. */
  readonly importable: boolean;
  /** A blueprint: an export of the circuit into the book can take its place. */
  readonly replaceable: boolean;
  /** A book: an export of the circuit into the book can be added at its end. */
  readonly addable: boolean;
  /**
   * What an export over this blueprint destroys, because the editor does not hold it and so cannot write it back: the entities
   * the editor does not know, and the tiles. Both 0 for an item that is no blueprint.
   */
  readonly lost: { readonly entities: number; readonly tiles: number };
}

const ITEM_NAMES: Readonly<Record<BookRow["kind"], string>> = {
  circuit: "Compakt circuit",
  blueprint: "Blueprint",
  book: "Blueprint book",
  "deconstruction-planner": "Deconstruction planner",
  "upgrade-planner": "Upgrade planner",
  unknown: "Unknown item",
};

/** The label of an item as a dialog shows it: bounded, and words for an item without one. */
export function itemLabel(kind: BookRow["kind"], label: string): string {
  return clip(label.trim()) || `${ITEM_NAMES[kind]} without a label`;
}

const NOTHING_LOST = { entities: 0, tiles: 0 } as const;

function itemRow({ path, kind, label, entities, known, tiles }: BookEntry): BookRow {
  const detail = kind !== "blueprint" ? `${ITEM_NAMES[kind]}${kind === "book" ? "" : ", cannot be imported"}` : entities === 0 ? "No entities" : `${count(entities, "entity", "entities")}, ${known === 0 ? "none" : known} known to the editor`;
  const blueprint = kind === "blueprint";
  const lost = blueprint ? { entities: entities - known, tiles } : NOTHING_LOST;
  // A blueprint that is the root is in no book: nothing takes its place there.
  return { path, depth: Math.max(0, path.length - 1), kind, label: itemLabel(kind, label), detail, importable: blueprint && known > 0, replaceable: blueprint && path.length > 0, addable: kind === "book", lost };
}

/**
 * A compakt circuit as a row under its blueprint: the label of its processor (the kind of processor without one), then the kind
 * when the label stands first, the model it names, the entities of the circuit or why it cannot be read, and where the processor
 * stands in its blueprint, which tells two without a label apart.
 */
function circuitRow(entry: CompaktEntry, depth: number): BookRow {
  const { path, name, label, model, entities, position, problem } = entry;
  const detail = [
    label?.trim() ? processorKind(name) : ITEM_NAMES.circuit,
    ...(model !== undefined ? [`model "${clip(model)}"`] : []),
    problem ? `cannot be opened: ${sentence(problem.message).slice(0, -1)}` : entities === 0 ? "no entities" : count(entities, "entity", "entities"),
    ...(position && !problem ? [`at (${position.x}, ${position.y})`] : []),
  ].join(", ");
  return { path: path.item, processors: path.processors, writable: !problem, depth: depth + path.processors.length, kind: "circuit", label: processorTitle(entry), detail, importable: !problem && entities > 0, replaceable: false, addable: false, lost: NOTHING_LOST };
}

/**
 * The items of a book as rows, each blueprint followed by its compakt circuits (`circuits`, as `listCompaktCircuits` gives them:
 * in the order of the entities, a nested one after its processor). All of them: a list shows the first `BOOK_ROWS`.
 */
export function keptRows(entries: readonly BookEntry[], circuits: readonly CompaktEntry[] = []): BookRow[] {
  if (circuits.length === 0) return entries.map(itemRow);
  const byItem = new Map<string, CompaktEntry[]>();
  for (const circuit of circuits) {
    const key = circuit.path.item.join(".");
    byItem.set(key, [...(byItem.get(key) ?? []), circuit]);
  }
  return entries.flatMap((entry) => {
    const row = itemRow(entry);
    return [row, ...(entry.kind === "blueprint" ? (byItem.get(entry.path.join(".")) ?? []).map((circuit) => circuitRow(circuit, row.depth)) : [])];
  });
}

/** The first `BOOK_ROWS` items of a book as rows. */
export function bookRows(entries: readonly BookEntry[], circuits: readonly CompaktEntry[] = []): BookRow[] {
  return keptRows(entries, circuits).slice(0, BOOK_ROWS);
}

/** A blueprint that is the root of a string as the one entry of a list: what a book has for each of its blueprints, with the path `[]`. */
export function rootEntry(data: unknown): BookEntry | undefined {
  const inspection = inspectBlueprint(data);
  if (inspection.kind !== "blueprint") return undefined;
  const { label, entities, known } = inspection;
  const tiles = itemOf(data).body.tiles;
  return { path: [], kind: "blueprint", label, entities, known, tiles: Array.isArray(tiles) ? tiles.length : 0 };
}

/** That a book has more items than the rows that are listed. */
export function unlistedNote(unlisted: number): string {
  return `The book has ${count(unlisted, "more item")}, which ${unlisted === 1 ? "is" : "are"} not listed.`;
}

/** A blueprint as the editor takes it: the circuit of its known entities as source, and what there is to say about the rest. */
export interface ImportedBlueprint {
  /** The name of the project it opens as: its label, or `IMPORTED_PROJECT_NAME`. */
  readonly name: string;
  readonly source: string;
  /** How many entities the circuit has, and how many the blueprint had. */
  readonly entities: number;
  readonly total: number;
  /** The modules of the project it opens as; those of the empty project when absent. */
  readonly modules?: readonly string[];
  readonly report: ImportReportView | null;
  /**
   * For a blueprint of a book: the book, which the project it opens as holds, with this blueprint as the origin of its circuit.
   * For a blueprint that holds compakt circuits, and for one of those circuits: the blueprint or book, with the circuit as the origin.
   */
  readonly book?: ProjectBook;
}

/** A blueprint book as the project it opens as without a circuit: the empty project that holds the book. */
export interface ImportedBook {
  /** The name of that project: the label of the book, or `IMPORTED_BOOK_NAME`. */
  readonly name: string;
  /** The book as a project keeps it, without an origin. */
  readonly book: ProjectBook;
}

export type BlueprintReading =
  | { readonly kind: "blueprint"; readonly blueprint: ImportedBlueprint }
  /**
   * A blueprint book: `rows` are its items, of which the user chooses one; `unlisted` counts the items beyond `BOOK_ROWS`. `rows`
   * is empty for a book without items. `book` is the whole book, whichever book inside it was selected: it opens as a project
   * without a circuit (`openBook`), which is all there is to open when no row is `importable`. `item` says what the text holds:
   * a book, or a single blueprint with compakt circuits, whose rows are the blueprint itself (path `[]`) and its circuits.
   */
  | { readonly kind: "book"; readonly item: KeptItemKind; readonly message: string; readonly rows: readonly BookRow[]; readonly unlisted: number; readonly book: ImportedBook }
  | { readonly kind: "error"; readonly message: string };

/** A project name from the label of a blueprint, which is any text: one line, of bounded length, never empty (`fallback` for a label that leaves nothing). */
export function importedProjectName(label: string, fallback = IMPORTED_PROJECT_NAME): string {
  // Control characters and line breaks are not part of a project name (the main process refuses them).
  const cleaned = label.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, PROJECT_NAME_LIMIT).trim();
  return cleaned === "" ? fallback : cleaned;
}

/** The positions of a path that the project file takes as an origin: whole numbers up to the last slot the game counts. Checked by the main process (`LIMITS.bookOriginIndex`). */
export const ORIGIN_POSITION_LIMIT = 65_535;

/** `path` as the origin a project keeps, or undefined for one a project file does not take: no path at all, or a position beyond what the game counts. */
export function originOf(path: readonly number[] | undefined): readonly number[] | undefined {
  return path && path.length > 0 && path.every((position) => position <= ORIGIN_POSITION_LIMIT) ? [...path] : undefined;
}

/** The processors of an origin that the project file takes (`LIMITS.compaktOriginDepth`, `LIMITS.compaktOriginIndex` of the main process), or undefined for none. */
export const ORIGIN_PROCESSOR_DEPTH = 16;
export const ORIGIN_PROCESSOR_LIMIT = 16_777_215;
export function originProcessors(processors: readonly number[] | undefined): readonly number[] | undefined {
  const taken = processors && processors.length > 0 && processors.length <= ORIGIN_PROCESSOR_DEPTH && processors.every((position) => Number.isInteger(position) && position >= 0 && position <= ORIGIN_PROCESSOR_LIMIT);
  return taken ? [...processors] : undefined;
}

export type BlueprintDataReading =
  | { readonly kind: "blueprint"; readonly blueprint: ImportedBlueprint }
  /** The item is a book: its items, the books inside it followed by theirs. */
  | { readonly kind: "items"; readonly message: string; readonly entries: readonly BookEntry[] }
  | { readonly kind: "error"; readonly message: string };

/** Which modules the source of an imported circuit needs; `also` are modules it needs on whatever the source uses. */
export type ModulesOf = (source: string, also?: readonly string[]) => ImportModules;

/** Whether the blueprint at `select` of decoded data has a processor of the mod among its entities. Looks at names only. */
function holdsProcessor(data: unknown, select: readonly number[] | undefined): boolean {
  const item = itemsAlong(data, select ?? [])?.at(-1);
  const entities = item?.kind === "blueprint" ? item.body.entities : undefined;
  return Array.isArray(entities) && entities.some((entity: unknown) => typeof entity === "object" && entity !== null && isProcessorName((entity as { name?: unknown }).name));
}

/**
 * What the decoded data of a blueprint string holds at `select` (the root without it): `readBlueprint` after the decoding, and
 * what a blueprint of a book that a project holds is read with. `hadOff` is how the report puts why modules were off. With
 * `processors` it is the compakt circuit inside those processors of the blueprint at `select` (`CompaktPath`), which needs the
 * game data of the mod and has the mod switched on.
 */
export function readBlueprintData(data: unknown, instruments: readonly SpeakerInstrument[], select?: readonly number[], modulesOf?: ModulesOf, hadOff?: string, processors?: readonly number[]): BlueprintDataReading {
  const inside = processors !== undefined && processors.length > 0;
  let label: string | undefined;
  if (inside) {
    if (!compaktAvailable()) return { kind: "error", message: COMPAKT_NEEDS_MOD };
    const inner = readCompaktCircuit(data, { item: select ?? [], processors });
    if (!inner.ok) return { kind: "error", message: sentence(inner.message) };
    const tags = inner.processor.tags as { label?: unknown } | undefined;
    label = typeof tags?.label === "string" ? tags.label : undefined;
    data = inner.data;
    select = undefined;
  }
  const result = importBlueprint(data, { instruments, ...IMPORT_SCALE, select });
  if (!result.ok) return result.code === "book" ? { kind: "items", message: sentence(result.message), entries: result.book ?? [] } : { kind: "error", message: sentence(result.message) };
  const { circuit, report } = result;
  const total = report.entities + report.dropped.reduce((sum, entry) => sum + entry.count, 0);
  // Said only where nothing else can be done about it: with the mod's game data the circuits are on offer instead.
  const needsMod = !inside && !compaktAvailable() && holdsProcessor(data, select);
  if (circuit.entities.length === 0) {
    const names = report.dropped.slice(0, 5).map((entry) => clip(entry.name)).join(", ");
    const what = inside ? "compakt circuit" : "blueprint";
    const message = total === 0 ? `This ${what} has no entities.` : `The editor knows none of the ${count(total, "entity", "entities")} of this ${what} (${names}${report.dropped.length > 5 ? ", ..." : ""}), so there is nothing to import.`;
    return { kind: "error", message: needsMod ? `${message} ${COMPAKT_NEEDS_MOD}` : message };
  }
  const source = printCircuit(circuit);
  const needed = modulesOf?.(source, inside ? compaktModules() : undefined);
  const name = inside ? importedProjectName(circuit.name, importedProjectName(label ?? "", IMPORTED_CIRCUIT_NAME)) : importedProjectName(circuit.name);
  // What a processor keeps of its circuit when the circuit is written back (`keep` of `replaceCompaktCircuit`) is not lost.
  const carried: readonly string[] = CARRIED_BLUEPRINT_FIELDS;
  const said = inside ? { ...report, ignored: report.ignored.filter((field) => !carried.includes(field)) } : report;
  const blueprint: ImportedBlueprint = { name, source, entities: circuit.entities.length, total, ...(needed && { modules: needed.modules }), report: importReport(said, needed?.switchedOn, hadOff, needsMod ? [COMPAKT_NEEDS_MOD] : []) };
  return { kind: "blueprint", blueprint };
}

/**
 * What a text holds: a blueprint string or the plain JSON of one, pasted or read from a file. The text is untrusted; the importer
 * bounds its size and never throws. `select` names a blueprint of a book (`BookRow.path`). A blueprint without an entity the editor
 * knows is an error: there is nothing to open. `modulesOf` says which modules the source of the circuit needs (the session knows
 * the catalog); without it the project gets those of the empty project. A blueprint of a book comes with the book, as the string
 * a project keeps (`canonicalBlueprintString`), and so does the list of a book.
 *
 * With the game data of the mod, a blueprint that holds compakt circuits is a list as well when nothing is selected: the
 * blueprint itself (the path `[]`) and its circuits. Whichever is opened, the project keeps the blueprint. `processors` names a
 * compakt circuit of the blueprint at `select`, in a book or not.
 */
export function readBlueprint(text: string, instruments: readonly SpeakerInstrument[], select?: readonly number[], modulesOf?: ModulesOf, processors?: readonly number[]): BlueprintReading {
  const canonical = canonicalBlueprintString(text);
  if (!canonical.ok) return { kind: "error", message: sentence(canonical.message) };
  const root = itemOf(canonical.data);
  const circuits = compaktAvailable() && root.kind !== "unknown" ? listCompaktCircuits(canonical.data) : [];
  const rootLabel = typeof root.body.label === "string" ? root.body.label : "";
  if (root.kind === "blueprint" && circuits.length > 0 && select === undefined) {
    const rows = keptRows([rootEntry(canonical.data)!], circuits);
    const message = `This blueprint holds ${count(circuits.length, "compakt circuit")}. Choose the blueprint itself or the circuit inside one of its processors.`;
    return { kind: "book", item: "blueprint", message, rows: rows.slice(0, BOOK_ROWS), unlisted: Math.max(0, rows.length - BOOK_ROWS), book: { name: importedProjectName(rootLabel), book: { string: canonical.string, kind: "blueprint" } } };
  }
  const reading = readBlueprintData(canonical.data, instruments, select, modulesOf, undefined, processors);
  const inside = originProcessors(processors);
  // Only a book has items, and only in a book does a path lead to a blueprint. A single blueprint is kept for its compakt circuits alone.
  if (root.kind !== "book") {
    if (reading.kind === "items") return { kind: "error", message: reading.message };
    return reading.kind === "blueprint" && circuits.length > 0 ? { kind: "blueprint", blueprint: { ...reading.blueprint, book: { string: canonical.string, kind: "blueprint", ...(inside && { processors: inside }) } } } : reading;
  }
  const book: ProjectBook = { string: canonical.string };
  if (reading.kind === "items") {
    const rows = keptRows(reading.entries, circuits);
    return { kind: "book", item: "book", message: reading.message, rows: rows.slice(0, BOOK_ROWS), unlisted: Math.max(0, rows.length - BOOK_ROWS), book: { name: importedProjectName(rootLabel, IMPORTED_BOOK_NAME), book } };
  }
  const origin = originOf(select);
  return reading.kind === "blueprint" ? { kind: "blueprint", blueprint: { ...reading.blueprint, book: { ...book, ...(origin && { origin }), ...(origin && inside && { processors: inside }) } } } : reading;
}

/**
 * The project an imported blueprint opens as: the empty project with the name of the blueprint, its circuit, the modules that
 * needs, and the book it is of when it is of one. Without a `source` (a book that opens without a circuit) the circuit is that
 * of the empty project. It has no file.
 */
export function importedProject(empty: ProjectData, imported: Pick<ImportedBlueprint, "name" | "modules" | "book"> & { readonly source?: string }): LoadedProject {
  const fileName = empty.manifest.circuits[0] ?? DEFAULT_FILE_NAME;
  const modules = imported.modules ? [...imported.modules] : empty.manifest.modules;
  const source = imported.source ?? empty.files.find((file) => file.name === fileName)?.source ?? "";
  return { path: null, data: { manifest: { ...empty.manifest, name: imported.name, modules, circuits: [fileName] }, files: [{ name: fileName, source }], ...(imported.book && { book: imported.book }) } };
}

// Export

export interface BlueprintProblem {
  /** `invalid-source`: the source has errors, so there is no circuit to export. */
  readonly code: ExportProblemCode | "invalid-source";
  readonly message: string;
  /** Names of the entities it is about. */
  readonly entities: readonly string[];
}

export type BlueprintExport =
  | {
      readonly ok: true;
      readonly string: string;
      /** The version of the game the blueprint says it is from: "2.1.24". */
      readonly gameVersion: string;
      readonly warnings: readonly string[];
    }
  | { readonly ok: false; readonly problems: readonly BlueprintProblem[] };

/** The version an exported blueprint is written for, as the game shows versions. */
export function exportGameVersion(): string {
  const { major, minor, patch } = unpackVersion(EXPORT_VERSION);
  return `${major}.${minor}.${patch}`;
}

export const INVALID_SOURCE_PROBLEM: BlueprintProblem = { code: "invalid-source", entities: [], message: "The source has errors. A blueprint is made from the circuit, so fix them first." };

/** The blueprint of a circuit as the object the game's format has for it, which is what a blueprint book takes as an item, with its string. */
export type CircuitBlueprint =
  | { readonly ok: true; readonly blueprint: Blueprint; readonly string: string; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly problems: readonly BlueprintProblem[] };

/** The blueprint of a circuit, or everything that is in the way of one. */
export function circuitBlueprint(circuit: Circuit, instruments: readonly SpeakerInstrument[]): CircuitBlueprint {
  const result = exportBlueprint(circuit, { instruments });
  if (!result.ok) return { ok: false, problems: result.problems.map(({ code, message, entities }) => ({ code, entities, message: sentence(message) })) };
  return { ok: true, blueprint: result.data.blueprint, string: result.string, warnings: result.warnings.map((warning) => sentence(warning.message)) };
}

/** The blueprint string of a circuit, or everything that is in the way of one. */
export function exportCircuit(circuit: Circuit, instruments: readonly SpeakerInstrument[]): BlueprintExport {
  const result = circuitBlueprint(circuit, instruments);
  return result.ok ? { ok: true, string: result.string, gameVersion: exportGameVersion(), warnings: result.warnings } : result;
}

/** The entities of the problems that the blueprint board is the place to solve: those without a `tile`. */
export function unplacedEntities(problems: readonly BlueprintProblem[]): readonly string[] {
  return problems.filter((problem) => problem.code === "no-tile").flatMap((problem) => problem.entities);
}
