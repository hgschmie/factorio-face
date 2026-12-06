// Compakt circuits (the mod `compaktcircuit`; docs/factorio-audit.md 16, fixture F-31): a processor is an entity of a blueprint whose
// tag `blueprint` is a blueprint string of its own, the circuit inside it, and that circuit may hold processors again. A project keeps
// the blueprint or book as the game wrote it; here the circuits in it are listed, one is read out, and one is written back with
// every level above it encoded again. As in a book (book.ts), everything that is not on the way to the circuit stays the object it
// was. The strings inside are as untrusted as the one around them: each is decoded with the limits of the decoder, all of them
// together may unpack to no more than one string may, and the nesting has a limit.

import { boxDistance, DEFAULT_WIRE_REACH, gamePrototype, isPrototypeName, prototypeData, selectionBox, type Direction, type TileBox } from "@face/model";
import { CARRIED_BLUEPRINT_FIELDS, type ReplaceOptions } from "./book.ts";
import { ITEM_WORDS, itemOf, itemsAlong, type BlueprintItem } from "./import.ts";
import { isObject, listOf, type Json } from "./reader.ts";
import type { Blueprint, BlueprintPosition } from "./schema.ts";
import { decodeBlueprintString, DEFAULT_LIMITS, encodeBlueprintString, megabytes, type BlueprintLimits, type DecodeErrorCode } from "./string.ts";

/** The processors of the mod with the number of their connection points (audit 16). */
export const PROCESSOR_POINTS: Readonly<Record<string, number>> = { "compaktcircuit-processor": 16, "compaktcircuit-processor_1x1": 4, "compaktcircuit-processor-1x1_8": 8 };

export const INTERNAL_IOPOINT = "compaktcircuit-internal_iopoint";
export const INTERNAL_CONNECTOR = "compaktcircuit-internal_connector";
/** A connection point of a processor as an entity: around a processor in any blueprint, and with tags around a nested one. */
export const IOPOINT = "compaktcircuit-iopoint";

export function isProcessorName(name: unknown): name is string {
  return typeof name === "string" && Object.hasOwn(PROCESSOR_POINTS, name);
}

/** Processors inside processors that are followed. The mod has no limit of its own; deeper ones are listed and not entered. */
export const MAX_PROCESSOR_DEPTH = 16;

/**
 * Where a compakt circuit is: `item` leads from the root to a blueprint as `ImportOptions.select` does ([] when the root is the
 * blueprint), and `processors` from there inwards, each the position of a processor in the `entities` list of the blueprint
 * reached so far (from 0; not its `entity_number`). Without processors it names the blueprint itself, which is no compakt circuit.
 */
export interface CompaktPath {
  readonly item: readonly number[];
  readonly processors: readonly number[];
}

/** For a path read from a file: both lists are there and hold numbers only. */
export function isCompaktPath(value: unknown): value is CompaktPath {
  const numbers = (list: unknown): boolean => Array.isArray(list) && list.every((entry) => typeof entry === "number");
  return isObject(value) && numbers(value.item) && numbers(value.processors);
}

/**
 * `no-circuit`: the processor has no tag `blueprint` that is a text. `circuits-only`: it has `circuits` in its place, from which
 * the mod builds an empty processor (16.3). `not-a-blueprint`: the root or the item is none, or the string of a processor holds
 * something else. `nested-too-deep`: beyond `MAX_PROCESSOR_DEPTH`. `too-large` is also what a circuit is that would take all
 * circuits of the root together over `maxDecodedBytes`, and `too-long` what a write is whose string a decoder would not take back.
 */
export type CompaktErrorCode = DecodeErrorCode | "not-a-blueprint" | "invalid-selection" | "not-a-processor" | "no-circuit" | "circuits-only" | "nested-too-deep";

export interface CompaktError {
  readonly ok: false;
  readonly code: CompaktErrorCode;
  readonly message: string;
}

/** One processor of a blueprint. A processor inside it follows it, with a path that is one longer. */
export interface CompaktEntry {
  readonly path: CompaktPath;
  /** The prototype of the processor, a key of `PROCESSOR_POINTS`. */
  readonly name: string;
  readonly points: number;
  readonly position?: BlueprintPosition;
  /** The tags `model` and `label` of the processor, where they are texts. */
  readonly model?: string;
  readonly label?: string;
  /** Of the blueprint inside: its label ("" without one) and the number of its entities. "" and 0 with a `problem`. */
  readonly blueprintLabel: string;
  readonly entities: number;
  /** Why the circuit cannot be read or written. Such a processor is listed and not entered. */
  readonly problem?: { readonly code: CompaktErrorCode; readonly message: string };
}

export type CompaktRead =
  /** `data` is the decoded string of the processor, `{ blueprint: ... }`: what `importBlueprint` takes. `processor` is the entity as it stands in its blueprint. */
  | { readonly ok: true; readonly data: Json; readonly processor: Json }
  | CompaktError;

export type CompaktEdit =
  /** The new root, its blueprint string, and the path of the circuit that was written. */
  | { readonly ok: true; readonly data: Json; readonly string: string; readonly path: CompaktPath }
  | CompaktError;

const fail = (code: CompaktErrorCode, message: string): CompaktError => ({ ok: false, code, message });

/** What Lua takes as true: the mod asks `if tags.model then`. */
const truthy = (value: unknown): boolean => value !== undefined && value !== null && value !== false;

/** What all strings inside one root may still unpack to. */
interface Budget {
  remaining: number;
}

/** The most a deflate stream expands. */
const MAX_INFLATION = 1032;
/** Failures of the decoder before it unpacks anything. */
const BEFORE_UNPACKING: ReadonlySet<CompaktErrorCode> = new Set(["empty", "too-long", "unsupported-encoding", "invalid-base64"]);

type Inner = { readonly ok: true; readonly wrapper: Json; readonly body: Json } | CompaktError;

/**
 * The blueprint inside a processor. The tags are read where a blueprint has them: the mod also knows them wrapped in a tag `__`
 * (processor.lua, `on_build`), which is how it keeps them in the undo and redo stack of a player (`set_undo_tag`) and never how
 * it writes them into a blueprint (build.lua, `get_processor_tags`); no blueprint of fixture F-31 has such a tag.
 */
function innerOf(processor: Json, bounds: BlueprintLimits, budget: Budget): Inner {
  const tags = isObject(processor.tags) ? processor.tags : {};
  const text = tags.blueprint;
  if (typeof text !== "string") {
    return !truthy(text) && truthy(tags.circuits)
      ? fail("circuits-only", "The processor has the tag 'circuits' and no tag 'blueprint': the mod builds it empty")
      : fail("no-circuit", "The processor has no circuit: its tag 'blueprint' is missing or not a text");
  }
  const together = `The circuits inside are larger than ${megabytes(bounds.maxDecodedBytes)} together when unpacked`;
  if (budget.remaining <= 0) return fail("too-large", together);
  const limit = Math.min(bounds.maxDecodedBytes, budget.remaining);
  const decoded = decodeBlueprintString(text, { ...bounds, maxDecodedBytes: limit });
  if (!decoded.ok) {
    // What was unpacked before it failed is not known; the most it can have been counts.
    if (!BEFORE_UNPACKING.has(decoded.code)) budget.remaining -= Math.min(limit, text.length * MAX_INFLATION);
    return fail(decoded.code, decoded.code === "too-large" && limit < bounds.maxDecodedBytes ? together : `Inside the processor: ${decoded.message}`);
  }
  budget.remaining -= JSON.stringify(decoded.data).length;
  const item = itemOf(decoded.data);
  if (item.kind !== "blueprint") return fail("not-a-blueprint", `The tag 'blueprint' of the processor holds ${item.kind === "unknown" ? "no blueprint" : `${ITEM_WORDS[item.kind]}, not a blueprint`}`);
  return { ok: true, wrapper: item.wrapper, body: item.body };
}

const TOO_DEEP = fail("nested-too-deep", `The processor is nested deeper than ${MAX_PROCESSOR_DEPTH} processors`);

function entryOf(processor: Json, name: string, path: CompaktPath, inner: Inner): CompaktEntry {
  const { position, tags } = processor;
  const text = (key: string): string | undefined => (isObject(tags) && typeof tags[key] === "string" ? (tags[key] as string) : undefined);
  const [model, label] = [text("model"), text("label")];
  return {
    path,
    name,
    points: PROCESSOR_POINTS[name]!,
    ...(isObject(position) && typeof position.x === "number" && typeof position.y === "number" && { position: { x: position.x, y: position.y } }),
    ...(model !== undefined && { model }),
    ...(label !== undefined && { label }),
    blueprintLabel: inner.ok && typeof inner.body.label === "string" ? inner.body.label : "",
    entities: inner.ok ? listOf(inner.body.entities).length : 0,
    ...(!inner.ok && { problem: { code: inner.code, message: inner.message } }),
  };
}

/**
 * Every processor in a decoded blueprint or in the blueprints of a book, in the order of the lists, each followed by the
 * processors of its own circuit. One whose circuit cannot be read is listed with the reason. `[]` for data that holds no
 * blueprint. Never throws for any data that JSON can hold.
 */
export function listCompaktCircuits(data: unknown, limits: Partial<BlueprintLimits> = {}): CompaktEntry[] {
  const bounds = { ...DEFAULT_LIMITS, ...limits };
  const budget: Budget = { remaining: bounds.maxDecodedBytes };
  const entries: CompaktEntry[] = [];
  const ofBlueprint = (body: Json, item: readonly number[], processors: readonly number[]): void => {
    listOf(body.entities).forEach((entity, index) => {
      if (!isObject(entity) || !isProcessorName(entity.name)) return;
      const path = { item, processors: [...processors, index] };
      const inner = path.processors.length > MAX_PROCESSOR_DEPTH ? TOO_DEEP : innerOf(entity, bounds, budget);
      entries.push(entryOf(entity, entity.name, path, inner));
      if (inner.ok) ofBlueprint(inner.body, item, path.processors);
    });
  };
  const ofItem = (node: unknown, item: readonly number[]): void => {
    const { kind, body } = itemOf(node);
    if (kind === "blueprint") ofBlueprint(body, item, []);
    else if (kind === "book") listOf(body.blueprints).forEach((element, index) => ofItem(element, [...item, index]));
  };
  ofItem(data, []);
  return entries;
}

/** One processor on a path: the entity at `index` of the blueprint before it, and the blueprint its string holds. */
interface Level {
  readonly index: number;
  readonly processor: Json;
  readonly wrapper: Json;
  readonly body: Json;
}

type Walk = { readonly ok: true; readonly items: readonly BlueprintItem[]; readonly levels: readonly Level[] } | CompaktError;

function walk(data: unknown, path: CompaktPath, limits: Partial<BlueprintLimits> | undefined): Walk {
  if (!isCompaktPath(path) || path.processors.length === 0) return fail("invalid-selection", "The path names no processor");
  const root = itemOf(data);
  if (root.kind === "unknown") return fail("not-a-blueprint", "This is not a blueprint: the data holds neither a blueprint nor a blueprint book");
  const items = itemsAlong(data, path.item);
  if (!items) return fail("invalid-selection", "The blueprint book has no such blueprint");
  const item = items[items.length - 1]!;
  if (item.kind !== "blueprint") return fail("not-a-blueprint", `The item is ${ITEM_WORDS[item.kind]}, not a blueprint`);
  if (path.processors.length > MAX_PROCESSOR_DEPTH) return TOO_DEEP;
  const bounds = { ...DEFAULT_LIMITS, ...limits };
  const budget: Budget = { remaining: bounds.maxDecodedBytes };
  const levels: Level[] = [];
  let body = item.body;
  for (const index of path.processors) {
    const processor = Number.isInteger(index) ? listOf(body.entities)[index] : undefined;
    if (processor === undefined) return fail("invalid-selection", "The blueprint has no such entity");
    if (!isObject(processor) || !isProcessorName(processor.name)) return fail("not-a-processor", "The entity is not a compakt circuit processor");
    const inner = innerOf(processor, bounds, budget);
    if (!inner.ok) return inner;
    levels.push({ index, processor, wrapper: inner.wrapper, body: inner.body });
    body = inner.body;
  }
  return { ok: true, items, levels };
}

/**
 * The circuit of the processor at `path` in a decoded blueprint or book, as the decoded object of its string. Never throws for any
 * data that JSON can hold.
 */
export function readCompaktCircuit(data: unknown, path: CompaktPath, limits?: Partial<BlueprintLimits>): CompaktRead {
  const found = walk(data, path, limits);
  if (!found.ok) return found;
  const { processor, wrapper } = found.levels[found.levels.length - 1]!;
  return { ok: true, data: wrapper, processor };
}

/**
 * The tags of a processor whose circuit was written (audit 16.3), the others as they were and in their order.
 * - `blueprint` is the new string, and `circuits` goes: the blueprint wins, and the mod never writes both.
 * - `tick` goes where the processor names a `model`. The mod builds a processor from a model it has stored under that name in
 *   place of its own circuit when the `tick` is before the model's, silently; a later `tick` or none keeps the circuit ("d: a
 *   stored model and the tick of a processor": tick 1 builds the model, 100000 and none the processor's own; build.lua and
 *   processor.lua ask `procinfo.tick and procinfo.tick < model.tick`). When a model was stored in the game that reads the
 *   blueprint is not known here, so no number is safe and none is. Without a `model` the tick is never looked at and stays.
 *   The same for a nested processor ("d: a nested processor that names a model and has no tick"), and for both as the editor
 *   writes them into a game whose model is newer than the blueprint ("editor: a model, the tick dropped", "editor: a nested
 *   model, the tick dropped": the game's own blueprint is built from the model there, the editor's keeps its circuit).
 */
function writtenTags(tags: Json, blueprint: string): Json {
  const dropped = (key: string): boolean => key === "circuits" || (key === "tick" && truthy(tags.model));
  return Object.fromEntries(Object.entries({ ...tags, blueprint }).filter(([key]) => !dropped(key)));
}

/** As in `replaceInBook`: the fields of `CARRIED_BLUEPRINT_FIELDS` that `replaced` has take the place of the new one's. */
function carriedOver(blueprint: Blueprint, replaced: Json): object {
  const body: Record<string, unknown> = { ...blueprint };
  for (const field of CARRIED_BLUEPRINT_FIELDS) if (replaced[field] !== undefined) body[field] = replaced[field];
  return body;
}

/**
 * Puts `blueprint` (the `data.blueprint` of an export) in the place of the circuit of the processor at `path`, and encodes every
 * string on the way again: the processor's, that of each processor around it, and the root's. Of the replaced circuit nothing
 * stays, but for the fields of `CARRIED_BLUEPRINT_FIELDS` that it has when `keep` is on. Each processor on the path gets new tags
 * (`writtenTags`); everything else of it, of the blueprints around it and of a book stays the object it was: the other tags, the
 * connection points, the wires, and a processor next to the path with its string, byte for byte. Every string written is held
 * against `maxStringLength`. `data` is not changed. Never throws for any data that JSON can hold.
 */
export function replaceCompaktCircuit(data: unknown, path: CompaktPath, blueprint: Blueprint, options: ReplaceOptions = {}): CompaktEdit {
  const found = walk(data, path, options.limits);
  if (!found.ok) return found;
  const { items, levels } = found;
  const { maxStringLength } = { ...DEFAULT_LIMITS, ...options.limits };
  const tooLong = (string: string, of: string): CompaktError | undefined =>
    string.length > maxStringLength ? fail("too-long", `With this circuit the blueprint string of ${of} is longer than ${megabytes(maxStringLength)}`) : undefined;
  const last = levels[levels.length - 1]!;
  const target = items[items.length - 1]!;
  let inner: Json = { ...last.wrapper, blueprint: options.keep ? carriedOver(blueprint, last.body) : blueprint };
  let body = target.body;
  for (let depth = levels.length - 1; depth >= 0; depth--) {
    const { index, processor } = levels[depth]!;
    const string = encodeBlueprintString(inner);
    const refused = tooLong(string, "a processor");
    if (refused) return refused;
    const holder = depth > 0 ? levels[depth - 1]! : undefined;
    const entities = [...listOf((holder ?? target).body.entities)];
    entities[index] = { ...processor, tags: writtenTags(processor.tags as Json, string) };
    body = { ...(holder ?? target).body, entities };
    if (holder) inner = { ...holder.wrapper, blueprint: body };
  }
  // Up through the books, as book.ts does it.
  let root: Json = { ...target.wrapper, [target.key]: body };
  for (let level = items.length - 2; level >= 0; level--) {
    const parent = items[level]!;
    const blueprints = [...listOf(parent.body.blueprints)];
    blueprints[path.item[level]!] = root;
    root = { ...parent.wrapper, [parent.key]: { ...parent.body, blueprints } };
  }
  const string = encodeBlueprintString(root);
  return tooLong(string, items.length > 1 ? "the book" : "the blueprint") ?? { ok: true, data: root, string, path: { item: [...path.item], processors: [...path.processors] } };
}

// What the mod makes of a circuit (audit 16.3)

export type CompaktFindingCode = "outside-area" | "lamp-without-tags" | "wire-too-long" | "iopoint-without-tags" | "iopoint-index-twice" | "iopoint-index-out-of-range" | "nested-iopoint";

export interface CompaktFinding {
  readonly code: CompaktFindingCode;
  readonly message: string;
  /** The entities it is about, as positions in the `entities` list (from 0). */
  readonly entities: readonly number[];
}

/** The side of the square the mod's editor has ground on (commons.lua). */
export const EDITOR_SIZE = 32;

/**
 * The tiles of the mod's editor along one axis that a center touches: those a tile wide around it, which is one tile for an
 * entity of an odd size and two for one of an even size. The ground is every tile whose corner (x, y) has |x| and |y| of at most
 * `EDITOR_SIZE / 2` (editor.lua, `get_or_create_surface`), so the tiles -16 to 16: a center from -15.5 to 16.5 for one tile.
 * Recorded: 16.5 is built and saved, 17.5 and 40.5 are not ("g: inner blueprint out to x = ..."). The lower end rests on the
 * source alone, and so does everything about an entity wider than two tiles, which reaches further than is looked at here.
 */
function onEditorGround(center: number): boolean {
  return Math.ceil(center) - 1 >= -EDITOR_SIZE / 2 && Math.floor(center) <= EDITOR_SIZE / 2;
}

const DIRECTIONS: Readonly<Record<number, Direction>> = { 0: "north", 4: "east", 8: "south", 12: "west" };

interface WireEnd {
  readonly pole: boolean;
  readonly reach: number;
  readonly center: BlueprintPosition;
  readonly box: TileBox;
}

/**
 * An entity as the end of a wire: by the entity table where it knows the prototype. The two poles of the mod are known without
 * it (data/data.lua: electric poles of one tile with a reach of 64). Undefined for everything else: its reach is not known.
 */
function wireEnd(entity: Json, center: BlueprintPosition): WireEnd | undefined {
  const { name, direction } = entity;
  if (typeof name === "string" && isPrototypeName(name)) {
    const shape = { prototype: name };
    const facing = (typeof direction === "number" ? DIRECTIONS[direction] : undefined) ?? "north";
    return { pole: gamePrototype(shape).type === "electric-pole", reach: prototypeData(shape).wireReach ?? DEFAULT_WIRE_REACH, center, box: selectionBox(shape, facing, center) };
  }
  if (name === INTERNAL_IOPOINT || name === INTERNAL_CONNECTOR) return { pole: true, reach: 64, center, box: { x: center.x - 0.5, y: center.y - 0.5, width: 1, height: 1 } };
  return undefined;
}

const round = (tiles: number): number => Math.round(tiles * 100) / 100;

/**
 * What the mod would make of a circuit that is written into a processor named `processor`, as far as the recording knows it;
 * `blueprint` is the blueprint itself, what `replaceCompaktCircuit` takes. Nothing here stops a write: the caller decides.
 * - `outside-area`: an entity off the ground of the mod's editor (`onEditorGround`). The processor works, but the editor builds
 *   nothing of such a circuit, and leaving it saves an empty one.
 * - `lamp-without-tags`: a `small-lamp` with a control behaviour and without the tags `ext_name` and `ext_position`
 *   (`compaktLampTags`) stops the game with an error of the mod when the processor is built (build.lua:639). The mod asks this of
 *   the lamps of a processor that stands in the world, not of those of a nested one (source alone); it is reported for both.
 * - `wire-too-long`: a circuit wire longer than its reach carries nothing and is gone once the editor built the circuit. Measured
 *   as the game does (wireReach.ts, fixture F-24) between two entities whose prototypes are known; recorded here with 12 tiles
 *   between the centers of a constant combinator and an internal iopoint, which is 11 between their boxes for a reach of 9.
 * - `iopoint-without-tags`: an internal iopoint without the tag `index` is connected to nothing.
 * - `iopoint-index-twice`: two with the same index are both on that connection point, their networks joined.
 * - `iopoint-index-out-of-range`: an index the processor has no point for is connected to nothing.
 * - `nested-iopoint`: a connection point of a nested processor whose `proc_index` is not the place of a processor in the list
 *   (from 1), or whose `iopoint_index` that processor does not have: the nested processor is cut off there, without an error.
 * A `processor` that is none counts as the large one. Never throws for any data that JSON can hold.
 */
export function checkCompaktCircuit(blueprint: unknown, processor: string): CompaktFinding[] {
  const body = isObject(blueprint) ? blueprint : {};
  const entities = listOf(body.entities).map((entity) => (isObject(entity) ? entity : {}));
  const points = PROCESSOR_POINTS[isProcessorName(processor) ? processor : "compaktcircuit-processor"]!;
  const findings: CompaktFinding[] = [];
  const called = (index: number): string => `entity ${index + 1}${typeof entities[index]!.name === "string" ? ` (${entities[index]!.name as string})` : ""}`;
  const find = (code: CompaktFindingCode, at: readonly number[], message: string): void => void findings.push({ code, message, entities: at });
  const centers = entities.map(({ position }): BlueprintPosition | undefined =>
    isObject(position) && Number.isFinite(position.x) && Number.isFinite(position.y) ? { x: position.x as number, y: position.y as number } : undefined,
  );
  const tagsOf = (index: number): Json | undefined => (isObject(entities[index]!.tags) ? (entities[index]!.tags as Json) : undefined);

  const byIndex = new Map<number, number[]>();
  entities.forEach((entity, index) => {
    const center = centers[index];
    const tags = tagsOf(index);
    if (center && !(onEditorGround(center.x) && onEditorGround(center.y))) {
      const where = `at (${center.x}, ${center.y}) is outside the ${EDITOR_SIZE} by ${EDITOR_SIZE} tiles of the mod's editor`;
      find("outside-area", [index], `${called(index)} ${where}: opened and left there, the whole circuit is lost`);
    }
    if (entity.name === "small-lamp" && truthy(entity.control_behavior)) {
      const place = tags?.ext_position;
      const tagged = typeof tags?.ext_name === "string" && isObject(place) && typeof place.x === "number" && typeof place.y === "number";
      const missing = "has circuit settings and not the tags 'ext_name' and 'ext_position'";
      if (!tagged) find("lamp-without-tags", [index], `${called(index)} ${missing}: the mod stops the game with an error when the processor is built`);
    }
    if (entity.name === INTERNAL_IOPOINT) {
      const at = tags?.index;
      if (!truthy(at)) find("iopoint-without-tags", [index], `${called(index)} has no tag 'index': it is connected to no connection point of the processor`);
      else if (typeof at !== "number" || !Number.isInteger(at) || at < 1 || at > points) {
        find("iopoint-index-out-of-range", [index], `${called(index)} has the index ${JSON.stringify(at)}, and the processor has the connection points 1 to ${points}: it is connected to nothing`);
      } else byIndex.set(at, [...(byIndex.get(at) ?? []), index]);
    }
    if (entity.name === IOPOINT) {
      const nested = typeof tags?.proc_index === "number" ? entities[tags.proc_index - 1] : undefined;
      const point = tags?.iopoint_index;
      if (!nested || !isProcessorName(nested.name)) find("nested-iopoint", [index], `${called(index)} names with 'proc_index' no processor of the list: the nested processor is not connected there`);
      else if (typeof point !== "number" || !Number.isInteger(point) || point < 1 || point > PROCESSOR_POINTS[nested.name]!) {
        find("nested-iopoint", [index], `${called(index)} names with 'iopoint_index' a connection point its processor does not have`);
      }
    }
  });
  for (const [at, twice] of byIndex) {
    if (twice.length > 1) find("iopoint-index-twice", twice, `${twice.map(called).join(" and ")} have the index ${at}: their networks are joined on that connection point`);
  }

  const byNumber = new Map<unknown, number>();
  entities.forEach((entity, index) => byNumber.set(entity.entity_number, index));
  const ends = entities.map((entity, index) => (centers[index] ? wireEnd(entity, centers[index]) : undefined));
  const reported = new Set<string>();
  for (const wire of listOf(body.wires)) {
    if (!Array.isArray(wire) || wire.length !== 4) continue;
    const [first, firstConnector, second, secondConnector] = wire as unknown[];
    // 1 to 4 are the circuit connectors (schema.ts, `CONNECTOR`).
    if (![firstConnector, secondConnector].every((connector) => typeof connector === "number" && connector >= 1 && connector <= 4)) continue;
    const [from, to] = [byNumber.get(first), byNumber.get(second)];
    const [a, b] = [from === undefined ? undefined : ends[from], to === undefined ? undefined : ends[to]];
    if (from === undefined || to === undefined || !a || !b || reported.has(`${from} ${to}`)) continue;
    const distance = a.pole && b.pole ? Math.hypot(b.center.x - a.center.x, b.center.y - a.center.y) : boxDistance(a.box, b.box);
    const reach = Math.min(a.reach, b.reach);
    if (distance <= reach) continue;
    reported.add(`${from} ${to}`).add(`${to} ${from}`);
    find("wire-too-long", [from, to], `The wire between ${called(from)} and ${called(to)} spans ${round(distance)} tiles and reaches ${reach}: it carries nothing`);
  }
  return findings;
}

/** The tags the mod's editor gives a `small-lamp` when it saves a circuit: how large and where on the processor the lamp is drawn. */
export interface CompaktLampTags {
  readonly ext_name: string;
  readonly ext_position: BlueprintPosition;
}

/** The width of a processor's selection box as the game has it: 1.2 and 0.6 tiles to each side (data/data.lua), cut to 1/256 of a tile. */
const selectionWidth = (processor: string): number => (PROCESSOR_POINTS[processor] === 16 ? 614 : 306) / 256;

/**
 * The tags of the lamps of a circuit, a port of build.lua, `save_packed_circuits2`: a function of the places of all `small-lamp`
 * entities of the circuit (with and without settings) and the size of the processor. The lamps keep their arrangement, scaled
 * down around its center to a lamp size that halves with every doubling of the arrangement, and stand a tenth of the processor
 * above its center. Gives the tags in the order of `lamps`; none for a name that is no processor.
 *
 * Held against what the mod's editor wrote for one, two, three and eight lamps in the large and in a small processor (the cases
 * "i: lamps, ..." of fixture F-31, and the samples): `ext_name` and x are the recorded ones to the last place, y is within one
 * unit in the last place. That unit is not the arithmetic: the game computes the same `scale * 0.1` as here (`raised` of the
 * recording), and the tag of a single lamp, which is its negative, stands in the blueprint as the number next to it
 * (-0.09993489583333336 for -0.09993489583333334). The mod adds the tag to a position on the map, which the game keeps in
 * 1/256 of a tile. A circuit written with these tags builds with its lamps ("editor: a lamp added, ...").
 */
export function compaktLampTags(lamps: readonly BlueprintPosition[], processor: string): CompaktLampTags[] {
  if (!isProcessorName(processor) || lamps.length === 0) return [];
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { x, y } of lamps) [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
  const scale = selectionWidth(processor) / 2.4;
  const resize = 0.58;
  // As Lua 5.2 computes `math.log(x, 2)`.
  const steps = Math.ceil(Math.log(Math.ceil(((Math.max(right - left, bottom - top) + 1) / 1.5) * resize / scale)) / Math.log(2)) + 1;
  const size = Math.min(Math.max(steps, 1), 8);
  const coefficient = Math.pow(0.5, size - 1) * resize;
  const center = { x: (right + left) / 2, y: (top + bottom) / 2 };
  return lamps.map((lamp) => ({ ext_name: `compaktcircuit-lamp${size}`, ext_position: { x: (lamp.x - center.x) * coefficient, y: (lamp.y - center.y) * coefficient - scale * 0.1 } }));
}
