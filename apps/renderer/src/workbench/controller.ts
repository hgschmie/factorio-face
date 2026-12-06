// The seam between the workbench views and the session that owns the document.
//
// Views render `WorkbenchState` and call `WorkbenchCommands`; they hold no document logic. The implementation is
// `ProjectSession` (session/projectSession.ts).
import type { EditorState, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { CompaktPath } from "@face/blueprints";
import type { PickerGroup, SpeakerInstrumentInfo } from "@face/catalog";
import { canRotate, DEFAULT_FACING, facingOf, type Circuit, type Direction, type Entity, type EntityId, type Point, type PrototypeName, type SignalId, type Wire, type WireColor } from "@face/model";
import type { BlueprintFileText, HiddenModuleItems } from "../../../desktop/src/ipc.ts";
import { flipped, rotated, type FlipAxis, type RotationTurn } from "../entities/facing.ts";
import type { EntityRegistry } from "../entities/registry.ts";
import type { BlueprintExport, BlueprintReading, ImportedBlueprint, ImportedBook } from "../session/blueprints.ts";
import type { BookChoice, BookExport, BookResult, BookStringExport, BookTarget, BookView, ProcessorExport, ProcessorPreview } from "../session/book.ts";

export const WORKBENCH_MODES = ["circuit", "source", "split"] as const;
export type WorkbenchMode = (typeof WORKBENCH_MODES)[number];

/**
 * How the canvas shows the circuit: `edit` is the free canvas of cards at their `at` position, `blueprint` the tile board on
 * which entities take the space they take in the game, at their `tile`.
 */
export const DISPLAY_MODES = ["edit", "blueprint"] as const;
export type DisplayMode = (typeof DISPLAY_MODES)[number];

/** What can be done to the layout in a display mode. The views read it; the session uses it to refuse tools. */
export interface DisplayCapabilities {
  /** Dragging entities and moving the selection with the arrow keys. */
  readonly move: boolean;
  /** The building blocks of the palette. */
  readonly place: boolean;
  /** The wire tools. */
  readonly wire: boolean;
  /** Paste and duplicate. */
  readonly paste: boolean;
  /** The rotation and flip keys and their items of the context menu. */
  readonly rotate: boolean;
  /**
   * Positions are tiles: moves and new entities write `tile` instead of `at`, a turn has to find its tiles free, and the
   * controls that give entities a tile and take it away are shown.
   */
  readonly tiles: boolean;
}

/**
 * The one place that says what a mode allows. On the board everything works on tiles (the rules are in canvas/board.ts). A
 * paste or a duplicate there gives copies without a `tile`: they stand at a derived place until they are dragged or snapped.
 */
export const DISPLAY_CAPABILITIES: Readonly<Record<DisplayMode, DisplayCapabilities>> = {
  edit: { move: true, place: true, wire: true, paste: true, rotate: true, tiles: false },
  blueprint: { move: true, place: true, wire: true, paste: true, rotate: true, tiles: true },
};

/** True when the display mode offers the tool; the select tool always is. */
export function toolAllowed(tool: Tool, displayMode: DisplayMode): boolean {
  return tool.type === "select" || DISPLAY_CAPABILITIES[displayMode][tool.type];
}

/**
 * The active canvas tool. A place tool says which entity of the game it places (an `EntityShape`) and holds the direction the
 * new entity will face: east until the tool is turned.
 */
export type PlaceTool = { readonly type: "place"; readonly prototype: PrototypeName; readonly facing?: Direction };
export type Tool = { readonly type: "select" } | PlaceTool | { readonly type: "wire"; readonly color: WireColor };

export const SELECT_TOOL: Tool = { type: "select" };

/** True for the same tool of the palette: the same entity to place, whatever direction the tool was turned to. */
export function sameTool(a: Tool, b: Tool): boolean {
  if (a.type === "place" && b.type === "place") return a.prototype === b.prototype;
  if (a.type === "wire" && b.type === "wire") return a.color === b.color;
  return a.type === b.type;
}

/**
 * The direction an entity placed with `tool` faces: one the game builds its prototype in (`facingOf`). East for an entity that
 * cannot rotate (a lamp, a chest), whatever the tool says; north or east for one of two directions (the storage tank).
 */
export function placeFacing(tool: Tool): Direction {
  return tool.type === "place" ? facingOf({ prototype: tool.prototype, placement: { direction: tool.facing ?? DEFAULT_FACING } }) : DEFAULT_FACING;
}

/**
 * A place tool a quarter turn on. An entity of two directions has the other one of its two after either turn. Undefined for a
 * tool that places nothing or something that cannot rotate (a lamp).
 */
export function turnedTool(tool: Tool, turn: RotationTurn): Tool | undefined {
  if (tool.type !== "place" || !canRotate(tool)) return undefined;
  const turned: Tool = { ...tool, facing: rotated(placeFacing(tool), turn) };
  return { ...turned, facing: placeFacing(turned) };
}

/** A place tool mirrored: what it places faces the flipped way. Undefined for a tool that places nothing or something that cannot rotate. */
export function flippedTool(tool: Tool, axis: FlipAxis): Tool | undefined {
  if (tool.type !== "place" || !canRotate(tool)) return undefined;
  const mirrored: Tool = { ...tool, facing: flipped(placeFacing(tool), axis) };
  return { ...mirrored, facing: placeFacing(mirrored) };
}

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface Diagnostic {
  /** Source offsets, in UTF-16 code units. */
  readonly from: number;
  readonly to: number;
  /** One-based line of `from`. */
  readonly line: number;
  readonly severity: DiagnosticSeverity;
  /** Stable machine-readable code. */
  readonly code: string;
  readonly message: string;
}

/** Lexical token for source highlighting; `kind` is mapped to a CSS class by the editor (editor/tokenHighlight.ts). */
export interface SourceToken {
  readonly kind: string;
  readonly from: number;
  readonly to: number;
}
export type Tokenizer = (source: string) => readonly SourceToken[];

export interface EntityMove {
  readonly id: EntityId;
  /** New top-left position in canvas units. */
  readonly position: Point;
}

export interface EntityTile {
  readonly id: EntityId;
  /** The center of the entity in tiles, as the `tile` clause holds it. */
  readonly tile: Point;
}

export interface ProjectView {
  readonly name: string;
  /** Absolute path of the project file; null until the project was saved for the first time. */
  readonly path: string | null;
  /** Name of the circuit file shown in the editor. */
  readonly fileName: string;
  /** True while the source, the project settings or the blueprint book (its string, or the item the circuit came from) differ from what is on disk. */
  readonly dirty: boolean;
  /** The longest a circuit wire may be, in tiles: a project setting. Longer wires between placed entities are flagged, never refused. */
  readonly wireReach: number;
  /**
   * Counts loaded projects, and circuits taken from the blueprint book of the project (`chooseFromBook`). Views drop what they
   * remember about the previous circuit (the camera) when it changes.
   */
  readonly epoch: number;
  /** The game the project was made with, when its file has a record of it: "Factorio 2.1.24 with some-mod 1.2.3". */
  readonly madeWith: string | null;
  /** What that game had that the data in use lacks or has differently; null when nothing differs or there is no record. */
  readonly modsNotice: string | null;
  /** The data in use was read from the user's game: its mods are in the module list. */
  readonly gameData: boolean;
  /** The modules the source uses a signal or an entity of although they are switched off, by name in the order of the list; `enableUsedModules` switches them on. */
  readonly modulesOff: readonly string[];
}

/** One row of the simulation dock's trace area: one signal on the output of one entity, the state of a lamp or a speaker, or one circuit condition of a generic entity. */
export interface SignalTrace {
  readonly id: string;
  /** Plain-text label, `<entity> <signal>`. */
  readonly label: string;
  readonly entity: EntityId;
  readonly entityName: string;
  /** The traced output signal; absent for lamps, speakers and for entities that have not emitted anything. */
  readonly signal?: SignalId;
  /** Lamps only: the state at the current tick. */
  readonly lamp?: { readonly lit: boolean; readonly color?: string };
  /** Speakers only: whether it plays at the current tick. */
  readonly speaker?: { readonly playing: boolean };
  /** One circuit condition of a generic entity: what it decides (`condition` for the one that enables the entity, else its word of the language: `harvest`) and whether it holds at the current tick; `holds` is absent while the entity has no wire. */
  readonly condition?: { readonly what: string; readonly holds?: boolean };
  /** Values for the most recent ticks, oldest first; at most `SimulationView.historyLength` entries. Lamps trace 1 while lit, speakers while playing, conditions while they hold. */
  readonly values: readonly number[];
  /** Formatted value at the current tick. */
  readonly current: string;
  /** What the entity reads at the current tick, summed per wire color; shown on hover. */
  readonly inputs: string;
}

/** A signal value shown on a card. The engine's snapshot entries are passed through as they are. */
export interface StatusSignal {
  readonly signal: SignalId;
  readonly value: number;
}

/** What an entity reads on the network of one wire color. */
export interface StatusInput {
  /** False when no wire of the color is attached to the input terminal. */
  readonly wired: boolean;
  /** All signals on the network, in signal order. */
  readonly signals: readonly StatusSignal[];
}

/** What a speaker does at one tick, for its card: the sound it would start to play, by the names of the game data. */
export interface SpeakerStatus {
  readonly playing: boolean;
  /** While playing, where the names are known. */
  readonly instrument?: string;
  readonly note?: string;
  /** While playing: the volume in percent. */
  readonly volume?: number;
  /** While playing: an alert is shown. */
  readonly alert?: boolean;
}

/** One circuit condition of a generic entity at one tick. */
export interface ConditionStatus {
  /** The key of its setting: `when`, `harvest-when`. */
  readonly key: string;
  /** What it decides, in the word of the language: `harvest`, `input-left`. Absent for the condition that enables the entity. */
  readonly role?: string;
  readonly holds: boolean;
}

/** Per-entity runtime annotation drawn on its card: one row per wire color it reads, one for the output or the state of a lamp or a speaker. */
export interface EntityStatus {
  /**
   * The output or the state as plain text, for example `A 5, B 10 +3`, `no output`, `lit #ff0000`, `playing piano F#3` or `silent`.
   * Empty for an entity that neither emits nor has a state (a pole, a chest); for a generic entity with circuit conditions and a wire what
   * each of them says: `enabled`, `disabled`, `enabled, harvest disabled` (`conditionsText`).
   */
  readonly label: string;
  /** Highlights the card: a lit lamp, a speaker that plays. */
  readonly active: boolean;
  /** What the entity reads, or for a pole what is on the networks it joins. Absent for entities that read nothing (constant combinators). */
  readonly input?: { readonly red: StatusInput; readonly green: StatusInput };
  /** All emitted signals, in signal order; the same on both wire colors. Absent for an entity that emits nothing (a lamp, a speaker, a pole). */
  readonly output?: readonly StatusSignal[];
  /** Lamps only; `color` is the `#rrggbb` of the light while lit with a color. */
  readonly lamp?: { readonly lit: boolean; readonly color?: string };
  /** Speakers only. */
  readonly speaker?: SpeakerStatus;
  /** Generic entities with a circuit condition and a wire only: every such condition, in the order of the settings. */
  readonly conditions?: readonly ConditionStatus[];
  /** Of those, the condition that enables the entity: whether it holds. Absent without that condition. */
  readonly enabled?: boolean;
}

export interface SimulationView {
  /** False while the circuit cannot be simulated (for example because the source has errors). */
  readonly available: boolean;
  readonly running: boolean;
  readonly tick: number;
  /** Ticks per second while running. */
  readonly speed: number;
  readonly speedOptions: readonly number[];
  readonly historyLength: number;
  readonly traces: readonly SignalTrace[];
  readonly entityStatus: ReadonlyMap<EntityId, EntityStatus>;
  /** Optional message shown in the dock, for example why no data is available. */
  readonly notice?: string;
}

export type SignalStatus = "known" | "unknown" | "disabled";

/** What the catalog knows about a signal for the project's enabled modules. */
export interface SignalInfo {
  readonly status: SignalStatus;
  /** English display name; absent for signals the catalog does not contain. */
  readonly displayName?: string;
  /** Icon id below the catalog icon root, without extension, for example `item/iron-plate`. */
  readonly icon?: string;
  /** For a disabled signal: the titles of the modules it is of that are switched off. None when another module removes it. */
  readonly switchedOff?: readonly string[];
}

export interface QualityOption {
  readonly name: string;
  readonly displayName: string;
  readonly icon: string;
  readonly color: string;
}

/** A module the project switches, shown as a signal group in the project settings: one of the game's own, or a mod of the game the data was read from. */
export interface ModuleView {
  readonly name: string;
  /** What the game calls it. Of a mod this is the mod's own text: bounded by the data, and shown as text. */
  readonly title: string;
  readonly version: string;
  /** One of the game's own modules; they come first. */
  readonly game: boolean;
  readonly enabled: boolean;
  /** False for `base`, which is always on. */
  readonly canDisable: boolean;
  /** Modules that are switched on together with this one. */
  readonly enables: readonly string[];
  /** Enabled modules that are switched off together with this one. */
  readonly disables: readonly string[];
  /** Hard dependencies that are not enabled; non-empty only for a hand-edited project file. */
  readonly missing: readonly string[];
  /** Number of selectable signals that are there only with the module: its own, and what another module makes of its items or fluids (a recipe, a barrel), which counts for both. */
  readonly signalCount: number;
  /** Number of entities it adds to the selector. */
  readonly entityCount: number;
  /** It has signals or entities the user can hide (`CatalogView.items`): its row has the button for that. */
  readonly hasItems: boolean;
}

/** A signal or an entity of a module that the user can hide: one row of the lists in the dialog of the module. */
export interface ModuleItem {
  /** What the settings store for it: a signal as `kind:name`, an entity by the name of its prototype. Also what it is called in a source. */
  readonly key: string;
  /** Its name in the game. Of a mod this is the mod's own text. */
  readonly label: string;
  /** A signal: its catalog icon id. An entity is drawn by its prototype. */
  readonly icon?: string;
}

/** What a module has to hide, each list in the order the picker and the selector have it. */
export interface ModuleItems {
  readonly signals: readonly ModuleItem[];
  readonly entities: readonly ModuleItem[];
}

/** A signal the picker does not offer although a search of it may name it, and why not. */
export interface NotOfferedSignal {
  /** `kind:name`, as a source has it. */
  readonly key: string;
  /** Its internal name and its name in the game: what the search of the picker goes by. */
  readonly name: string;
  readonly displayName: string;
  /** The titles of the modules it needs that are switched off in the project, in the signal's order. None for a signal of modules that are on: the user hid it. */
  readonly switchedOff: readonly string[];
}

/** Catalog data for the project's enabled modules. A new object whenever the module set changes, and whenever the user hides or shows a signal or an entity. */
export interface CatalogView {
  readonly gameVersion: string;
  /** The modules the project switches, the game's own first: with data read from a game also its mods that add a signal or a wired entity. */
  readonly modules: readonly ModuleView[];
  /** Module names in the project file that the catalog does not know; kept on save. */
  readonly unknownModules: readonly string[];
  /** How many mods of the game add neither a signal nor a wired entity: they are not in `modules` and nothing switches them. */
  readonly otherMods: number;
  /** Selectable qualities, lowest first; empty unless the quality module is enabled. */
  readonly qualities: readonly QualityOption[];
  /** The instruments of the programmable speaker with their notes, in the game's order, with their names in the game. */
  readonly speakerInstruments: readonly SpeakerInstrumentInfo[];
  /** The signal picker for the enabled modules in game order, wildcards included, without the signals the user hid. Built on first use. */
  picker(): readonly PickerGroup[];
  /**
   * What `picker()` leaves out of the signals the game offers: those of modules that are switched off and that the project can switch on, and, of the modules
   * that are on, those the user hid. No wildcard and nothing the game hides. Built on first use.
   */
  notOffered(): readonly NotOfferedSignal[];
  /** The entity selector for the enabled modules: what can be placed, in the game's groups and order. Built on first use. */
  entities(): EntityRegistry;
  /** What the dialog of a module lists, hidden or not: its signals and entities as they would be offered with the module on. Built on first use. */
  items(module: string): ModuleItems;
  /** What the settings of the application hold as hidden for a module, as stored: it may name what the data in use does not have. */
  hiddenOf(module: string): HiddenModuleItems;
  /** How many of `items(module)` are hidden. */
  hiddenCount(module: string): number;
  describe(signal: SignalId): SignalInfo;
  /** The warning of an entity of modules that are switched off, in the words the source has on its declaration; undefined for any other entity. */
  entityWarning(prototype: PrototypeName): string | undefined;
}

/** An inspector edit that the circuit language cannot express yet. It lives next to the document and is never written as it is. */
export interface InspectorDraft {
  /** The incomplete configuration the inspector shows in place of the entity. */
  readonly entity: Entity;
  /** Why it is not written yet. */
  readonly message: string;
}

/**
 * The editor state the session owns: document, history and selection exist whether or not an editor view is mounted.
 * A mounted view starts from `state`, sends its transactions to `apply` and is kept in sync through `attach`.
 */
export interface EditorBinding {
  readonly state: EditorState;
  apply(transactions: readonly Transaction[]): void;
  /** Registers the view that mirrors the state. Returns the function that detaches it. */
  attach(view: EditorView): () => void;
}

/** Everything the views render. A new object is produced for every change; unchanged parts keep their identity. */
export interface WorkbenchState {
  readonly project: ProjectView;
  /** The last valid circuit. While `editable` is false it may lag behind the source text. */
  readonly circuit: Circuit;
  /** False while the source has errors: the canvas stays visible but graphical edits are blocked. */
  readonly editable: boolean;
  readonly selection: readonly EntityId[];
  /** The selected wires as `wireKey`s. They exist in `circuit`; entities and wires can be selected together. */
  readonly wireSelection: readonly string[];
  readonly mode: WorkbenchMode;
  /** View state like `mode`: not part of the document, not undoable, `edit` for every project that is opened and `blueprint` for an imported blueprint. */
  readonly displayMode: DisplayMode;
  /** Always one the display mode offers (`toolAllowed`). */
  readonly tool: Tool;
  /** Full text of the circuit source shown in the editor. */
  readonly source: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly simulation: SimulationView;
  readonly catalog: CatalogView;
  /**
   * The blueprint book the project holds, or the single blueprint it keeps for its compakt circuits (`BookView.kind`); null
   * without one: its label, its items and compakt circuits as rows, the blueprint and the circuit the circuit of the project
   * came from, and what is wrong with it when it cannot be read. The same object while neither the kept item nor the origin changed.
   */
  readonly book: BookView | null;
  /** Pending inspector edit of the single selected entity, if any. */
  readonly draft: InspectorDraft | null;
  /**
   * A message to show to the user until dismissed. One about a refused edit also goes with the next change of the document,
   * and one about a refused turn of the selection when other entities are selected.
   */
  readonly error: string | null;
}

export interface UpdateOptions {
  /**
   * Edits that carry the same key and directly follow each other are merged into one undo step. The inspector passes one key
   * per text field focus, so typing a value is undone as a whole.
   */
  readonly coalesce?: string;
}

/**
 * Every way the views can change something. Commands never throw; failures surface as `WorkbenchState.error`.
 * Document commands are no-ops while `editable` is false. Identity of this object is stable across state changes.
 */
export interface WorkbenchCommands {
  // View state: never part of undo history.
  setMode(mode: WorkbenchMode): void;
  /** Switches the canvas between the edit canvas and the blueprint board. A tool the new mode does not offer gives way to the select tool. */
  setDisplayMode(displayMode: DisplayMode): void;
  /** A tool the display mode does not offer is refused. A place tool without `facing` faces east, also when the tool of that kind was turned before. */
  setTool(tool: Tool): void;
  /** Replaces the selection: these entities and these wires (`wireKey`s, none when omitted). What does not exist is left out. */
  select(ids: readonly EntityId[], wires?: readonly string[]): void;
  dismissError(): void;

  // Document edits: each call is one undoable step.
  /**
   * Adds an entity of the game prototype `prototype` with a generated unique name at `position` (top-left, canvas units), facing
   * `facing` (east when omitted; a lamp does not rotate).
   */
  placeEntity(prototype: PrototypeName, position: Point, facing?: Direction): void;
  moveEntities(moves: readonly EntityMove[]): void;
  /**
   * Turns each of the entities a quarter turn in place, as one step. The source then says `facing` for each of them, east included.
   * An entity that cannot rotate (a lamp) is left alone; the `tile` of one that has it follows the turn (`rotateTile`).
   * On the blueprint board a turn that would put one of them on a tile of another entity (`blockedTurn`) changes nothing and is reported.
   */
  rotateEntities(ids: readonly EntityId[], turn: RotationTurn): void;
  /** Makes the entities face `direction`, as one step, under the same rules. An entity that faces it already is left alone. */
  faceEntities(ids: readonly EntityId[], direction: Direction): void;
  /**
   * Mirrors the entities as a group, as the game flips a blueprint, as one step: they swap sides within the bounds of all of them
   * (`horizontal`: left and right, `vertical`: top and bottom) and each one that can turn faces the mirrored way (`flipped`).
   * On the edit canvas the cards are mirrored (`flipCards`). On the blueprint board the footprints of the entities with a `tile`
   * are (`flipTiles`); one without a `tile` is only turned. There a flip that would put one of them on a tile of an entity that
   * is not flipped with it changes nothing and is reported, like such a turn.
   */
  flipEntities(ids: readonly EntityId[], axis: FlipAxis): void;
  /**
   * Replaces the configuration of the entity with `next.id`. Name and position changes go through their own commands, and
   * which entity of the game it is stays what the source says: `next` of another prototype changes nothing.
   * A configuration the language cannot express yet is kept as `WorkbenchState.draft` and written once it becomes valid.
   */
  updateEntity(next: Entity, options?: UpdateOptions): void;
  discardDraft(): void;
  /** Renames the entity and every wire reference to it. Invalid or duplicate names are rejected with an error. */
  renameEntity(id: EntityId, name: string): void;
  /** Deletes the entities and every wire attached to them. */
  deleteEntities(ids: readonly EntityId[]): void;
  /** Deletes the selected entities with every wire attached to them, and the selected wires, as one step. */
  deleteSelection(): void;
  /**
   * The text a copy puts on the clipboard: the declarations of the entities and of the wires between them, in the circuit
   * language. Empty when none of the entities exists. It reads the circuit on show, so it also works while the source has errors.
   */
  copyEntities(ids: readonly EntityId[]): string;
  /**
   * Inserts the entities and wires that clipboard text declares and selects them. Taken names are replaced and `tile` is dropped.
   * With `corner` (canvas units of the edit canvas; ignored on the blueprint board, whose points are no edit positions) the
   * top-left corner of the group goes there, otherwise the group goes where it was copied from; either way it moves on until
   * no copy sits exactly on another entity. On the board the copies stand at a derived place, as every entity without a `tile`.
   * Text that is not a circuit fragment changes nothing and is reported.
   */
  pasteEntities(text: string, corner?: Point): void;
  /** Moves the selected entities by `delta` (canvas units) as one step. The selection stays; selected wires follow their entities. */
  nudgeSelection(delta: Point): void;

  // The blueprint board: the `tile` of entities. Each call is one undoable step; `at` is never touched. Rules: canvas/board.ts.
  /**
   * Puts the entities on the board, each with its center at `tile`; one without a `tile` gets one. Nothing happens when one of
   * them would stand on a tile of an entity that has a `tile` and is not among them (`blockedMoves`). A center that is off the
   * grid for its entity is refused and reported.
   */
  setTiles(tiles: readonly EntityTile[]): void;
  /** Moves the selected entities by `delta` whole tiles from where the board shows them, under the rule of `setTiles`. Those without a `tile` get one by it. */
  nudgeTiles(delta: Point): void;
  /** "Place here" and "Place all": gives each of the entities that has no `tile` the one of the place the board shows it at (`derivedTiles`). Without `ids`, all entities of the circuit. */
  placeHere(ids?: readonly EntityId[]): void;
  /** "Unplace": removes the `tile` of the entities, so they stand at a derived place again. */
  unplace(ids: readonly EntityId[]): void;
  /**
   * Adds an entity of the game prototype `prototype` that faces `facing` (east when omitted) with its center at `tile`. Its edit
   * position is the one the tile is derived from, moved on until it is not exactly that of another entity. Nothing happens when
   * a tile it would cover is taken (`canStandAt`).
   */
  placeEntityOnTile(prototype: PrototypeName, tile: Point, facing?: Direction): void;
  /**
   * Copies the selected entities and the wires between them into the circuit and selects the copies: what `copyEntities` and
   * `pasteEntities` without a corner do, as one step and without a clipboard. Nothing happens with no entity selected.
   */
  duplicateSelection(): void;
  /** Adding a wire that already exists (in either direction) is a no-op without an undo entry. */
  addWire(wire: Wire): void;
  removeWire(wire: Wire): void;
  /** The wire gesture, as in the game: connects the two terminals, or removes the wire of this color if they are already connected (in either direction). */
  toggleWire(wire: Wire): void;
  /** Replaces the source text as one edit (the differing part only). Typing in the editor goes through `EditorBinding`. */
  setSource(source: string): void;
  undo(): void;
  redo(): void;

  // Simulation: never creates document edits.
  run(): void;
  pause(): void;
  step(): void;
  resetSimulation(): void;
  setSpeed(ticksPerSecond: number): void;

  // Project settings: part of the project file, not of the undo history.
  /** Enables or disables a module together with the modules that depend on it or that it requires. */
  setModuleEnabled(name: string, enabled: boolean): void;
  /** Switches on the modules the source uses although they are off (`ProjectView.modulesOff`), each with what it requires, as one change. */
  enableUsedModules(): void;
  setProjectName(name: string): void;
  /** Sets the wire reach in tiles (0: unlimited) and measures the wires again. A value outside `WIRE_REACH_RANGE` is ignored. */
  setWireReach(wireReach: number): void;

  // Settings of the application: not part of a project and not of the undo history.
  /**
   * Hides these signals and entities of a module, in place of what was hidden of it, and stores that for every project on this
   * machine. The window stops offering them at once; nothing else about them changes.
   */
  setHiddenItems(items: HiddenModuleItems): void;

  // Project lifecycle. Replacing a project with unsaved changes asks the user first.
  newProject(): Promise<void>;
  openProject(): Promise<void>;
  loadProject(path: string): Promise<void>;
  /** Opens an example that ships with the app as an unsaved copy. `file` is its file name as the application menu names it. */
  openExample(file: string): Promise<void>;
  /** Resolves true when the project is on disk afterwards, false when saving failed or was cancelled. */
  save(): Promise<boolean>;
  saveAs(): Promise<boolean>;
  /**
   * Loads the window again, which is how other game data is applied: everything starts over with the data the main process has
   * for it, and the project that was open last comes back. Asks about unsaved changes first. Resolves false when the user
   * kept the window as it is or it could not be done; when it is done the window is gone before this resolves.
   */
  reloadWindow(): Promise<boolean>;

  // Blueprints of the game. An import never changes the open project: it opens a new one.
  /**
   * What a text holds, pasted or read from a file: a blueprint with the circuit the editor makes of it, the items of a blueprint
   * book (`select` then names one of them, by its `path`), or why it is neither. A blueprint of a book comes with the book
   * (`ImportedBlueprint.book`, the chosen item as its origin), and the list of a book with the book as a project of its own
   * (`book`, for `openBook`). It changes nothing.
   *
   * With the game data of the mod Compakt circuits, the rows of a book have the compakt circuits of each blueprint under it
   * (`BookRow.processors`), and a single blueprint that holds some is a list as well (`item: "blueprint"`): the blueprint
   * itself, with the path `[]`, and its circuits. `processors` names the circuit of a row; the blueprint that reading gives
   * comes with the book or blueprint it is of, which the project keeps, and switches the mod on. Without that game data a
   * blueprint with processors reads as any other, and its report says once that it holds compakt circuits.
   */
  readBlueprint(text: string, select?: readonly number[], processors?: readonly number[]): BlueprintReading;
  /**
   * Opens an imported blueprint as a new project on the blueprint board: without a file, so that Save asks for a location, and
   * with unsaved changes until then. A blueprint of a book brings the book along: the project holds it, with that blueprint as
   * the origin of its circuit. A single blueprint opens without a book. Resolves false when the user kept the current project
   * or it could not be opened.
   */
  openBlueprint(blueprint: ImportedBlueprint): Promise<boolean>;
  /**
   * Opens a blueprint book as a new project without a circuit: the empty project, named after the book, that holds the book and
   * has no origin. For a book of which the editor can import nothing (no row is `importable`), and for one whose blueprints the
   * user wants to choose from later. Otherwise like `openBlueprint`.
   */
  openBook(book: ImportedBook): Promise<boolean>;
  /** Shows the native file dialog and resolves with the text of the chosen file; undefined when the user cancelled or it could not be read. */
  chooseBlueprintFile(): Promise<BlueprintFileText | undefined>;
  /** The blueprint string of the circuit, or what is in the way of one. It changes nothing. */
  exportBlueprint(): BlueprintExport;
  /** Shows the native save dialog and writes the blueprint string there; the message on show then says where it went. Resolves false when nothing was written. */
  saveBlueprintFile(exported: BlueprintExport & { readonly ok: true }): Promise<boolean>;

  // The blueprint book of the project (`WorkbenchState.book`). The book is saved with the project and is no part of the undo
  // history; a change of it marks the project as changed. None of these commands sets `WorkbenchState.error` for a refusal:
  // what they return has the message, as a sentence, for the dialog that asked. Without a book they refuse with "The project
  // holds no blueprint book."; with a book that cannot be read (`BookView.problem`) they refuse with that problem, but for
  // `attachBook` and `removeBook`.
  /**
   * Makes the book a text holds (pasted, or read from a file by `chooseBlueprintFile`) the book of the project, in place of the
   * one it has, without asking. The circuit stays as it is and comes from no item of the new book. A single blueprint, a
   * planner and text that is no blueprint string are refused, and the project keeps the book it has.
   */
  attachBook(text: string): BookResult;
  /**
   * Replaces the circuit of the project by the blueprint at `path` of the book (a row that is `importable`): the source becomes
   * the import of that blueprint, as one undo step; the modules its signals and entities are of are switched on in addition to
   * those that are on (the report names them); the blueprint becomes the origin; the selection is dropped and the canvas shows
   * the blueprint board. Project name and file stay. The result has what `ImportReport` shows: the name of the blueprint and
   * the report, null when the blueprint arrived whole.
   *
   * The origin is part of that undo step: Undo brings back the source and the origin there was before, Redo sets both again.
   * The modules are a project setting and stay on. The names of the entities are made anew each time: choosing a blueprint a
   * second time does not bring back names, comments or card positions of the first time.
   *
   * Refused, with nothing changed: a path that names no item, a book, a planner, or a blueprint without an entity the editor knows.
   *
   * With `processors` (`BookRow.processors` of a row that is `importable`) it is the compakt circuit inside those processors of
   * the blueprint at `path` (`[]` for a kept blueprint) that becomes the circuit, and the origin; the mod is switched on with
   * the other modules. Refused as well: a processor that is not there, one whose circuit cannot be read or has no entity the
   * editor knows, and any of them without the game data of the mod.
   */
  chooseFromBook(path: readonly number[], processors?: readonly number[]): BookChoice;
  /**
   * Writes the circuit into the book as a blueprint: as a new one at the end of the book at `target.path` (`[]` is the book
   * itself), or over the blueprint at `target.path`, which keeps its slot. Over the blueprint the circuit came from
   * (`BookView.origin`) the description, the icons and the snapping of that blueprint stay; over any other blueprint nothing
   * of it does. Either way the entities the editor does not hold and the tiles of a replaced blueprint are gone (`BookRow.lost`
   * counts them: ask first). Afterwards the written blueprint is the origin and the project counts as changed.
   *
   * Nothing changes when it fails: `reason: "circuit"` with the problems `exportBlueprint` gives (also the one for a source
   * with errors), or `reason: "book"` with a sentence (no such item, the item is no book or no blueprint, the book is full, its
   * string would be longer than a blueprint string may be).
   *
   * The book is no part of the undo history: Undo afterwards changes the source and never the book. The origin stays through
   * it as well, unless the step that is undone is a `chooseFromBook`, which brings back the origin there was before the choice.
   */
  exportToBook(target: BookTarget): BookExport;
  /**
   * What `exportToProcessor` with the same target would write, said before it does: the findings of the mod's rules on the
   * circuit as sentences (an entity off the mod's editing area, a wire longer than its reach, connection points without or
   * with a wrong index), that the lamps get the tags of the mod, and the warnings of the export. None of the findings stops
   * the write. It changes nothing. Refused like `exportToProcessor`.
   */
  previewProcessorExport(target?: CompaktPath): ProcessorPreview;
  /**
   * Writes the circuit into the compakt circuit processor at `target` of the book or kept blueprint (a row that is `writable`:
   * `{ item: row.path, processors: row.processors }`); without a target, into the one the circuit came from. The circuit that
   * was in the processor is gone but for its description, icons and snapping; every lamp of the new one gets the tags of the
   * mod for that processor; the processor itself, its connection points and everything around it stay as they were. Each
   * processor on the way and the kept item are encoded again. Afterwards that circuit is the origin and the project counts as
   * changed. The kept item is no part of the undo history, as with `exportToBook`.
   *
   * Nothing changes when it fails: `reason: "circuit"` with the problems `exportBlueprint` gives, or `reason: "book"` with a
   * sentence (nothing is kept, no such processor, its circuit cannot be read, a string would be too long).
   */
  exportToProcessor(target?: CompaktPath): ProcessorExport;
  /** The blueprint string of the book, to show and copy: for a book nothing was written into, the string it came in as, character for character. It changes nothing. */
  exportBook(): BookStringExport;
  /**
   * Shows the native save dialog and writes the blueprint string of the book there; the suggested file name is made from the
   * label of the book, or from the name of the project when it has none. The message on show then says where it went, or why
   * it did not (this one command reports through `WorkbenchState.error`). Resolves false when nothing was written.
   */
  saveBookFile(): Promise<boolean>;
  /** Takes the book out of the project; the circuit stays. What there is to offer for a book that cannot be read (`attachBook` would replace it as well). Nothing without a book. */
  removeBook(): void;
}

/** What `App` hands to the workbench. */
export interface WorkbenchController {
  readonly state: WorkbenchState;
  readonly commands: WorkbenchCommands;
  /** The source document; stable for the lifetime of the session. */
  readonly editor: EditorBinding;
}
