// The prototypes the editor keeps although no circuit wire connects to them (`unwired.ts`; docs/factorio-audit.md 16): they are
// prototypes of a table that has their mod and of no other one.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMPAKT_ENTITY_TABLE, COMPAKT_MODULE } from "../../../tests/fixtures/game/compaktEntities.ts";
import {
  canRotate, entityTable, findTileOverlaps, gamePrototype, isPrototypeName, isUnwiredPrototype, newEntity, occupiedTiles, PROTOTYPES, prototypesOf, setEntityTable, settingSpecsOf, STANDARD_ENTITY_TABLE, standsOnOthers, withUnwiredPrototypes,
  type Entity,
} from "../src/index.ts";

const PROCESSORS = ["compaktcircuit-processor", "compaktcircuit-processor-1x1_8", "compaktcircuit-processor_1x1"];
const POINT = "compaktcircuit-iopoint";

describe("unwired prototypes", () => {
  it("are no part of a table without their mod: the standard table stays the object it is", () => {
    expect(withUnwiredPrototypes(STANDARD_ENTITY_TABLE)).toBe(STANDARD_ENTITY_TABLE);
    expect(entityTable()).toBe(STANDARD_ENTITY_TABLE);
    for (const name of [...PROCESSORS, POINT]) expect(isPrototypeName(name), name).toBe(false);
    expect(PROCESSORS.map(isUnwiredPrototype)).toEqual([true, true, true]);
    expect(isUnwiredPrototype(POINT)).toBe(false);
    expect(isUnwiredPrototype("small-lamp")).toBe(false);
  });

  it("are added to a table that has an entity of their mod, sorted in, and a record the table has already is kept", () => {
    expect(COMPAKT_ENTITY_TABLE.entities.filter((entity) => PROCESSORS.includes(entity.name))).toEqual([]);
    const table = withUnwiredPrototypes(COMPAKT_ENTITY_TABLE);
    expect(table.entities).toHaveLength(COMPAKT_ENTITY_TABLE.entities.length + 3);
    expect(table.entities.map((entity) => entity.name)).toEqual([...table.entities.map((entity) => entity.name)].sort());
    expect(PROCESSORS.map((name) => table.byName.get(name))).toMatchObject([
      { type: "simple-entity-with-owner", displayName: "Compact processor", width: 2, height: 2, directions: 4, hidden: true, placedBy: ["compaktcircuit-processor"], modules: [COMPAKT_MODULE] },
      { displayName: "Medium compact processor", width: 1, height: 1, directions: 4, hidden: true, modules: [COMPAKT_MODULE] },
      { displayName: "Mini compact processor", width: 1, height: 1, directions: 4, hidden: true, modules: [COMPAKT_MODULE] },
    ]);
    expect(withUnwiredPrototypes(table)).toBe(table);
  });

  describe("with the table of a game that has the mod", () => {
    beforeAll(() => setEntityTable(COMPAKT_ENTITY_TABLE));
    afterAll(() => setEntityTable(STANDARD_ENTITY_TABLE));

    it("are generic entities without settings that turn, and are not offered for building", () => {
      for (const name of PROCESSORS) {
        expect(PROTOTYPES[name], name).toMatchObject({ kind: "entity", rotatable: true });
        expect(prototypesOf("entity"), name).toContain(name);
        expect(settingSpecsOf(name), name).toEqual([]);
        expect(newEntity(name), name).toEqual({ kind: "entity", settings: {}, prototype: name });
        expect(canRotate({ prototype: name }), name).toBe(true);
        expect(gamePrototype({ prototype: name }).hidden, name).toBe(true);
      }
      expect([PROTOTYPES[PROCESSORS[0]!]!.width, PROTOTYPES[PROCESSORS[1]!]!.width, PROTOTYPES[PROCESSORS[2]!]!.width]).toEqual([2, 1, 1]);
    });

    it("have the wired entities of the mod beside them with the kind of their type", () => {
      const kinds = ["compaktcircuit-iopoint", "compaktcircuit-display", "compaktcircuit-input", "compaktcircuit-internal_iopoint", "compaktcircuit-internal_connector"].map((name) => PROTOTYPES[name]?.kind);
      expect(kinds).toEqual(["lamp", "lamp", "constant", "pole", "pole"]);
    });

    it("carry their connection points, which take no tile: nothing overlaps", () => {
      expect(standsOnOthers(POINT)).toBe(true);
      expect(occupiedTiles({ prototype: POINT }, "north", { x: 0.796875, y: 0.796875 })).toEqual([]);
      expect(occupiedTiles({ prototype: PROCESSORS[0]! }, "north", { x: 0, y: 0 })).toHaveLength(4);
      const at = (prototype: string, id: string, x: number, y: number): Entity => ({ ...newEntity(prototype), id, name: id, position: { x: 0, y: 0 }, placement: { tile: { x, y } } }) as Entity;
      expect(findTileOverlaps([at(PROCESSORS[0]!, "p", 0, 0), at(POINT, "a", -0.796875, 0.796875), at(POINT, "b", -0.3984375, 0.796875)])).toEqual([]);
      expect(findTileOverlaps([at(PROCESSORS[0]!, "p", 0, 0), at("small-lamp", "l", 0.5, 0.5)])).toHaveLength(1);
    });
  });
});
