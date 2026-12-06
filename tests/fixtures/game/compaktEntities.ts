// The entity table of a game with the mod "Compakt circuits" (compaktcircuit 2.2.0), for tests: the standard one and the records
// the application read from such a game for the wired entities of the mod that a blueprint can hold, copied as they were written
// (a lamp for a connection point and for a display, a constant combinator for an input, two electric poles). The processors are
// not among them: no wire connects to them, so no table read from a game has them (`unwired.ts` of the model adds them).
import standard from "../../../packages/model/data/entities-2.1.26.json" with { type: "json" };
import { parseEntityTable, type EntityTable } from "../../../packages/model/src/index.ts";

export const COMPAKT_MODULE = "compaktcircuit";

export const COMPAKT_RECORDS = [
  { name: "compaktcircuit-display", type: "lamp", displayName: "Display component", signals: { blue: "virtual:signal-blue", green: "virtual:signal-green", red: "virtual:signal-red", rgb: "virtual:signal-white" }, modules: [COMPAKT_MODULE] },
  { name: "compaktcircuit-input", type: "constant-combinator", displayName: "Input component", directions: 4, modules: [COMPAKT_MODULE] },
  { name: "compaktcircuit-internal_connector", type: "electric-pole", displayName: "Internal connector", wireReach: 64, modules: [COMPAKT_MODULE] },
  { name: "compaktcircuit-internal_iopoint", type: "electric-pole", displayName: "Input/Output pole", wireReach: 64, modules: [COMPAKT_MODULE] },
  { name: "compaktcircuit-iopoint", type: "lamp", displayName: "Input/output point", offGrid: true, selectionBox: [-0.09765625, -0.09765625, 0.09765625, 0.09765625], modules: [COMPAKT_MODULE] },
];

export const COMPAKT_ENTITY_TABLE: EntityTable = parseEntityTable({ ...standard, entities: [...standard.entities, ...COMPAKT_RECORDS] });
