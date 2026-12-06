// The tags of a blueprint entity: data of a mod that the game carries and does not read. They stay with an entity of every kind,
// from the blueprint through the circuit and its source text into the blueprint again, as the same object with its keys in the
// order they came in.
import { analyze, printCircuit } from "@face/language";
import { newEntity } from "@face/model";
import { describe, expect, it } from "vitest";
import { A, blueprintOf, exported, imported, importedEntity } from "./helpers.ts";

const TAGS = { zeta: 1, alpha: "a \"quoted\" text\nwith a line", flag: false, nothing: null, nested: { y: -0.1, x: 0, list: [3, { deep: true }, "x"] }, blueprint: "0eNq+/=" };

/** One record per kind of entity, each as the game writes a plain one, and the standard generic entity. */
const RECORDS: readonly Record<string, unknown>[] = [
  { name: "constant-combinator", control_behavior: { sections: { sections: [{ index: 1, filters: [{ index: 1, type: "virtual", name: "signal-A", quality: "normal", comparator: "=", count: 5 }] }] } } },
  { name: "arithmetic-combinator", control_behavior: { arithmetic_conditions: { first_signal: A, second_constant: 2, operation: "*", output_signal: A } }, player_description: "doubles" },
  { name: "decider-combinator", direction: 4, control_behavior: { decider_conditions: { conditions: [{ first_signal: A, comparator: ">" }], outputs: [{ signal: A }], else_outputs: [] } } },
  { name: "selector-combinator", control_behavior: { operation: "count", count_signal: A } },
  { name: "small-lamp", control_behavior: { circuit_enabled: true, circuit_condition: { first_signal: A, constant: 0, comparator: ">" } }, always_on: true },
  { name: "medium-electric-pole" },
  { name: "programmable-speaker" },
  { name: "steel-chest", bar: 3 },
];

/** The combinators of two tiles: upright as the game writes one that faces north, lying when it faces east. */
const TWO_TILES = new Set(["arithmetic-combinator", "decider-combinator", "selector-combinator"]);

const blueprint = (tags: unknown) => blueprintOf(RECORDS.map((record, index) => ({ entity_number: index + 1, position: { x: index * 4 + (record.direction === 4 ? 1 : 0.5), y: TWO_TILES.has(record.name as string) && record.direction !== 4 ? 1 : 0.5 }, ...record, ...(tags !== undefined && { tags }) })));

/** Through the source text: what the editor holds is the text, and the circuit is read from it. */
function throughSource(data: unknown) {
  const { circuit, report } = imported(data);
  const source = printCircuit(circuit);
  const parsed = analyze(source);
  expect(parsed.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  return { circuit, report, source, entities: exported(parsed.circuit!).blueprint.entities };
}

describe("tags of an entity", () => {
  it("come back from the source text as the same object, on an entity of every kind", () => {
    const { circuit, report, entities } = throughSource(blueprint(TAGS));
    expect(report.settings).toEqual([]);
    expect(circuit.entities.map((entity) => entity.kind)).toEqual(["constant", "arithmetic", "decider", "selector", "lamp", "pole", "speaker", "entity"]);
    for (const entity of entities) {
      expect(entity.tags, entity.name).toEqual(TAGS);
      // Deep equality does not see the order of the keys; the text does.
      expect(JSON.stringify(entity.tags), entity.name).toBe(JSON.stringify(TAGS));
      // After everything else of the entity, where the game has them.
      expect(Object.keys(entity).at(-1), entity.name).toBe("tags");
    }
  });

  it("are the kept data of an entity with a kind of its own, and part of it for a generic one", () => {
    const { circuit } = imported(blueprint(TAGS));
    for (const entity of circuit.entities.slice(0, 7)) expect(entity.blueprintData, entity.prototype).toBe(JSON.stringify({ tags: TAGS }));
    expect(circuit.entities[7]!.blueprintData).toBe(JSON.stringify({ bar: 3, tags: TAGS }));
  });

  it("leave an entity without them as it was: no kept data, no statement, no field", () => {
    const { circuit, source, entities } = throughSource(blueprint(undefined));
    for (const entity of circuit.entities.slice(0, 7)) expect(entity, entity.prototype).not.toHaveProperty("blueprintData");
    expect(source.match(/blueprint-data/g)).toHaveLength(1);
    for (const entity of entities) expect(entity, entity.name).not.toHaveProperty("tags");
  });

  it("are kept when they are empty, and nothing that is no object is taken for them", () => {
    expect(throughSource(blueprint({})).entities.map((entity) => entity.tags)).toEqual(RECORDS.map(() => ({})));
    for (const tags of [5, "text", [1, 2], true]) expect(importedEntity("small-lamp", { tags }), JSON.stringify(tags)).toEqual({ entity: newEntity("small-lamp"), notes: ["ignored tags"] });
    expect(importedEntity("small-lamp", { tags: null })).toEqual({ entity: newEntity("small-lamp"), notes: [] });
  });

  it("stay with an entity whose settings the editor cannot keep", () => {
    const each = { type: "virtual", name: "signal-each" };
    const { entity, notes } = importedEntity("arithmetic-combinator", { control_behavior: { arithmetic_conditions: { first_signal: A, second_constant: 1, operation: "+", output_signal: each } }, tags: TAGS });
    expect(notes).toEqual(["reset control_behavior"]);
    expect(entity).toEqual({ ...newEntity("arithmetic-combinator"), blueprintData: JSON.stringify({ tags: TAGS }) });
  });

  it("are all an entity with a kind of its own writes of its kept data", () => {
    const source = `circuit "t" {\n    small-lamp l tile (0.5, 0.5) {\n        blueprint-data = ${JSON.stringify(JSON.stringify({ always_on: true, name: "other", direction: 4, tags: { a: 1 }, recipe: "x" }))}\n    }\n}\n`;
    expect(exported(analyze(source).circuit!).blueprint.entities).toEqual([{ entity_number: 1, name: "small-lamp", position: { x: 0.5, y: 0.5 }, tags: { a: 1 } }]);
  });
});
