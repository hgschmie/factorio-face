// What the tags of an entity of the mod "Compakt circuits" say (docs/factorio-audit.md 16.2), as a short list for the inspector.
// The editor keeps these tags as they came and writes them back; here they are only read. The strings `blueprint` and `circuits`
// of a processor are never part of the list: a line says what the circuit inside is. Tags are untrusted text and are cut. Pure.
import { decodeBlueprintString, itemOf } from "@face/blueprints";
import type { Entity } from "@face/model";

export interface TagRow {
  readonly label: string;
  readonly value: string;
}

/** The mod's prototypes all start with its name. */
const MOD_PREFIX = "compaktcircuit-";
const VALUE_LENGTH = 80;

const clip = (text: string): string => (text.length > VALUE_LENGTH ? `${text.slice(0, VALUE_LENGTH)}...` : text);

/** What the mod's inspection shows of a network on a connection point (scripts/commons.lua: `display_all`, `display_one_line`, `display_none`). */
const DISPLAYS: Readonly<Record<number, string>> = { 0: "all signals", 1: "one line", 2: "none" };

const LABELS: Readonly<Record<string, string>> = {
  index: "Index",
  label: "Label",
  model: "Model",
  red_display: "Red display",
  green_display: "Green display",
  iopoint_index: "Connection point",
  proc_index: "Of the processor at place",
};

/** The value of a tag as text: a text as it is, anything else as JSON. */
function shown(value: unknown): string {
  return clip(typeof value === "string" ? value : (JSON.stringify(value) ?? ""));
}

/** What the string of a processor holds, without the string. */
function innerCircuit(text: unknown): string {
  const decoded = typeof text === "string" ? decodeBlueprintString(text) : undefined;
  const item = decoded?.ok ? itemOf(decoded.data) : undefined;
  if (item?.kind !== "blueprint") return "inner circuit, cannot be read";
  const entities = Array.isArray(item.body.entities) ? item.body.entities.length : 0;
  return `inner circuit, ${entities} ${entities === 1 ? "entity" : "entities"}`;
}

/** The tags of an entity as its kept data has them; undefined without any. */
function tagsOf(entity: Entity): Readonly<Record<string, unknown>> | undefined {
  if (entity.blueprintData === undefined) return undefined;
  try {
    const tags = (JSON.parse(entity.blueprintData) as { tags?: unknown } | null)?.tags;
    return typeof tags === "object" && tags !== null && !Array.isArray(tags) ? (tags as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The tags of an entity of the mod as rows, in the order the entity has them: a connection point inside a circuit with its
 * index, its label, whether it is an input or an output and what is displayed of its two networks; a connection point of a
 * nested processor with the point and the processor it is of; a processor with its model, its label and the circuit inside; a
 * display or an input with the settings of its dialog. None for an entity of another mod or without tags.
 */
export function compaktTagRows(entity: Entity): readonly TagRow[] {
  const tags = entity.prototype.startsWith(MOD_PREFIX) ? tagsOf(entity) : undefined;
  if (!tags) return [];
  const rows: TagRow[] = [];
  for (const [key, value] of Object.entries(tags)) {
    if (key === "blueprint") rows.push({ label: "Circuit", value: innerCircuit(value) });
    else if (key === "circuits") rows.push({ label: "Packed circuit", value: "kept, not shown" });
    else if (key === "input" || key === "output") {
      // One row for both, where the first of them stands.
      if (rows.some((row) => row.label === "Direction")) continue;
      const [input, output] = [tags.input === true, tags.output === true];
      rows.push({ label: "Direction", value: input && output ? "input and output" : input ? "input" : output ? "output" : "neither input nor output" });
    } else if ((key === "red_display" || key === "green_display") && typeof value === "number" && Object.hasOwn(DISPLAYS, value)) rows.push({ label: LABELS[key]!, value: DISPLAYS[value]! });
    else rows.push({ label: LABELS[key] ?? clip(key), value: shown(value) });
  }
  return rows;
}
