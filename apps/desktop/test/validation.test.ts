import { STANDARD_SIGNAL_KINDS } from "@face/model";
import { describe, expect, it } from "vitest";
import { BOOK_FILE_NAME, LIMITS, type ProjectData } from "../src/ipc.ts";
import {
  manifestFileContent,
  hiddenItemCount,
  parseAppSettingsFile,
  parseArchiveEntryName,
  parseBoolean,
  parseCircuitFileName,
  parseExampleFileName,
  parseExportBlueprintRequest,
  parseGameDirectory,
  parseHiddenItemsFile,
  parseHiddenModuleItems,
  parseManifest,
  parseManifestFile,
  parseProjectBook,
  parseProjectData,
  parseProjectPath,
  parseRecentProjects,
  parseSaveProjectRequest,
  ValidationError,
  withProjectExtension,
} from "../src/validation.ts";

const manifest = { formatVersion: 1, name: "Demo", gameVersion: "2.1.25", modules: ["base", "space-age"], customSignalGroups: [], circuits: ["main.face"] };
const data: ProjectData = { manifest: { ...manifest, formatVersion: 1 }, files: [{ name: "main.face", source: 'circuit "Demo" {\n}\n' }] };

describe("project paths", () => {
  it("accepts absolute, normalized paths of project files", () => {
    for (const path of ["/Users/someone/projects/demo.faceproj", "/Users/someone/My circuits/a.b.faceproj", "/demo.FACEPROJ"]) expect(parseProjectPath(path)).toBe(path);
  });

  it.each([
    ["relative/demo.faceproj"],
    ["./demo.faceproj"],
    ["../demo.faceproj"],
    [""],
    ["/a/../b.faceproj"],
    ["/a/./b.faceproj"],
    ["/a//b.faceproj"],
    ["/a/b\0c.faceproj"],
    ["~/demo.faceproj"],
    [42],
    [null],
    [undefined],
    [{}],
    [["/a.faceproj"]],
    ["/" + "a".repeat(LIMITS.pathLength) + ".faceproj"],
  ])("rejects %j", (value) => {
    expect(() => parseProjectPath(value)).toThrow(ValidationError);
  });

  const notProjectFiles = ["/Users/someone/projects/demo", "/projects/demo/", "/", "/etc/passwd", "/a/demo.faceproj/", "/a/demo.faceproj.txt", "/a/demo.zip", "/a/.faceproj", "/a/faceproj"];
  it.each(notProjectFiles.map((path) => [path]))("rejects %j, which does not name a project file", (value) => {
    expect(() => parseProjectPath(value)).toThrow(/Not a face project file/);
  });

  it("appends the extension only where it is missing", () => {
    expect(withProjectExtension("/projects/demo")).toBe("/projects/demo.faceproj");
    expect(withProjectExtension("/projects/demo.v2")).toBe("/projects/demo.v2.faceproj");
    expect(withProjectExtension("/projects/demo.faceproj")).toBe("/projects/demo.faceproj");
    expect(withProjectExtension("/projects/demo.FaceProj")).toBe("/projects/demo.FaceProj");
    expect(parseProjectPath(withProjectExtension("/projects/demo"))).toBe("/projects/demo.faceproj");
  });
});

describe("example file names", () => {
  it("accepts plain names of project files", () => {
    for (const name of ["Feedback example.faceproj", "a.faceproj", "Zähler (2).faceproj", "v1.2.faceproj", "DEMO.FACEPROJ"]) expect(parseExampleFileName(name)).toBe(name);
  });

  it.each([
    ["sub/a.faceproj"],
    ["/examples/a.faceproj"],
    ["../a.faceproj"],
    ["..\\a.faceproj"],
    ["sub\\a.faceproj"],
    ["C:a.faceproj"],
    ["a.faceproj:stream"],
    ["a..faceproj"],
    [".."],
    ["."],
    [".faceproj"],
    [".hidden.faceproj"],
    ["a.faceproj\0"],
    ["a\nb.faceproj"],
    ["a.faceproj/"],
    ["a"],
    ["a.zip"],
    ["a.faceproj.txt"],
    [""],
    ["a".repeat(LIMITS.exampleFileNameLength) + ".faceproj"],
    [42],
    [null],
    [undefined],
    [["a.faceproj"]],
    [{ file: "a.faceproj" }],
  ])("rejects %j", (value) => {
    expect(() => parseExampleFileName(value)).toThrow(ValidationError);
  });
});

describe("circuit file names", () => {
  it("accepts plain .face names", () => {
    for (const name of ["main.face", "My circuit 2.face", "a_b-c.v2.face"]) expect(parseCircuitFileName(name)).toBe(name);
  });

  it.each([["../main.face"], ["sub/main.face"], ["sub\\main.face"], ["/etc/main.face"], [".face"], [".hidden.face"], ["main.txt"], ["main.face "], ["a..b.face"], ["main.face\n"], ["nul\0.face"], ["x".repeat(200) + ".face"], [7]])(
    "rejects %j",
    (value) => {
      expect(() => parseCircuitFileName(value)).toThrow(ValidationError);
    },
  );
});

describe("the entry of the blueprint book", () => {
  it("is no circuit file name, and no circuit file name is the entry", () => {
    expect(BOOK_FILE_NAME).toBe("book.txt");
    expect(() => parseCircuitFileName(BOOK_FILE_NAME)).toThrow(/must end in \.face/);
    expect(parseArchiveEntryName(BOOK_FILE_NAME)).toBe("root");
  });
});

describe("project file entry names", () => {
  it("accepts root entries and tolerates entries below assets/", () => {
    for (const name of ["face.json", "main.face", "notes.txt", ".DS_Store", "assets"]) expect(parseArchiveEntryName(name)).toBe("root");
    for (const name of ["assets/", "assets/icon.png", "assets/sub/icon.png"]) expect(parseArchiveEntryName(name)).toBe("assets");
  });

  const unsafe = ["", "../main.face", "..", "a..b.face", "sub/main.face", "sub/", "/main.face", "/assets/icon.png", "sub\\main.face", "C:main.face", "c:\\main.face", "main\0.face"];
  const unsafeAssets = ["assets/../main.face", "assets/..\\x", "Assets/icon.png", "assets/a\0b"];
  it.each([...unsafe, ...unsafeAssets].map((name) => [name]))("rejects %j", (name) => {
    expect(() => parseArchiveEntryName(name)).toThrow(ValidationError);
  });

  it("does not repeat an oversized name in the message", () => {
    expect(() => parseArchiveEntryName("/" + "x".repeat(60_000))).toThrow(/^.{0,200}$/);
  });
});

describe("manifest", () => {
  it("accepts a valid manifest and drops unknown fields that arrive over IPC", () => {
    expect(parseManifest({ ...manifest, extra: "ignored" })).toEqual(manifest);
    expect(parseManifest({ ...manifest, extras: {} })).toEqual(manifest);
  });

  it("keeps unknown top-level fields of face.json in extras and writes them back at the top level", () => {
    const onDisk = { ...manifest, layout: { zoom: 1.5, panels: ["dock", null] }, futureFlag: true, extras: "a field that happens to be called extras" };
    const parsed = parseManifestFile(onDisk).manifest;
    expect(parsed).toEqual({ ...manifest, extras: { layout: { zoom: 1.5, panels: ["dock", null] }, futureFlag: true, extras: "a field that happens to be called extras" } });
    expect(manifestFileContent(parsed)).toEqual(onDisk);
    // The in-memory form survives the IPC validation unchanged, and a file without unknown fields has no extras.
    expect(parseManifest(parsed)).toEqual(parsed);
    expect(parseManifestFile(manifest).manifest).toEqual(manifest);
    expect(Object.keys(manifestFileContent(parsed)).slice(0, 6)).toEqual(["formatVersion", "name", "gameVersion", "modules", "customSignalGroups", "circuits"]);
  });

  it("keeps a __proto__ field as data without touching any prototype", () => {
    const parsed = parseManifestFile(JSON.parse(`{ "formatVersion": 1, "name": "Demo", "gameVersion": "2.1.25", "modules": [], "circuits": ["main.face"], "__proto__": { "polluted": true }, "nested": { "__proto__": { "polluted": true } } }`)).manifest;
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((parsed as unknown as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(parsed.extras!)).toEqual(["__proto__", "nested"]);
    expect(JSON.stringify(manifestFileContent(parsed))).toContain('"__proto__":{"polluted":true}');
  });

  it("validates known fields of face.json as strictly as before", () => {
    expect(() => parseManifestFile({ ...manifest, circuits: ["../main.face"], note: "x" })).toThrow(ValidationError);
    expect(() => parseManifestFile({ ...manifest, formatVersion: 4 })).toThrow(/Unsupported project format version: 4/);
    expect(() => parseManifestFile([])).toThrow(ValidationError);
  });

  it.each([
    ["extras that are not an object", { ...manifest, extras: ["x"] }],
    ["extras that redefine a known field", { ...manifest, extras: { name: "Other" } }],
    ["extras with a function", { ...manifest, extras: { run: () => 1 } }],
    ["extras with a non-finite number", { ...manifest, extras: { value: Number.POSITIVE_INFINITY } }],
    ["extras with a class instance", { ...manifest, extras: { when: new Date(0) } }],
    ["extras with an empty field name", { ...manifest, extras: { "": 1 } }],
    ["extras with a control character in a field name", { ...manifest, extras: { "a\u0000b": 1 } }],
    ["extras nested too deeply", { ...manifest, extras: { deep: Array.from({ length: LIMITS.manifestExtrasDepth + 2 }).reduce<unknown>((inner) => [inner], 1) } }],
    ["oversized extras", { ...manifest, extras: { blob: "x".repeat(LIMITS.manifestBytes) } }],
  ])("rejects %s", (_name, value) => {
    expect(() => parseManifest(value)).toThrow(ValidationError);
  });

  it("takes an optional record of the game and the mods a project was made with, and writes it back as a known field", () => {
    const gameMods = { gameVersion: "2.1.25", mods: [{ name: "base", version: "2.1.25" }, { name: "Some Mod_2.x", version: "1.2.3" }] };
    expect(parseManifest(manifest)).not.toHaveProperty("gameMods");
    expect(parseManifest({ ...manifest, gameMods })).toEqual({ ...manifest, gameMods });
    expect(parseManifest({ ...manifest, gameMods: { gameVersion: "2.1.25", mods: [] } }).gameMods).toEqual({ gameVersion: "2.1.25", mods: [] });
    // What is not part of the record is dropped from it; unknown fields beside it stay unknown fields.
    const parsed = parseManifestFile({ ...manifest, gameMods: { ...gameMods, note: "x", mods: gameMods.mods.map((mod) => ({ ...mod, enabled: true })) }, later: true }).manifest;
    expect(parsed).toEqual({ ...manifest, gameMods, extras: { later: true } });
    expect(Object.keys(manifestFileContent(parsed))).toEqual(["formatVersion", "name", "gameVersion", "modules", "customSignalGroups", "circuits", "gameMods", "later"]);
    const many = { gameVersion: "2.1.25", mods: Array.from({ length: LIMITS.projectMods }, (_, index) => ({ name: `mod-${index}`, version: "0.0.1" })) };
    expect(parseManifest({ ...manifest, gameMods: many }).gameMods?.mods).toHaveLength(LIMITS.projectMods);
  });

  it.each([
    ["not an object", ["base"]],
    ["without a game version", { mods: [] }],
    ["with a game version that is none", { gameVersion: "latest", mods: [] }],
    ["without a list", { gameVersion: "2.1.25" }],
    ["with a mod that is a name alone", { gameVersion: "2.1.25", mods: ["base"] }],
    ["with a mod without a version", { gameVersion: "2.1.25", mods: [{ name: "base" }] }],
    ["with a version that is none", { gameVersion: "2.1.25", mods: [{ name: "base", version: "1.0" }] }],
    ["with an empty name", { gameVersion: "2.1.25", mods: [{ name: "", version: "1.0.0" }] }],
    ["with a control character in a name", { gameVersion: "2.1.25", mods: [{ name: "a\u001bb", version: "1.0.0" }] }],
    ["with a name that is too long", { gameVersion: "2.1.25", mods: [{ name: "x".repeat(LIMITS.identifierLength + 1), version: "1.0.0" }] }],
    ["with a mod twice", { gameVersion: "2.1.25", mods: [{ name: "a", version: "1.0.0" }, { name: "a", version: "1.0.1" }] }],
    ["with too many mods", { gameVersion: "2.1.25", mods: Array.from({ length: LIMITS.projectMods + 1 }, (_, index) => ({ name: `mod-${index}`, version: "0.0.1" })) }],
  ])("rejects a record of the mods %s", (_name, gameMods) => {
    expect(() => parseManifest({ ...manifest, gameMods })).toThrow(ValidationError);
    expect(() => parseManifestFile({ ...manifest, gameMods })).toThrow(ValidationError);
    expect(() => parseManifest({ ...manifest, extras: { gameMods } })).toThrow(ValidationError);
  });

  it("takes an optional wire reach from 0 (unlimited) to 64 tiles, fractions included, and leaves an absent one absent", () => {
    expect(parseManifest(manifest)).not.toHaveProperty("wireReach");
    expect(parseManifestFile(manifest).manifest).not.toHaveProperty("wireReach");
    for (const wireReach of [0, 0.5, 9, 12.5, 64]) {
      expect(parseManifest({ ...manifest, wireReach })).toEqual({ ...manifest, wireReach });
      // In face.json it is a known field, not one of the unknown ones, and it is written back after the others.
      const parsed = parseManifestFile({ ...manifest, wireReach, later: true }).manifest;
      expect(parsed).toEqual({ ...manifest, wireReach, extras: { later: true } });
      expect(Object.keys(manifestFileContent(parsed))).toEqual(["formatVersion", "name", "gameVersion", "modules", "customSignalGroups", "circuits", "wireReach", "later"]);
    }
  });

  it.each([
    ["below the range", -1, 0],
    ["just below the range", -0.5, 0],
    ["above the range", 64.5, 64],
    ["the old maximum", 100, 64],
  ])("brings a wire reach that is %s into the range", (_name, wireReach, expected) => {
    expect(parseManifest({ ...manifest, wireReach })).toEqual({ ...manifest, wireReach: expected });
    expect(parseManifestFile({ ...manifest, wireReach }).manifest).toEqual({ ...manifest, wireReach: expected });
  });

  it.each([
    ["not finite", Number.POSITIVE_INFINITY],
    ["not a number", Number.NaN],
    ["a string", "9"],
    ["null", null],
    ["an array", [9]],
  ])("rejects a wire reach that is %s", (_name, wireReach) => {
    expect(() => parseManifest({ ...manifest, wireReach })).toThrow("Wire reach must be a number");
    expect(() => parseManifestFile({ ...manifest, wireReach })).toThrow(ValidationError);
    expect(() => parseManifest({ ...manifest, extras: { wireReach } })).toThrow(ValidationError);
  });

  it("accepts custom signal groups", () => {
    const groups = [{ id: "g1", name: "Mine", enabled: true, signals: [{ name: "alpha", icon: "alpha.png" }, { name: "beta" }] }];
    expect(parseManifest({ ...manifest, customSignalGroups: groups }).customSignalGroups).toEqual(groups);
    expect(() => parseManifest({ ...manifest, customSignalGroups: [{ id: "g1", name: "Mine", enabled: true, signals: [{ name: "alpha", icon: "../alpha.png" }] }] })).toThrow(ValidationError);
  });

  it.each([
    ["a version of a later build", { ...manifest, formatVersion: 4 }],
    ["a version that is none", { ...manifest, formatVersion: "1" }],
    ["no version", { ...manifest, formatVersion: undefined }],
    ["missing name", { ...manifest, name: undefined }],
    ["empty name", { ...manifest, name: "" }],
    ["oversized name", { ...manifest, name: "n".repeat(LIMITS.projectNameLength + 1) }],
    ["control characters in name", { ...manifest, name: "a\u0007b" }],
    ["circuits not an array", { ...manifest, circuits: "main.face" }],
    ["traversal in circuits", { ...manifest, circuits: ["../main.face"] }],
    ["duplicate circuits ignoring case", { ...manifest, circuits: ["main.face", "MAIN.face"] }],
    ["too many circuits", { ...manifest, circuits: Array.from({ length: LIMITS.circuitFiles + 1 }, (_, i) => `c${i}.face`) }],
    ["non-string module", { ...manifest, modules: [1] }],
    ["not an object", "manifest"],
    ["null", null],
  ])("rejects %s", (_name, value) => {
    expect(() => parseManifest(value)).toThrow(ValidationError);
  });
});

describe("format version", () => {
  it("takes both versions this build reads, over IPC and from face.json, and keeps what it was given", () => {
    for (const formatVersion of [1, 2]) {
      expect(parseManifest({ ...manifest, formatVersion }).formatVersion).toBe(formatVersion);
      expect(parseManifestFile({ ...manifest, formatVersion })).toEqual({ manifest: { ...manifest, formatVersion } });
    }
  });

  it("writes the version from the presence of a book, whatever the manifest says", () => {
    for (const formatVersion of [1, 2] as const) {
      expect(manifestFileContent({ ...manifest, formatVersion })).toEqual(manifest);
      expect(manifestFileContent({ ...manifest, formatVersion }, {})).toEqual({ ...manifest, formatVersion: 2, book: { file: "book.txt" } });
      expect(manifestFileContent({ ...manifest, formatVersion }, { origin: [2, 0] })).toEqual({ ...manifest, formatVersion: 2, book: { file: "book.txt", origin: [2, 0] } });
    }
  });
});

describe("kept blueprint and compakt circuit origin of a project", () => {
  const string = "0eNqVkMEKwjAQRH9l2XMQe1DBq78h";
  const deepest = Array.from({ length: LIMITS.compaktOriginDepth }, () => LIMITS.compaktOriginIndex);

  it("takes the kind and the processors beside the string and the origin, and nothing else", () => {
    expect(parseProjectBook({ string, kind: "blueprint" })).toEqual({ string, kind: "blueprint" });
    expect(parseProjectBook({ string, kind: "blueprint", processors: [8, 3] })).toEqual({ string, kind: "blueprint", processors: [8, 3] });
    expect(parseProjectBook({ string, origin: [2, 0], processors: deepest, way: ["a"], blueprint: "0eNq" })).toEqual({ string, origin: [2, 0], processors: deepest });
    expect(Object.keys(parseProjectBook({ processors: [1], origin: [0], string }))).toEqual(["string", "origin", "processors"]);
    for (const book of [{ string, kind: "blueprint" as const, processors: [0] }, { string, origin: [1], processors: [2] }]) {
      expect(parseProjectData({ ...data, book })).toEqual({ ...data, book });
      expect(parseSaveProjectRequest({ path: null, data: { ...data, book } }).data.book).toEqual(book);
    }
  });

  it.each([
    ["a kind that is not blueprint", { kind: "book" }, /kind of the kept item/],
    ["a kind that is no text", { kind: true }, /kind of the kept item/],
    ["a kept blueprint with an origin in a book", { kind: "blueprint", origin: [0] }, /no origin in a book/],
    ["processors that are no list", { processors: "8" }, /processors of the origin/i],
    ["processors in a book without its blueprint", { processors: [1] }, /need the blueprint of the book/],
    ["no processors", { processors: [] }, /must not be empty/],
    ["too many processors", { processors: [...deepest, 0] }, /processors of the origin/i],
    ["a fraction", { processors: [1.5] }, /whole numbers/],
    ["a negative position", { processors: [-1] }, /whole numbers/],
    ["a text", { processors: ["1"] }, /whole numbers/],
    ["a position that JSON cannot hold", { processors: [Number.NaN] }, /whole numbers/],
    ["a position beyond the limit", { processors: [LIMITS.compaktOriginIndex + 1] }, /whole numbers/],
  ])("refuses %s", (_name, fields, message) => {
    expect(() => parseProjectBook({ string, ...fields })).toThrow(message);
    expect(() => parseProjectData({ ...data, book: { string, ...fields } })).toThrow(ValidationError);
    expect(() => parseManifestFile({ ...manifest, formatVersion: 3, book: { file: "book.txt", ...fields } })).toThrow(message);
  });

  it("writes version 3 for a kept blueprint or processors in the origin, and versions 1 and 2 as before", () => {
    for (const formatVersion of [1, 2, 3] as const) {
      expect(manifestFileContent({ ...manifest, formatVersion })).toEqual(manifest);
      expect(manifestFileContent({ ...manifest, formatVersion }, { origin: [2, 0] })).toEqual({ ...manifest, formatVersion: 2, book: { file: "book.txt", origin: [2, 0] } });
      expect(manifestFileContent({ ...manifest, formatVersion }, { kind: "blueprint" })).toEqual({ ...manifest, formatVersion: 3, book: { file: "book.txt", kind: "blueprint" } });
      expect(manifestFileContent({ ...manifest, formatVersion }, { kind: "blueprint", processors: [8] })).toEqual({ ...manifest, formatVersion: 3, book: { file: "book.txt", kind: "blueprint", processors: [8] } });
      expect(manifestFileContent({ ...manifest, formatVersion }, { origin: [1], processors: [8, 3] })).toEqual({ ...manifest, formatVersion: 3, book: { file: "book.txt", origin: [1], processors: [8, 3] } });
    }
    // The same text as a build before compakt circuits wrote: the keys in their order, nothing added.
    expect(JSON.stringify(manifestFileContent({ ...manifest, formatVersion: 1 }, { origin: [2, 0] }))).toBe(JSON.stringify({ ...manifest, formatVersion: 2, book: { file: "book.txt", origin: [2, 0] } }));
  });

  it("reads face.json of version 3, and what it is for in a file of an older version", () => {
    expect(parseManifestFile({ ...manifest, formatVersion: 3 })).toEqual({ manifest: { ...manifest, formatVersion: 3 } });
    for (const formatVersion of [1, 2, 3]) {
      expect(parseManifestFile({ ...manifest, formatVersion, book: { file: "book.txt", kind: "blueprint", processors: [8] } })).toEqual({ manifest: { ...manifest, formatVersion }, book: { kind: "blueprint", processors: [8] } });
    }
  });
});

describe("blueprint book of a project", () => {
  const string = "0eNqVkMEKwjAQRH9l2XMQe1DBq78h";
  const deepest = Array.from({ length: LIMITS.bookOriginDepth }, () => LIMITS.bookOriginIndex);

  it("takes a blueprint string with or without an origin, and nothing else of the book", () => {
    expect(parseProjectBook({ string })).toEqual({ string });
    expect(parseProjectBook({ string })).not.toHaveProperty("origin");
    expect(parseProjectBook({ string, origin: [2, 0] })).toEqual({ string, origin: [2, 0] });
    expect(parseProjectBook({ string, origin: deepest, file: "/etc/passwd", label: "x" })).toEqual({ string, origin: deepest });
    const longest = "0" + "A".repeat(LIMITS.blueprintStringLength - 1);
    expect(parseProjectBook({ string: longest }).string).toHaveLength(LIMITS.blueprintStringLength);
    expect(() => parseProjectBook({ string: longest + "A" })).toThrow(/too long/);
  });

  it.each([
    ["an empty string", ""],
    ["the version character alone", "0"],
    ["another version character", "1eNqVkMEK"],
    ["plain JSON", '{"blueprint_book":{}}'],
    ["a line break at the end", `${string}\n`],
    ["a blank", "0eNqV kMEK"],
    ["characters outside base64", "0eNqV-kMEK_"],
    ["too much padding", "0eNqV==="],
    ["a number", 5],
    ["nothing", undefined],
    ["null", null],
  ])("refuses %s as the string of the book", (_name, value) => {
    expect(() => parseProjectBook({ string: value })).toThrow(ValidationError);
    expect(() => parseProjectData({ ...data, book: { string: value } })).toThrow(ValidationError);
  });

  it.each([
    ["an empty list", []],
    ["no list", 2],
    ["null", null],
    ["an object", { 0: 2, length: 1 }],
    ["a negative position", [-1]],
    ["a fraction", [1.5]],
    ["a number as text", ["2"]],
    ["a position that is not a number", [Number.NaN]],
    ["an infinite position", [Number.POSITIVE_INFINITY]],
    ["a nested list", [[2]]],
    ["a position beyond the limit", [0, LIMITS.bookOriginIndex + 1]],
    ["more positions than the limit", [...deepest, 0]],
  ])("refuses %s as the origin", (_name, origin) => {
    expect(() => parseProjectBook({ string, origin })).toThrow(/origin in the blueprint book/);
    expect(() => parseProjectData({ ...data, book: { string, origin } })).toThrow(ValidationError);
    expect(() => parseManifestFile({ ...manifest, book: { file: "book.txt", origin } })).toThrow(/origin in the blueprint book/);
  });

  it.each([["null", null], ["a string", string], ["a list", [{ string }]], ["a number", 0]])("refuses %s as the book", (_name, book) => {
    expect(() => parseProjectBook(book)).toThrow("The blueprint book must be an object");
    expect(() => parseProjectData({ ...data, book })).toThrow(ValidationError);
    expect(() => parseManifestFile({ ...manifest, book })).toThrow("The blueprint book of the manifest must be an object");
  });

  it("is part of the project data and of a save request, and absent when the project has none", () => {
    expect(parseProjectData(data)).not.toHaveProperty("book");
    expect(parseProjectData({ ...data, book: undefined })).not.toHaveProperty("book");
    for (const book of [{ string }, { string, origin: [0] }]) {
      expect(parseProjectData({ ...data, book })).toEqual({ ...data, book });
      expect(parseSaveProjectRequest({ path: null, data: { ...data, book } }).data.book).toEqual(book);
    }
  });

  it("is not part of the manifest in memory: one that arrives there over IPC is dropped, one among the unknown fields is refused", () => {
    expect(parseManifest({ ...manifest, book: { file: "book.txt", origin: [1] } })).toEqual(manifest);
    expect(() => parseManifest({ ...manifest, extras: { book: { file: "book.txt" } } })).toThrow(/must not redefine "book"/);
  });

  it("is a known field of face.json that names the entry and holds the origin, in a file of either version", () => {
    for (const formatVersion of [1, 2]) {
      expect(parseManifestFile({ ...manifest, formatVersion, book: { file: "book.txt" } })).toEqual({ manifest: { ...manifest, formatVersion }, book: {} });
      expect(parseManifestFile({ ...manifest, formatVersion, book: { file: "book.txt", origin: [2, 0] } })).toEqual({ manifest: { ...manifest, formatVersion }, book: { origin: [2, 0] } });
    }
    expect(parseManifestFile({ ...manifest, book: { file: "book.txt", note: "x" }, later: true })).toEqual({ manifest: { ...manifest, extras: { later: true } }, book: {} });
    // Written back after the other known fields and before the unknown ones.
    const content = manifestFileContent({ ...data.manifest, wireReach: 12, extras: { later: true } }, { origin: [1] });
    expect(Object.keys(content)).toEqual(["formatVersion", "name", "gameVersion", "modules", "customSignalGroups", "circuits", "wireReach", "book", "later"]);
    expect(parseManifestFile(content)).toEqual({ manifest: { ...manifest, formatVersion: 2, wireReach: 12, extras: { later: true } }, book: { origin: [1] } });
  });

  it.each([["no entry", undefined], ["a circuit", "main.face"], ["the manifest", "face.json"], ["another file", "other.txt"], ["another case", "Book.txt"], ["a path", "../book.txt"], ["a list", ["book.txt"]]])(
    "refuses a manifest whose book names %s",
    (_name, file) => {
      expect(() => parseManifestFile({ ...manifest, book: { file } })).toThrow(/the manifest names another one/);
    },
  );
});

describe("project data and save requests", () => {
  it("accepts matching manifest and files", () => {
    expect(parseProjectData(data)).toEqual(data);
    expect(parseSaveProjectRequest({ path: null, data })).toEqual({ path: null, data });
    expect(parseSaveProjectRequest({ path: "/projects/demo.faceproj", data }).path).toBe("/projects/demo.faceproj");
  });

  it("rejects files that the manifest does not list, missing files and duplicates", () => {
    expect(() => parseProjectData({ manifest, files: [...data.files, { name: "extra.face", source: "" }] })).toThrow(ValidationError);
    expect(() => parseProjectData({ manifest, files: [] })).toThrow(ValidationError);
    expect(() => parseProjectData({ manifest: { ...manifest, circuits: ["main.face", "b.face"] }, files: [data.files[0], data.files[0]] })).toThrow(ValidationError);
    expect(() => parseProjectData({ manifest, files: [{ name: "../main.face", source: "" }] })).toThrow(ValidationError);
  });

  it("bounds the source size and requires string sources", () => {
    expect(() => parseProjectData({ manifest, files: [{ name: "main.face", source: "x".repeat(LIMITS.circuitSourceLength + 1) }] })).toThrow(/too large/);
    expect(() => parseProjectData({ manifest, files: [{ name: "main.face", source: 5 }] })).toThrow(ValidationError);
  });

  it("rejects save requests with a relative or missing path, or one that is not a project file", () => {
    expect(() => parseSaveProjectRequest({ path: "demo.faceproj", data })).toThrow(ValidationError);
    expect(() => parseSaveProjectRequest({ path: "/projects/demo", data })).toThrow(ValidationError);
    expect(() => parseSaveProjectRequest({ path: "/Users/someone/.zshrc", data })).toThrow(ValidationError);
    expect(() => parseSaveProjectRequest({ data })).toThrow(ValidationError);
    expect(() => parseSaveProjectRequest("save")).toThrow(ValidationError);
  });

  it("checks booleans strictly", () => {
    expect(parseBoolean(true, "flag")).toBe(true);
    expect(() => parseBoolean("true", "flag")).toThrow(ValidationError);
  });
});

describe("blueprint export requests", () => {
  const text = "0eNqVkMEKwjAQRH9l2XMQe1DBq78h";

  it("accepts a blueprint string with the name of the project, and nothing else of the request", () => {
    expect(parseExportBlueprintRequest({ name: "Feedback example", text })).toEqual({ name: "Feedback example", text });
    for (const padded of ["0QQ==", "0QUI=", "0QUJD", "0a+/9"]) expect(parseExportBlueprintRequest({ name: "n", text: padded }).text).toBe(padded);
    // A path next to them is not part of the request: where the file goes is for the save dialog to say.
    expect(parseExportBlueprintRequest({ name: "n", text, path: "/etc/passwd", directory: "/etc" })).toEqual({ name: "n", text });
  });

  it("takes a string up to the limit of the importer and no longer one", () => {
    const longest = "0" + "A".repeat(LIMITS.blueprintStringLength - 1);
    expect(parseExportBlueprintRequest({ name: "n", text: longest }).text).toHaveLength(LIMITS.blueprintStringLength);
    expect(() => parseExportBlueprintRequest({ name: "n", text: longest + "A" })).toThrow(/too long/);
  });

  it.each([
    ["an empty string", ""],
    ["the version character alone", "0"],
    ["another version character", "1eNqVkMEK"],
    ["plain JSON", '{"blueprint":{}}'],
    ["a line break at the end", `${text}\n`],
    ["a line break inside", `0eNqV\nkMEK`],
    ["a blank", "0eNqV kMEK"],
    ["a path", "0/../../etc/passwd\0"],
    ["characters outside base64", "0eNqV-kMEK_"],
    ["padding in the middle", "0eN=qV"],
    ["too much padding", "0eNqV==="],
    ["a script", "0<script>"],
    ["a number", 5],
    ["nothing", undefined],
    ["an object", { toString: () => text }],
  ])("refuses %s as the text", (_name, value) => {
    expect(() => parseExportBlueprintRequest({ name: "n", text: value })).toThrow(ValidationError);
  });

  it.each([
    ["no name", undefined],
    ["an empty name", ""],
    ["a name with a line break", "a\nb"],
    ["a name with a NUL", "a\0b"],
    ["an oversized name", "n".repeat(LIMITS.projectNameLength + 1)],
    ["a name that is no string", ["n"]],
  ])("refuses %s", (_name, name) => {
    expect(() => parseExportBlueprintRequest({ name, text })).toThrow(ValidationError);
  });

  it.each([["a string", text], ["null", null], ["an array", [{ name: "n", text }]], ["nothing", undefined]])("refuses %s as the request", (_name, value) => {
    expect(() => parseExportBlueprintRequest(value)).toThrow(ValidationError);
  });
});

describe("recent projects file", () => {
  const entry = { path: "/projects/demo.faceproj", name: "Demo", openedAt: "2026-11-11T12:00:00.000Z" };

  it("keeps valid entries and drops malformed ones and duplicates", () => {
    const parsed = parseRecentProjects([entry, { ...entry, path: "relative" }, { ...entry, openedAt: "yesterday" }, entry, "junk", null, { ...entry, path: "/projects/other.faceproj" }]);
    expect(parsed).toEqual([entry, { ...entry, path: "/projects/other.faceproj" }]);
  });

  it("keeps an entry that points at a project directory of the dropped format; opening it reports the problem", () => {
    const old = { ...entry, path: "/projects/old-directory" };
    expect(parseRecentProjects([old])).toEqual([old]);
    expect(() => parseProjectPath(old.path)).toThrow(/Not a face project file/);
  });

  it("returns an empty list for anything that is not an array and caps the length", () => {
    expect(parseRecentProjects({ entry })).toEqual([]);
    expect(parseRecentProjects(Array.from({ length: 50 }, (_, i) => ({ ...entry, path: `/projects/p${i}.faceproj` })))).toHaveLength(LIMITS.recentProjects);
  });
});

describe("application settings", () => {
  it("accepts a game folder that is an absolute, normalized path", () => {
    for (const folder of ["/Applications/factorio.app", "/Users/someone/Library/Application Support/Steam/steamapps/common/Factorio", "/"]) expect(parseGameDirectory(folder)).toBe(folder);
  });

  const notFolders = ["relative/folder", "./factorio", "/a/../factorio", "/a//factorio", "/a/b\0c", "", 42, null, undefined, {}, "/" + "a".repeat(LIMITS.pathLength)];
  it.each(notFolders.map((value) => [value]))("rejects the game folder %j", (value) => {
    expect(() => parseGameDirectory(value)).toThrow(/^Game folder /);
    expect(() => parseGameDirectory(value)).toThrow(ValidationError);
  });

  it("reads the settings file", () => {
    expect(parseAppSettingsFile({ version: 1, gameDirectory: "/Applications/factorio.app" })).toEqual({ gameDirectory: "/Applications/factorio.app", hidden: [] });
    expect(parseAppSettingsFile({ version: 1, gameDirectory: null })).toEqual({ gameDirectory: null, hidden: [] });
    expect(parseAppSettingsFile({ version: 1 })).toEqual({ gameDirectory: null, hidden: [] });
    expect(parseAppSettingsFile({ version: 1, gameDirectory: "/games/factorio", unknown: { nested: true } })).toEqual({ gameDirectory: "/games/factorio", hidden: [] });
  });

  const folder = "/games/factorio";
  const damaged = [undefined, null, [], "text", {}, { version: 2, gameDirectory: folder }, { version: "1", gameDirectory: folder }, { version: 1, gameDirectory: "games/factorio" }, { version: 1, gameDirectory: [folder] }];
  it.each(damaged.map((value) => [value]))("reads %j as the default settings", (value) => {
    expect(parseAppSettingsFile(value)).toEqual({ gameDirectory: null, hidden: [] });
  });

  it("reads the folder and what is hidden independently of each other", () => {
    const hidden = [{ module: "base", signals: ["item:wooden-chest"], entities: ["wooden-chest"] }];
    expect(parseAppSettingsFile({ version: 1, gameDirectory: "relative", hidden })).toEqual({ gameDirectory: null, hidden });
    expect(parseAppSettingsFile({ version: 1, gameDirectory: folder, hidden: "nothing" })).toEqual({ gameDirectory: folder, hidden: [] });
    expect(parseAppSettingsFile({ version: 2, gameDirectory: folder, hidden })).toEqual({ gameDirectory: null, hidden: [] });
  });

  it("accepts what the renderer asks to hide of a module", () => {
    const signals = STANDARD_SIGNAL_KINDS.map((kind) => `${kind}:some-name`);
    expect(parseHiddenModuleItems({ module: "base", signals, entities: ["wooden-chest", "A mod's Entity (v2)"] })).toEqual({ module: "base", signals, entities: ["wooden-chest", "A mod's Entity (v2)"] });
    expect(parseHiddenModuleItems({ module: "LogisticTrainNetwork", signals: [], entities: [] })).toEqual({ module: "LogisticTrainNetwork", signals: [], entities: [] });
    // The name of a signal is a mod's own: any text of one line.
    expect(parseHiddenModuleItems({ module: "m", signals: ["item:A mod's @ item (v2)"], entities: [] }).signals).toEqual(["item:A mod's @ item (v2)"]);
    expect(parseHiddenModuleItems({ module: "m", signals: [`item:${"x".repeat(LIMITS.hiddenItemLength - 5)}`], entities: ["x".repeat(LIMITS.hiddenItemLength)] }).entities[0]).toHaveLength(LIMITS.hiddenItemLength);
  });

  it.each<[string, unknown]>([
    ["no object", ["base"]],
    ["no module", { signals: [], entities: [] }],
    ["a module name with a line break", { module: "a\nb", signals: [], entities: [] }],
    ["signals that are no list", { module: "base", signals: { 0: "item:a" }, entities: [] }],
    ["a signal without a kind", { module: "base", signals: ["iron-plate"], entities: [] }],
    ["a signal of no kind there is", { module: "base", signals: ["thing:iron-plate"], entities: [] }],
    ["a signal without a name", { module: "base", signals: ["item:"], entities: [] }],
    ["a signal that is too long", { module: "base", signals: [`item:${"x".repeat(LIMITS.hiddenItemLength)}`], entities: [] }],
    ["an entity that is no text", { module: "base", signals: [], entities: [{ name: "crate" }] }],
    ["too many entities", { module: "base", signals: [], entities: Array.from({ length: LIMITS.hiddenItems + 1 }, () => "crate") }],
    ["too many of both together", { module: "base", signals: Array.from({ length: LIMITS.hiddenItems / 2 }, (_, i) => `item:s${i}`), entities: Array.from({ length: LIMITS.hiddenItems / 2 + 1 }, (_, i) => `e${i}`) }],
  ])("rejects a request to hide with %s", (_name, value) => {
    expect(() => parseHiddenModuleItems(value)).toThrow(ValidationError);
  });

  it("reads the hidden items of the file up to its limits", () => {
    const entry = (module: string, count: number) => ({ module, signals: [], entities: Array.from({ length: count }, (_, i) => `e${i}`) });
    const read = parseHiddenItemsFile([entry("a", LIMITS.hiddenItems - 2), entry("b", 5), entry("c", 5)]);
    expect(read.map((item) => [item.module, item.entities.length])).toEqual([["a", LIMITS.hiddenItems - 2], ["b", 2]]);
    expect(hiddenItemCount(read)).toBe(LIMITS.hiddenItems);
    expect(parseHiddenItemsFile(Array.from({ length: LIMITS.hiddenModules + 10 }, (_, i) => entry(`m${i}`, 1)))).toHaveLength(LIMITS.hiddenModules);
    for (const value of [undefined, null, {}, "text", 3]) expect(parseHiddenItemsFile(value)).toEqual([]);
  });
});
