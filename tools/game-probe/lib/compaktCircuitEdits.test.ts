// What the compakt circuit probe had the editor write, without the game: the edits of compaktCircuitEdits.ts applied to the samples
// of fixture F-31 give, to the last field, the blueprints the recorded cases "editor: ..." sent to the game. A change to the
// editor that changes what it writes into a processor fails here until the probe has shown the game the new output.
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { decodeBlueprintString, type Json } from "../../../packages/blueprints/src/index.ts";
import { setEntityTable, STANDARD_ENTITY_TABLE } from "../../../packages/model/src/index.ts";
import { EDIT_INPUTS, EDITS, editCases, type EditInput } from "./compaktCircuitEdits.ts";

interface Step { readonly op: string; readonly sent?: unknown; readonly error?: string; readonly errors?: readonly string[] }
interface Case { readonly label: string; readonly editor?: { readonly from: string; readonly path: unknown; readonly warnings: readonly string[]; readonly findings: readonly string[] }; readonly steps: readonly Step[] }
interface Fixture { readonly samples: readonly { readonly name: string; readonly string: string }[]; readonly cases: readonly Case[] }

const FIXTURE = new URL("../../../tests/fixtures/game/F-31-compakt-circuit.json", import.meta.url);
const fixture = existsSync(FIXTURE) ? (JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture) : undefined;

/** As `expand` of compaktCircuitFixture.mjs, with the decoder of the package. */
function expand(data: unknown): unknown {
  const node = data as { blueprint?: { entities?: Json[] }; blueprint_book?: { blueprints?: unknown[] } };
  if (node.blueprint_book) return { ...node, blueprint_book: { ...node.blueprint_book, ...(node.blueprint_book.blueprints && { blueprints: node.blueprint_book.blueprints.map(expand) }) } };
  if (!node.blueprint?.entities) return data;
  const entity = (entry: Json): unknown => {
    const tags = entry.tags as Json | undefined;
    if (typeof tags?.blueprint !== "string") return entry;
    const decoded = decodeBlueprintString(tags.blueprint);
    if (!decoded.ok) throw new Error(decoded.message);
    return { ...entry, tags: { ...tags, blueprint: expand(decoded.data) } };
  };
  return { ...node, blueprint: { ...node.blueprint, entities: node.blueprint.entities.map(entity) } };
}

describe.skipIf(!fixture)("what the editor writes into the samples of fixture F-31", () => {
  if (!fixture) return it("is what the probe sent to the game", () => {});
  afterAll(() => setEntityTable(STANDARD_ENTITY_TABLE));
  const strings = Object.fromEntries(EDIT_INPUTS.map((name) => [name, fixture.samples.find((sample) => sample.name === name)!.string])) as Record<EditInput, string>;
  const written = editCases(strings);
  const recorded = (key: string): Case => fixture.cases.find((entry) => entry.label === `editor: ${key}`)!;

  it("has a recorded case for every edit, and no other", () => {
    expect(fixture.cases.filter((entry) => entry.editor).map((entry) => entry.label)).toEqual(EDITS.map((spec) => `editor: ${spec.key}`));
  });

  it.each(written.map((edit) => [edit.key, edit] as const))("%s: the blueprint the game was given is the one the editor writes today, with the same warnings", (key, edit) => {
    const { editor, steps } = recorded(key);
    const decoded = decodeBlueprintString(edit.string);
    expect(decoded.ok && expand(decoded.data)).toEqual(steps.filter((step) => step.op === "import").at(-1)!.sent);
    expect(editor).toEqual({ from: edit.input, path: edit.path, warnings: edit.warnings, findings: edit.findings });
  });

  it("the game and the mod built every one of them without an error", () => {
    const errors = fixture.cases.filter((entry) => entry.editor).flatMap((entry) => entry.steps.flatMap((step) => [step.error, ...(step.errors ?? [])].filter(Boolean).map((error) => `${entry.label}, ${step.op}: ${error}`)));
    expect(errors).toEqual([]);
  });
});
