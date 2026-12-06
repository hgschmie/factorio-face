// Prototypes the editor keeps although no circuit wire connects to them. The entity table has the wired prototypes of a game and
// nothing else, so an entity of any other prototype is dropped when a blueprint is read. The ones listed here are kept, as generic
// entities without settings, when the game data has their mod: a blueprint cannot do without them.
//
// This is the one place that names them. docs/factorio-audit.md 16: the processors of the mod "Compakt circuits" are of the type
// `simple-entity-with-owner` and take no wire themselves (the wires go to their connection points, entities of their own); the
// circuit of a processor is in its tags, and a connection point of a nested processor names its processor by its place in the
// blueprint. Sizes as recorded there (16, 16.1); a processor in a blueprint faces one of four directions. The connection points
// are in the entity table, being wired, and stand on their processor (16.1: up to 0.8 tiles from its center), which the table
// does not say: `onOthers` names them, and they take no tile of their own (`occupiedTiles`).

import { STANDARD_WIRE_REACH, type EntityPrototype, type EntityTable } from "./entityTable.ts";

interface UnwiredPrototype {
  readonly name: string;
  readonly displayName: string;
  /** Tiles: the entity is square. */
  readonly size: number;
}

/** Per mod, by the name the entity table has for it as a module. */
const UNWIRED: Readonly<Record<string, { readonly type: string; readonly prototypes: readonly UnwiredPrototype[]; readonly onOthers: readonly string[] }>> = {
  compaktcircuit: {
    type: "simple-entity-with-owner",
    onOthers: ["compaktcircuit-iopoint"],
    prototypes: [
      { name: "compaktcircuit-processor", displayName: "Compact processor", size: 2 },
      { name: "compaktcircuit-processor_1x1", displayName: "Mini compact processor", size: 1 },
      { name: "compaktcircuit-processor-1x1_8", displayName: "Medium compact processor", size: 1 },
    ],
  },
};

const NAMES: ReadonlySet<string> = new Set(Object.values(UNWIRED).flatMap((mod) => mod.prototypes.map((prototype) => prototype.name)));

const ON_OTHERS: ReadonlySet<string> = new Set(Object.values(UNWIRED).flatMap((mod) => mod.onOthers));

/** Whether an entity of the prototype stands on another one, as the game lets it: it shares its tile with whatever is there. */
export function standsOnOthers(name: string): boolean {
  return ON_OTHERS.has(name);
}

/** Whether a prototype is one the editor keeps without a wire, in a game that has its mod. */
export function isUnwiredPrototype(name: string): boolean {
  return NAMES.has(name);
}

/**
 * The table with the unwired prototypes of every mod it has an entity of, as records of their own: not offered for building
 * (`hidden`), built by the item of their name, of the mod's module. A table that has such a record already keeps it. The table
 * itself when there is nothing to add, which is every table of a game without such a mod.
 */
export function withUnwiredPrototypes(table: EntityTable): EntityTable {
  const added = Object.entries(UNWIRED).flatMap(([module, { type, prototypes }]) => {
    if (!table.entities.some((entity) => entity.modules.includes(module))) return [];
    return prototypes
      .filter((prototype) => !table.byName.has(prototype.name))
      .map(({ name, displayName, size }): EntityPrototype => ({ name, type, displayName, width: size, height: size, directions: 4, wireReach: STANDARD_WIRE_REACH, hidden: true, offGrid: false, placedBy: [name], signals: {}, modules: [module] }));
  });
  if (added.length === 0) return table;
  const entities = [...table.entities, ...added].sort((a, b) => (a.name < b.name ? -1 : 1));
  return { ...table, entities, byName: new Map(entities.map((entity) => [entity.name, entity])) };
}
