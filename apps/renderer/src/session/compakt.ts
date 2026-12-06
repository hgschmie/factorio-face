// Writing the circuit of the project back into a compakt circuit processor (the mod `compaktcircuit`; docs/factorio-audit.md 16):
// the tags the mod's editor gives the lamps of a circuit when it saves one, and what the mod makes of the circuit, in sentences.
// The format, the checks and the write itself are in @face/blueprints. Pure.
import { checkCompaktCircuit, compaktLampTags, EDITOR_SIZE, type Blueprint, type CompaktFinding, type CompaktFindingCode, type CompaktPath } from "@face/blueprints";

/** Compares two paths of compakt circuits; undefined is equal to nothing. */
export function sameCompaktPath(a: CompaktPath, b: CompaktPath | undefined): boolean {
  const same = (left: readonly number[], right: readonly number[]): boolean => left.length === right.length && left.every((position, index) => position === right[index]);
  return b !== undefined && same(a.item, b.item) && same(a.processors, b.processors);
}

/**
 * The blueprint with the tags `ext_name` and `ext_position` on every `small-lamp`, for the processor named `processor`: how
 * large and where on the processor the mod draws each lamp. They are a function of the places of all lamps of the circuit, so
 * all are written anew, as the mod's editor does on every save; the other tags of a lamp stay. A lamp with circuit settings
 * and without them stops the game with an error of the mod when the processor is built (16.3). The blueprint itself for a
 * circuit without lamps, or for a `processor` that is none.
 */
export function withLampTags(blueprint: Blueprint, processor: string): Blueprint {
  const lamps = blueprint.entities.filter((entity) => entity.name === "small-lamp");
  const tags = compaktLampTags(lamps.map((lamp) => lamp.position), processor);
  if (tags.length === 0) return blueprint;
  const byLamp = new Map(lamps.map((lamp, index) => [lamp, tags[index]!]));
  const kept = (value: unknown): object => (typeof value === "object" && value !== null && !Array.isArray(value) ? value : {});
  return { ...blueprint, entities: blueprint.entities.map((entity) => (byLamp.has(entity) ? { ...entity, tags: { ...kept(entity.tags), ...byLamp.get(entity) } } : entity)) };
}

const count = (amount: number, one: string, many = `${one}s`): string => `${amount} ${amount === 1 ? one : many}`;

/** Names in a sentence: the first few, then how many more. */
function listed(names: readonly string[], most = 5): string {
  const quoted = names.slice(0, most).map((name) => `'${name}'`);
  return names.length > most ? `${quoted.join(", ")} and ${names.length - most} more` : quoted.join(", ");
}

/** What each finding means, in one sentence after the entities it is about. `outside-area` loses the circuit and is said as that. */
const FINDING_TEXTS: Readonly<Record<CompaktFindingCode, (names: readonly string[]) => string>> = {
  "outside-area": (names) =>
    `${listed(names)} ${names.length === 1 ? "stands" : "stand"} outside the ${EDITOR_SIZE} by ${EDITOR_SIZE} tiles of the mod's editor. The circuit runs, but the next time it is opened in the mod's editor in the game it is saved empty and lost.`,
  "lamp-without-tags": (names) => `${listed(names)} ${names.length === 1 ? "has" : "have"} circuit settings and not the tags of the mod for a lamp: the mod stops the game with an error when the processor is built.`,
  "wire-too-long": (names) => `The wire between ${names.map((name) => `'${name}'`).join(" and ")} is longer than it reaches in the game: it carries nothing in the processor.`,
  "iopoint-without-tags": (names) => `${listed(names)} ${names.length === 1 ? "has" : "have"} no index: ${names.length === 1 ? "it is" : "they are"} connected to no connection point of the processor.`,
  "iopoint-index-twice": (names) => `${listed(names)} have the same index: their networks are joined on that connection point of the processor.`,
  "iopoint-index-out-of-range": (names) => `${listed(names)} ${names.length === 1 ? "has" : "have"} an index the processor has no connection point for: ${names.length === 1 ? "it is" : "they are"} connected to nothing.`,
  "nested-iopoint": (names) => `${listed(names)} ${names.length === 1 ? "names" : "name"} no connection point of a processor in the circuit: the nested processor is not connected there.`,
};

/** A finding that is about each of its entities alone is said once for all of them; one about entities together (a wire, a shared index) is said per finding. */
const PER_ENTITY: ReadonlySet<CompaktFindingCode> = new Set(["outside-area", "lamp-without-tags", "iopoint-without-tags", "iopoint-index-out-of-range", "nested-iopoint"]);

export interface ProcessorFinding {
  readonly code: CompaktFindingCode;
  readonly text: string;
}

/**
 * The findings of `checkCompaktCircuit` as the export dialog lists them: `names` are the names of the entities of the circuit
 * in the order of the blueprint's `entities` (an export keeps the order of the circuit). The loss of the circuit first.
 */
export function findingTexts(findings: readonly CompaktFinding[], names: readonly string[]): ProcessorFinding[] {
  const nameOf = (index: number): string => names[index] ?? `entity ${index + 1}`;
  const grouped = new Map<CompaktFindingCode, number[]>();
  const texts: ProcessorFinding[] = [];
  for (const { code, entities } of findings) {
    if (PER_ENTITY.has(code)) grouped.set(code, [...(grouped.get(code) ?? []), ...entities]);
    else texts.push({ code, text: FINDING_TEXTS[code](entities.map(nameOf)) });
  }
  const together = [...grouped].map(([code, entities]): ProcessorFinding => ({ code, text: FINDING_TEXTS[code]([...new Set(entities)].map(nameOf)) }));
  const first = (finding: ProcessorFinding): number => (finding.code === "outside-area" ? 0 : 1);
  return [...together, ...texts].sort((a, b) => first(a) - first(b));
}

/** What the mod makes of `blueprint` in a processor named `processor`, once its lamps have their tags: the sentences of the export dialog. */
export function processorFindings(blueprint: Blueprint, processor: string, names: readonly string[]): ProcessorFinding[] {
  return findingTexts(checkCompaktCircuit(withLampTags(blueprint, processor), processor), names);
}

/** How many lamps of a blueprint get the tags of the mod, in words for the export dialog; null without a lamp. */
export function lampNote(blueprint: Blueprint): string | null {
  const lamps = blueprint.entities.filter((entity) => entity.name === "small-lamp").length;
  return lamps === 0 ? null : `${count(lamps, "lamp")} of the circuit ${lamps === 1 ? "gets" : "get"} the tags of the mod that say where on the processor ${lamps === 1 ? "it is" : "they are"} drawn, as the mod's editor writes them on a save.`;
}
