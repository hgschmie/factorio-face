// `blueprint-data` on every kind of entity: what a blueprint says about an entity beyond what the editor models, for a
// combinator, a lamp, a pole and a speaker the tags a mod gave it. It is text the language keeps and never looks into, of any
// length: the tags of a processor of the mod "Compakt circuits" hold a whole blueprint string (docs/factorio-audit.md 16).
import { readFileSync } from "node:fs";
import { newEntity, type Entity } from "@face/model";
import { describe, expect, it } from "vitest";
import { analyze, lex, printCircuit, printEntity, propertyNames, updateEntity, applyChanges } from "../src/index.ts";
import { circuit, idOf, valid, withoutId } from "./helpers.ts";

const TAGS = JSON.stringify({ tags: { index: 3, label: "in \"A\"", input: true, nested: { x: 0, y: -0.1 }, list: [1, "two", null], path: "a\\b", lines: "one\ntwo\ttab" } });

/** One prototype per kind, the standard one of each. */
const PROTOTYPES = ["constant-combinator", "arithmetic-combinator", "decider-combinator", "selector-combinator", "small-lamp", "small-electric-pole", "programmable-speaker", "steel-chest"];

const entity = (prototype: string, more: Partial<Entity> = {}): Entity => ({ ...newEntity(prototype), id: "e1", name: "e", position: { x: 0, y: 0 }, ...more }) as Entity;

describe("blueprint-data on every kind of entity", () => {
  it("is printed as the last statement and read back as the same text", () => {
    for (const prototype of PROTOTYPES) {
      const kept = entity(prototype, { description: "note", blueprintData: TAGS });
      const source = printCircuit({ name: "t", entities: [kept], wires: [] });
      expect(source.trimEnd().split("\n").at(-3), prototype).toBe(`        blueprint-data = ${JSON.stringify(TAGS)}`);
      const back = valid(source).circuit.entities[0]!;
      expect(withoutId(back), prototype).toEqual(withoutId(kept));
      expect(back.blueprintData, prototype).toBe(TAGS);
      expect(printCircuit(valid(source).circuit), prototype).toBe(source);
    }
  });

  it("is not written for an entity that has none, which prints as it always did", () => {
    for (const prototype of PROTOTYPES) {
      const plain = entity(prototype);
      expect(printEntity(plain), prototype).not.toContain("blueprint-data");
      expect(valid(circuit(`${prototype} e { }`)).circuit.entities[0], prototype).not.toHaveProperty("blueprintData");
    }
  });

  it("is taken by every kind and offered by the one that had it", () => {
    expect(propertyNames("entity", "steel-chest")).toContain("blueprint-data");
    for (const kind of ["constant", "arithmetic", "decider", "selector", "lamp", "pole", "speaker"] as const) expect(propertyNames(kind), kind).not.toContain("blueprint-data");
    expect(analyze(circuit('small-lamp l { blueprint-data = "{}" blueprint-data = "{}" }')).diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["duplicate-statement"]);
  });

  it("stays as it is written when the settings of the entity change, and goes when the entity has none any more", () => {
    const source = circuit(`    small-lamp l {\n        always-on = true\n        blueprint-data = ${JSON.stringify(TAGS)}\n    }`);
    const parsed = valid(source);
    const lamp = parsed.circuit.entities[0]!;
    expect(updateEntity(parsed, lamp.id, lamp)).toEqual([]);
    const off = applyChanges(source, updateEntity(parsed, lamp.id, { ...lamp, alwaysOn: false } as Entity));
    expect(off).toBe(circuit(`    small-lamp l {\n        always-on = false\n        blueprint-data = ${JSON.stringify(TAGS)}\n    }`));
    const { blueprintData: _dropped, ...without } = lamp;
    expect(applyChanges(source, updateEntity(parsed, lamp.id, without as Entity))).toBe(circuit("    small-lamp l {\n        always-on = true\n    }"));
    // A new one comes after everything else the entity says.
    const bare = valid(circuit("    decider-combinator d {\n        when virtual:signal-A > 0\n        output virtual:signal-A = 1\n    }"));
    const added = applyChanges(bare.source, updateEntity(bare, idOf(bare, "d"), { ...bare.circuit.entities[0]!, blueprintData: '{"tags":{"a":1}}' }));
    expect(added).toBe(circuit('    decider-combinator d {\n        when virtual:signal-A > 0\n        output virtual:signal-A = 1\n        blueprint-data = "{\\"tags\\":{\\"a\\":1}}"\n    }'));
  });
});

describe("the reference", () => {
  it("shows a lamp with tags that reads as it is written", () => {
    const dsl = readFileSync(new URL("../../../docs/dsl.md", import.meta.url), "utf8");
    const example = /```\n(small-lamp lamp1 [^`]*blueprint-data[^`]*)```/.exec(dsl)?.[1];
    expect(example).toBeDefined();
    const parsed = valid(circuit(example!));
    expect(JSON.parse(parsed.circuit.entities[0]!.blueprintData!)).toEqual({ tags: { ext_name: "compaktcircuit-lamp1", ext_position: { x: 0, y: -0.1 } } });
    expect(printEntity(parsed.circuit.entities[0]!)).toBe(example!.trimEnd());
  });
});

describe("a long string on one line", () => {
  // The inner circuit of a processor as its tag has it: base64 text of some hundred kilobytes, and quotes and backslashes around it.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const blueprint = `0${Array.from({ length: 200_000 }, (_, index) => alphabet[(index * 7919 + (index >> 6)) % 64]).join("")}==`;
  const data = JSON.stringify({ entity_number: 9, variation: 1, tags: { blueprint, input_values: "{}", tick: 123456, model: "a \"quoted\" name" } });
  const source = printCircuit({ name: "long", entities: [entity("small-lamp", { blueprintData: data }), entity("small-electric-pole", { id: "e2", name: "p", position: { x: 100, y: 0 } })], wires: [{ color: "red", a: { entity: "e1", side: "in" }, b: { entity: "e2", side: "io" } }] });

  it("is one token of the lexer, without an error", () => {
    const line = source.split("\n").find((text) => text.includes("blueprint-data"))!;
    expect(line.length).toBeGreaterThan(200_000);
    const { tokens, errors } = lex(source);
    expect(errors).toEqual([]);
    const strings = tokens.filter((token) => token.kind === "string").map((token) => token.to - token.from);
    expect(Math.max(...strings)).toBeGreaterThan(200_000);
  });

  it("is parsed, analyzed and printed again as the same text, character for character", () => {
    const parsed = valid(source);
    expect(parsed.diagnostics).toEqual([]);
    const [lamp, pole] = parsed.circuit.entities;
    expect(lamp!.blueprintData).toBe(data);
    expect((JSON.parse(lamp!.blueprintData!) as { tags: { blueprint: string } }).tags.blueprint).toBe(blueprint);
    expect(pole).not.toHaveProperty("blueprintData");
    expect(parsed.circuit.wires).toHaveLength(1);
    expect(printCircuit(parsed.circuit)).toBe(source);
  });

  it("is left alone by an edit of the entity around it and by an edit of another entity", () => {
    const parsed = valid(source);
    const lamp = parsed.circuit.entities[0]!;
    const changes = updateEntity(parsed, lamp.id, { ...lamp, alwaysOn: true } as Entity);
    expect(changes.reduce((sum, change) => sum + change.insert.length + (change.to - change.from), 0)).toBeLessThan(100);
    const edited = valid(applyChanges(source, changes), parsed);
    expect(edited.circuit.entities[0]).toMatchObject({ alwaysOn: true, blueprintData: data });
  });
});
