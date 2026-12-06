// Tags that name another entity of the same blueprint by its place in the list `entities`, counted from 1. The game numbers the
// entities anew in the order of the list when it reads a blueprint and does not touch tags, so a tag left as it came names
// whatever stands at that place after an edit (docs/factorio-audit.md 16.2, 16.3 and the cases "e" of fixture F-31: a connection
// point of a nested processor with a stale `proc_index` is cut off without an error).
//
// Where the link lives: an entity that is named this way keeps the place it had when it was read (`LISTED` in its kept data,
// written by the import for the prototypes of `unwired.ts` of the model), and the tag of the one that names it stays as it came.
// Both are in the source text, and neither changes when entities are added, removed, renamed or put in another order; the export
// finds the entity with that place and writes where it stands now.

import { isObject, type Json } from "./reader.ts";
import type { BlueprintEntity } from "./schema.ts";

/** The tags of a connection point of a nested processor: the place of the processor, and which of its points this is. Both whole numbers. */
const LINK_TAG = "proc_index";
const LINK_COMPANION = "iopoint_index";
/**
 * What the mod writes for a connection point whose processor is gone, as all of its tags; it removes such a point when it builds
 * (scripts/build.lua, lines 272 and 707), and then fails at a wire that still names it, so the export leaves those wires out.
 */
const UNLINKED_TAGS: Json = { __delete: true };

export interface Linked {
  readonly entity: BlueprintEntity;
  /** The place the entity had in the blueprint it was read from, when it kept one. */
  readonly listed?: number;
}

const isPlace = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);

/**
 * The entities with every link written for the order they stand in now: the entity number of the entity that kept the place the
 * tag names. Of several that kept the same place (a copy in the editor) it is the one nearest to the entity with the tag, which is
 * how the mod's own editor tells them apart. `unlinked` are the positions in the list of the entities whose tag names a place
 * that no entity kept: their tags are replaced by `UNLINKED_TAGS`.
 */
export function relinkEntities(entries: readonly Linked[]): { readonly entities: BlueprintEntity[]; readonly unlinked: number[] } {
  const kept = new Map<number, BlueprintEntity[]>();
  for (const { entity, listed } of entries) if (listed !== undefined) kept.set(listed, [...(kept.get(listed) ?? []), entity]);
  const unlinked: number[] = [];
  const entities = entries.map(({ entity }, index): BlueprintEntity => {
    const tags = entity.tags;
    if (!isObject(tags) || !isPlace(tags[LINK_TAG]) || !isPlace(tags[LINK_COMPANION])) return entity;
    const distance = (other: BlueprintEntity): number => Math.hypot(other.position.x - entity.position.x, other.position.y - entity.position.y);
    const [target] = [...(kept.get(tags[LINK_TAG]) ?? [])].sort((a, b) => distance(a) - distance(b));
    if (!target) unlinked.push(index);
    // The tag keeps its place among the others.
    return { ...entity, tags: target ? { ...tags, [LINK_TAG]: target.entity_number } : UNLINKED_TAGS };
  });
  return { entities, unlinked };
}
