// A blueprint with a processor of the mod "Compakt circuits", read as the application reads one (fixture F-31): with the data of
// a game that has the mod the processor and its connection points are in the source, and the project gets the mod switched
// on, as for every entity of a mod. With the built-in data there is nothing of it the editor knows.
import { readFileSync } from "node:fs";
import { createCatalog, type CatalogData } from "@face/catalog";
import { analyze } from "@face/language";
import { setEntityTable, STANDARD_ENTITY_TABLE } from "@face/model";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import standard from "../../../../packages/catalog/data/catalog-2.1.26.json" with { type: "json" };
import { COMPAKT_ENTITY_TABLE, COMPAKT_MODULE } from "../../../../tests/fixtures/game/compaktEntities.ts";
import { readBlueprint, type ImportModules } from "../../src/session/blueprints.ts";
import { CatalogService } from "../../src/session/catalogService.ts";
import { modulesUsedOff } from "../../src/session/moduleUse.ts";

const fixture = JSON.parse(readFileSync(new URL("../../../../tests/fixtures/game/F-31-compakt-circuit.json", import.meta.url), "utf8")) as { samples: readonly { name: string; string: string }[] };
const sample = (name: string): string => fixture.samples.find((entry) => entry.name === name)!.string;

/** In the order of the catalog. */
const GAME = ["base", "elevated-rails", "recycler", "quality", "space-age"];
const mods = [
  { name: COMPAKT_MODULE, title: "Compakt circuits", version: "2.2.0", requires: ["base", "flib"], recommends: [], featureFlags: [] },
  { name: "flib", title: "Factorio Library", version: "0.17.2", requires: ["base"], recommends: [], featureFlags: [] },
];
const data = standard as unknown as CatalogData;
const catalog = createCatalog({ ...data, modules: [...data.modules, ...mods] });

/**
 * As the session does it for an import: the modules a new project has, and on top those the circuit uses. With the mod a
 * blueprint with a processor is a list of itself and its compakt circuits; the path `[]` is the blueprint itself.
 */
function read(text: string, select?: readonly number[]) {
  const services = new CatalogService(catalog, GAME);
  const modulesOf = (source: string): ImportModules => ({ modules: services.withModulesOn(modulesUsedOff(source, services)) ?? services.requested, switchedOn: [] });
  return readBlueprint(text, services.instruments, select, modulesOf);
}

describe("a blueprint with a processor", () => {
  describe("with the data of a game that has the mod", () => {
    beforeAll(() => setEntityTable(COMPAKT_ENTITY_TABLE));
    afterAll(() => setEntityTable(STANDARD_ENTITY_TABLE));

    it("opens with the processor and its connection points, and with the mod switched on", () => {
      const reading = read(sample("wired"), []);
      expect(reading.kind).toBe("blueprint");
      if (reading.kind !== "blueprint") return;
      const { source, entities, total, modules } = reading.blueprint;
      expect([entities, total]).toEqual([19, 19]);
      expect(modules).toEqual([...GAME, COMPAKT_MODULE]);
      expect(source).toContain("compaktcircuit-processor compaktcircuit_processor1 at (");
      expect(source.match(/compaktcircuit-iopoint lamp\d+ at/g)).toHaveLength(16);
      const parsed = analyze(source);
      expect(parsed.diagnostics).toEqual([]);
    });

    it("warns about the processor while the mod is off, by the mod's title", () => {
      const reading = read(sample("processor_1x1"), []);
      const services = new CatalogService(catalog, GAME);
      expect(reading.kind === "blueprint" && modulesUsedOff(reading.blueprint.source, services)).toEqual([COMPAKT_MODULE]);
      expect(services.entityWarning("compaktcircuit-processor_1x1")).toContain("Compakt circuits");
      expect(services.offersPrototype("compaktcircuit-processor_1x1")).toBe(false);
      // Not offered for building with the mod on either: a new one would have no circuit.
      expect(new CatalogService(catalog, [...GAME, COMPAKT_MODULE]).entities().entries.map((entry) => entry.prototype).filter((name) => name.includes("processor"))).toEqual([]);
    });
  });

  it("has nothing the editor knows with the built-in data", () => {
    expect(read(sample("processor"))).toMatchObject({ kind: "error", message: expect.stringContaining("The editor knows none of the 17 entities of this blueprint") as unknown });
  });
});
