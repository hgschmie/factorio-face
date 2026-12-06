# face: FActorio Circuit Editor

A desktop editor for circuit networks of the game Factorio. A circuit is edited on a canvas, as text in a small circuit language, or both side by side; the two are the same document. A built-in simulation steps the circuit tick by tick. Circuits come from and go back to the game as blueprints and blueprint books.

Built with Electron, React, CodeMirror and TypeScript. macOS is the one platform for now: the app is developed and packaged there, and the tools that run the game need it. Most of the code is not tied to it, so other platforms are open to whoever wants to add them.

## Requirements

- macOS
- Node.js 26 or newer (the tools run TypeScript files directly) and npm
- GNU make and bash
- Optional: a Factorio 2.x installation. The editor ships with the data of Factorio 2.1.26 and can read the data of your own game, mods included, from the application settings.

## Getting started

```bash
make install
```

```bash
make run
```

`make install` fetches the dependencies and the Electron binary. `make run` builds the app and starts it. The app opens with an empty project; File > Open Example has a small feedback circuit to try.

Every make target keeps caches, temp files and the app's profile inside this directory (`.cache`, `.runtime`; see `scripts/env.sh`), so a development run does not touch your normal profile. To run node tooling by hand, source that file first:

```bash
source scripts/env.sh
```

## Commands

| Command | What it does |
| --- | --- |
| `make install` | installs the dependencies |
| `make build` | builds the app into `dist/` |
| `make run` | builds and starts the app |
| `make package` | builds and packages the app as `release/mac-<arch>/FActorio Circuit Editor.app` |
| `make dmg` | the same, and a disk image in `release/` |
| `make test` | typecheck and all unit tests (vitest); opens no window |
| `make e2e` | builds and runs the end-to-end tests (Playwright driving the app); opens windows for several minutes |
| `make typecheck` | typecheck alone |
| `make examples` | writes the example projects in `examples/` from `tools/examples` |
| `make catalog` | regenerates the built-in game data from the installed game |
| `make probe-wire-reach`, `make probe-blueprints`, `make probe-blank-condition`, `make probe-blueprint-book`, `make probe-compakt-circuit` | record fixtures in `tests/fixtures/game` from the installed game |
| `make clean` | removes `dist/` and `.runtime/` |

One end-to-end spec alone:

```bash
source scripts/env.sh && make build && npx playwright test tests/e2e/inspector.spec.ts
```

## Packaging

```bash
make package
```

This writes `release/mac-arm64/FActorio Circuit Editor.app` (`release/mac/` on an Intel Mac), an application to start from Finder or to move to `/Applications`. `make dmg` also writes a disk image with it. Both are done by `scripts/package.mjs` with electron-builder and the Electron that `make install` fetched; the first `make dmg` downloads one helper of electron-builder into `.cache/`.

- The packaged app keeps its settings in your normal profile (`~/Library/Application Support`), not in this directory.
- It carries the example projects, and no artwork of the game: icons are read from the game you have installed (application settings, "Game data").
- It is signed ad hoc and not notarized. It starts on the Mac it was built on; on another Mac, Gatekeeper asks before the first start.
- It has the icon of Electron until `apps/desktop/assets/icon.icns` exists, which the script picks up.

## The game

`make catalog` and the probes start the installed game headless, sandboxed, with all of its state under `.runtime/`; nothing is written into the game's own folders. They look for the game at `/Applications/factorio.app` and take `FACTORIO_BIN` and `FACTORIO_DATA` to point elsewhere. The fixtures they record are committed, so the tests run without the game.

Inside the app, the application settings have a "Game data" section that reads signals, entities and icons from your game, with its mods. A project then lists which of the game's modules and mods it uses (Project Settings).

## Projects, blueprints and books

- A project is one `*.faceproj` file: a zip archive with `face.json`, the circuit source and, when the project holds one, a blueprint book.
- File > Import Blueprint opens a blueprint string of the game (pasted or from a text file) as a new project. This is a circuit editor: entities that no circuit wire connects to are dropped, and a report says which.
- File > Export Blueprint writes the circuit as a blueprint string, to a file or into a dialog to copy from.
- A blueprint book that is imported stays in the project. File > Blueprint Book chooses another of its blueprints as the circuit and exports the book again; File > Export Blueprint > To Blueprint Book writes the circuit into it, as a new blueprint or over an existing one.
- Compakt circuits (the mod "Compakt circuits"): with game data read from a game that has the mod, a blueprint or book with a processor lists the circuit inside each processor, nested ones too. One of them opens as the circuit, and File > Export Blueprint > To Compakt Circuit writes it back into its processor; the project keeps the blueprint or book around it (File > Kept Blueprint for a single blueprint).

## Layout

| Path | Content |
| --- | --- |
| `apps/desktop` | the Electron main process: windows, menu, files, reading the game |
| `apps/renderer` | the window: canvas, source editor, inspector, dialogs, the session behind them |
| `packages/model` | the types of a circuit and the entity tables |
| `packages/language` | the circuit language: parser, analysis, printer, edit commands |
| `packages/catalog` | the game data: signals, entities, icons |
| `packages/simulation` | the tick engine |
| `packages/blueprints` | blueprint strings, import, export, books |
| `tools` | the catalog generator, the example generator, the game probes |
| `tests/e2e`, `tests/fixtures` | end-to-end specs and recorded fixtures |
| `docs` | see below |

## Documentation

- `docs/dsl.md`: the circuit language
- `docs/factorio-audit.md`: the facts about the game the editor rests on, with their provenance
- `docs/adr/0001-architecture.md`: the architecture decisions, including the project file format
- `docs/agent-rules.md`: working rules for contributors, human or agent
- `docs/remaining-work.md`: what is done, decided and open
- `apps/renderer/README.md`, `packages/blueprints/README.md`, `packages/catalog/README.md`: the parts in detail

## License

MIT, see `LICENSE`. Factorio belongs to Wube Software. Its artwork is not part of this repository; the names and numbers of its data, which the editor needs, are.
