# TurboWarp-Kamishibai

English | [日本語](README.ja.md)

**Participatory AI storytelling driven by body poses**

TurboWarp-Kamishibai is an interactive storytelling system in which participants move a story forward by posing in front of a camera. It uses Teachable Machine for pose recognition and TurboWarp for authoring and playback, turning scripts and assets into stories that run on the Web or as SB3 projects.

<img src="site/turbowarp-plus-icon.svg" width="24" height="24" alt="TurboWarp Plus" align="top"> TurboWarp-Kamishibai is one of the projects in the [TurboWarp Plus](https://kubohiroya.github.io/turbowarp-plus-packages/) family: a set of extensions, toolchains, applications and documentation sites that add features to [TurboWarp](https://turbowarp.org/). The family's packages are listed on the [TurboWarp Plus dashboard](https://kubohiroya.github.io/turbowarp-plus-packages/). TurboWarp-Kamishibai and TurboWarp Plus are independent projects built on TurboWarp and are not affiliated with or endorsed by the TurboWarp project or the Scratch Foundation.

This repository contains the runtime, DSL, CLI and JavaScript APIs, distributable SB3 projects, and the public website. The [documentation site](https://kubohiroya.github.io/turbowarp-kamishibai-docs/) is the source of truth for operating instructions, author guides, command references, troubleshooting, and migration notes.

![TurboWarp-Kamishibai showing Urashima Taro and a turtle over a camera feed while pose recognition advances the story](site/images/image01.png)

[Project website](https://kubohiroya.github.io/turbowarp-kamishibai-app/) · [Try the Web app](https://sqs.prof.cuc.ac.jp/kamishibai/) · [Download an SB3](https://kubohiroya.github.io/turbowarp-kamishibai-app/downloads/) · [Read the documentation](https://kubohiroya.github.io/turbowarp-kamishibai-docs/) · [Explore samples](https://kubohiroya.github.io/turbowarp-kamishibai-samples/)

## What You Can Build

- Advance a story through participant poses, keyboard input, and stage touches
- Describe scenes, branches, dialogue, motion, audio, and pose recognition in YAML or the 3.1/3.2 text DSL
- Preview scripts in TurboWarp and export self-contained SB3 stories for distribution
- Automate validation, live preview, SB3 builds, legacy DSL conversion, and asset distribution with the CLI
- Invoke DSL 4.0 core actions from TurboWarp blocks or the JavaScript API

## Choose a Version

|                 | 3.2.3                                           | 4.0.93                                             |
| --------------- | ----------------------------------------------- | -------------------------------------------------- |
| Status          | Stable for existing 3.1/3.2 stories             | See [release status][current-release]              |
| Best for        | Workshops, stable use, existing 3.1/3.2 stories | YAML authoring, browser workflows, and the CLI/API |
| Script format   | 3.1/3.2 text DSL                                | DSL 4.0 YAML                                       |
| Get it          | [Downloads][downloads]                          | [Downloads][downloads] (SB3)                       |
| Read on updates | [Published documentation][docs]                 | [4.0 release status][current-release]              |

Version 4.0.93 is a frozen build for YAML authoring and the 4.0 APIs. Check its [release status][current-release] or choose a published build from the downloads page. Use 3.2.3 for existing 3.1/3.2 stories. Published 3.1 and 3.2 stories continue to work without migrating to 4.0.

## Try It First

Open the [published Web app](https://sqs.prof.cuc.ac.jp/kamishibai/) or the Web edition from the [Urashima Taro work page](https://kubohiroya.github.io/turbowarp-kamishibai-samples-urashima/) to try a story in your browser. Allow camera access, then follow the on-screen instructions and perform the requested poses.

To open a project in TurboWarp, download an SB3 for the series you need from the [downloads page][downloads]. Materials for running an event are organized on the [workshops page](https://kubohiroya.github.io/turbowarp-kamishibai-docs/workshops/).

## Start Authoring

### Use 3.2 for stable workshops

Use 3.2.3 when you need the stable path for an event or an existing 3.1/3.2 story. Download the 3.2 SB3, open it in the [TurboWarp-Plus-Editor](https://kubohiroya.github.io/turbowarp-plus-editor/editor.html?lang=ja), and follow the [published documentation][docs] for the classic text DSL and workshop flow.

### Use 4.0 for YAML projects

Version 4.0.93 reduces thought-cloud padding without shrinking the text ([4.0.93 release notes][stable4]). It retains the paused ▼ cue and the five consistent Esc-menu controls from 4.0.92. Version 4.0.91 lets a work start directly from its story and restores the default ▼ advance cue in dialogue bubbles ([4.0.91 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.91.md)). Version 4.0.88 adds a configurable play/pause key (Space by default), preserves playback state when advancing with Right or a double-click on the right stage edge, and stops the continue marker while paused ([4.0.88 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.88.md)). Optional pose cycles are now available without an enable flag. Version 4.0.87 resets scene visuals during navigation and stops at story boundaries ([4.0.87 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.87.md)). Version 4.0.86 displays the script license and opens each work’s asset credits from the title screen ([4.0.86 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.86.md)). Version 4.0.85 adds looped BGM, stage choice buttons, black and white stage fades, five caption layouts and configurable ending cards ([4.0.85 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.85.md)). Version 4.0.83 tells the author in the shared error dialog when a distribution SB3 is built without the playback runtime; the file is still saved with the authoring runtime, plays the same and is larger ([4.0.83 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.83.md)). Version 4.0.82 fetches the playback runtime a work is built with from the npm package on jsDelivr instead of GitHub Pages; Pages now carries only the current release, and earlier SB3s are on their GitHub Releases ([4.0.82 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.82.md)). Version 4.0.81 shortens the wait between pressing "Start Kamishibai" and playback in block-script stories, and shows "Preparing…" with a wait cursor while the story is prepared ([4.0.81 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.81.md)). Version 4.0.80 lets the action edit dialog preview a script that contains narration; it no longer stops with "Narration requires the dsl4Narration feature flag" ([4.0.80 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.80.md)). Version 4.0.79 bundles Teachable Machine 4.5.0 and adds "Video used for recognition" to the playback settings, so a work whose model was trained on unmirrored frames can hand the model the camera frame as it comes; the preview and the skeleton are unaffected ([4.0.79 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.79.md)). Version 4.0.78 centers the pause indicator after playback navigation and lets a click or tap on the stage resume playback. When navigation changes the background music, the outgoing track stops first ([4.0.78 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.78.md)). Version 4.0.77 moves between dialogue and captions, resumes playback when advancing from a pause, and names the destination text in the notification ([4.0.77 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.77.md)). Version 4.0.76 adds narration without a speaker to Standard YAML and block scripts ([4.0.76 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.76.md)). Version 4.0.75 reserves space below the speech text for the continue marker ([4.0.75 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.75.md)). Version 4.0.74 removes the duplicate close button from the startup screen and keeps it in About ([4.0.74 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.74.md)). Version 4.0.73 fits the two Japanese license notices on one line each on the title and About screens ([4.0.73 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.73.md)). Version 4.0.72 places the app version directly below the app name in both languages and restores the title backdrop before preparing a restart ([4.0.72 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.72.md)). Version 4.0.71 restores actor costumes when rewinding to the previous action and adds opt-in action macros with typed arguments ([4.0.71 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.71.md)). Version 4.0.69 bundles Teachable Machine 4.4.3 so the pose overlay follows the camera when its frame dimensions change ([4.0.69 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.69.md)). Version 4.0.68 displays the version and build date directly below the app name on the English title screen ([4.0.68 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.68.md)). Version 4.0.67 keeps the left edge of dialogue fixed while characters appear ([4.0.67 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.67.md)). Version 4.0.66 keeps the running indicator active when you click the stage again during playback in a separate TurboWarp Plus Editor window ([4.0.66 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.66.md)). Version 4.0.65 lets you right-click the stage during playback to open the same settings as Escape ([4.0.65 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.65.md)). Version 4.0.64 lets a host that rotates the stage align the shared pose-camera frames with it ([4.0.64 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.64.md)). Version 4.0.63 keeps each license notice on one line and separates the affiliation from the author’s name and contact details on the English startup screen ([4.0.63 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.63.md)). Version 4.0.62 lets you shake a device with a motion sensor to open playback settings, just like pressing Escape ([4.0.62 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.62.md)). Version 4.0.61 lets you double-tap the left, right, top, or bottom edge of the stage to press the corresponding arrow key ([4.0.61 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.61.md)). Version 4.0.60 speeds up YAML-to-script-block conversion, shows progress, and supports project-wide conversion with a compatible Document Editor ([4.0.60 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.60.md)). Version 4.0.59 keeps playback settings available when a story ends and always offers BGM and sound effect controls ([4.0.59 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.59.md)). Version 4.0.58 assigns the arrow keys to playback navigation by default. A script can assign different keys or disable a default ([4.0.58 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.58.md)). Version 4.0.57 adds a Back to title button to the lower left of the playback settings opened with Esc ([4.0.57 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.57.md)). Version 4.0.56 adds a work title, optional subtitle, and author to the startup screen, with automatic title sizing ([4.0.56 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.56.md)). Version 4.0.54 lets block scripts build formatted numbers and true/false text with two new reporters, and lets the setVariable block take an expression ([4.0.54 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.54.md)). Version 4.0.53 makes the Runtime icon visible in the extension confirmation dialog and adds optional choice timeouts and labels ([4.0.53 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.53.md)). Version 4.0.52 fixes the recognition-model preview in the asset block's JSON editor: Start camera now loads the Teachable Machine runtime before recognizing instead of stopping with a preview error. It also declares each `choice` option's scene so TurboWarp Plus Editor can draw a reference arrow to it, and lets `setVariable` take an expression as its value ([4.0.52 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.52.md)). Version 4.0.51 lets each `choice` option list story-variable updates (`variables`) that are committed together with the choice, so a cancelled or failed choice changes nothing ([4.0.51 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.51.md)). Version 4.0.50 lets a click or tap on an actor choose it in a published Standard work whether or not the story has localized labels, advances speech with a click or tap on the stage, and shows the face image and the advance cue in the Bubble speech panel ([4.0.50 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.50.md)). Version 4.0.49 updates the bundled Camera Source to 0.25.1 and Asset Cache to 0.10.1 ([4.0.49 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.49.md)). Version 4.0.48 shows the pointer cursor only while the mouse is over an actor that can be touched to choose, instead of over the whole stage while a touch is awaited ([4.0.48 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.48.md)). Version 4.0.47 lets "use this part" wrap includes, adds boolean story constants (`constants`) that switch such sections and in-scene sections together, and keeps the order of watched scenes in IndexedDB and save data so rewinding reaches scenes from earlier playbacks ([4.0.47 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.47.md)). Version 4.0.46 fixes a browser freeze that occurred when opening the editor from the left-hand icon on scene and actor blocks in large stories. The fix ships in the runtime inside the authoring SB3. [4.0.46 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.46.md) Version 4.0.45 added `choice`, which waits for a key, a touch and a pose at once and moves to the scene of whichever option is picked first. Every option needs a key or a touch, so a choice can always be finished without a camera. [4.0.45 release notes](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.45.md) In 4.0.44, open Settings at the bottom right of the title menu to choose a story’s subtitles and recorded voice independently. Both start with the best match from the browser’s preferred languages. The 4.0.44 release notes cover multilingual authoring, localized choice labels, and skipping through completed scenes. The 4.0.40 candidate adds saving and loading inside the story. When the story has saves, the title shows “Play from the beginning” and “Saved games”; the list shows when each save was made, its scene and a picture of the stage, and plays the story from a chosen save or deletes it. While the story plays, the settings that Esc opens list the saved games too, where the current point can be saved, a save played or deleted, and the story quit. The same settings change the BGM and sound effect volumes and the keys that move between actions and scenes. Stories whose keymap goes back (`history.*`) now play in published works too. 4.0.39 lets an author mark a `broadcastMessageAndWait` action `saveSafe: true` to declare that the Scratch scripts it starts leave nothing a save point must restore; such a broadcast no longer blocks saving, and restoring does not send it again. Unmarked broadcasts and custom actions still refuse saves. It retains 4.0.38, which restores more after a save point: the BGM (started over at its saved volume), scene audio at its saved position, text set on actors, and costume loops (started from their first step). A save point is now possible after these actions, and restoring also stops the BGM that was playing. Saves still refuse a history with messages to Scratch or custom actions. It retains 4.0.37, which centers Reload in the playback menu, which offers only Reload, About and Language. It retains 4.0.36, which lets the block editor edit the spec JSON of the "animate actor" block in a form, as it already does for speech and think bubbles. It retains 4.0.35, which merges the Kamishibai block groups in the TurboWarp Plus Editor palette from seventeen into eight (story structure, assets and settings, stage and sound, actors and speech, story flow, pose, variables and status, debugging). It retains 4.0.34, which changes the history keys: `history.previousAction` (for example ArrowLeft) first restarts the action in progress, and `history.previousScene` (for example ArrowUp) first returns to the start of the current scene; pressing again steps to the previous action or scene. It retains 4.0.33, which includes Bubble 0.22.2: custom speech tails point from their border attachment midpoint toward the sprite center after Stage fencing, and overwide speech wraps automatically. It retains 4.0.31, which lets a work save and restore a save point after speech, think bubbles, sounds and pose steps without sound, which used to block every save. It retains 4.0.30, which shows every Kamishibai block group when the downloadable SB3 is opened in the TurboWarp Plus Editor, and stores number inputs of block scripts as text, as Scratch does, which removes the errors the Editor logged. It retains 4.0.29, which fixes the block-script forms in the Standard bundle, where 4.0.25 through 4.0.28 registered none of them, 4.0.28, which shows the forms whichever runtime a work carries, including the playback runtime, 4.0.27, which marks the retired block-script extension as legacy and points to `migrate-block-palette`, and 4.0.26, which declares the references from the embedded YAML root and include blocks to their embedded YAML hats, and from "go to scene" and the input routes to the scene blocks, so the TurboWarp Plus Editor can draw them as reference arrows. It retains the single Kamishibai palette from 4.0.25, `include` as a regular feature from 4.0.24, and the earlier Stage script, dialogue, actor animation and presentation changes.

```yaml
kamishibai: '4.0'

controls:
  keymaps:
    production:
      Space: navigation.nextAction

scenes:
  opening:
    - wait: 1
    - goto: ending
  ending: []
```

For practical scripts, asset references, pose models, branches, speech bubbles, browser requirements, and troubleshooting, continue with the [DSL 4.0 author guide](https://kubohiroya.github.io/turbowarp-kamishibai-docs/dsl-author-guides/dsl-4.0-author-guide/) and the [sample repository](https://github.com/kubohiroya/turbowarp-kamishibai-samples).

## CLI Quick Start

rc.64 fixes the initial language of the recognition backend settings, following the TurboWarp language or the browser language when the host has no preference. The panel supports English and Japanese, including its accessible labels. Teachable Machine 4.0.2 and backend selection were added in rc.63. The earlier rc.58 fixed preview cleanup for the client’s own stream abort. Stories sealed with rc.51 through rc.55 remain unsupported; rebuild them as source or compiled distributions. Run the following package-install example only after 4.0.46 is available on npm; confirm the [release status][current-release] first.

The [`@kubohiroya/turbowarp-kamishibai-app`](https://www.npmjs.com/package/@kubohiroya/turbowarp-kamishibai-app/v/4.0.93) CLI is intended for CI, reproducible builds, larger projects, and distribution-profile management. Use Node.js 24.0.0 or later and pnpm 11, and install the exact version you have validated. The CLI command is `turbowarp-kamishibai`, and `tm-kamishibai` stays as a deprecated alias.

```bash
pnpm add --save-exact @kubohiroya/turbowarp-kamishibai-app@4.0.93
pnpm exec turbowarp-kamishibai --help
pnpm exec turbowarp-kamishibai validate-dsl4 --input opening.k4.yml --format pretty
pnpm exec turbowarp-kamishibai preview-dsl4 --watch --base kamishibai-4-base.sb3 --project-root .
pnpm exec turbowarp-kamishibai build-dsl4 --base kamishibai-4-base.sb3 --project-root . --output dist/my-story.sb3
pnpm exec turbowarp-kamishibai convert-dsl4 --input legacy-story.txt --output opening.k4.yml
pnpm exec turbowarp-kamishibai author-block-dsl --input opening.k4.yml --base kamishibai-4-base.sb3 --output block-story.sb3
pnpm exec turbowarp-kamishibai export-block-dsl --input block-story.sb3 --output-dir dist
```

`author-block-dsl` creates an editable SB3 with real action blocks grouped into scenes. After editing
inputs or rearranging blocks in TurboWarp and saving, use `export-block-dsl` to write the edited
script back to YAML. YAML includes become labeled scripts and `includeBlocks` references; exporting
preserves the module boundaries and include order. See the [conversion guide](https://kubohiroya.github.io/turbowarp-kamishibai-docs/4.0/dsl-author-guides/dsl-4.0-block-script-conversion-guide/).

`build-dsl4` and `preview-dsl4` can also take image folders: `--sprites DIR` adds each subfolder as
a sprite whose images become its costumes, and `--backdrops DIR` adds Stage backdrops, so a story
needs no sprites prepared in the base SB3. See
[Building a Kamishibai SB3 from image folders (Japanese)](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/dsl4-image-folders.ja.md).

See the [maintainer guide](https://kubohiroya.github.io/turbowarp-kamishibai-docs/developer-guides/developer-guide/) for the complete command reference, exit statuses, and release workflow.

## How It Works

```text
YAML + assets
    ↓
source frontend (parse, schema, semantic validation)
    ↓
browser preview / CLI build
    ↓
self-contained SB3
    ↓
TurboWarp runtime + Teachable Machine
```

Preview, validation, build, and runtime loading use the same StoryDocument and diagnostics. Local assets are embedded in the story SB3; remote assets declare integrity and a distribution profile; failed builds preserve existing output and replace it only with a validated candidate.

Implementation details live in the repository design docs:

- [DSL 4.0 surface specification](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-surface.md): YAML contracts, action surface, resource limits, model initialization, and pose overlay
- [DSL 4.0 processing architecture](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-processing-architecture.md): source frontend, StoryDocument, runtime boundaries, and diagnostics
- [Asset distribution profiles](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-asset-distribution-profiles.md): local, remote, embedded, and offline asset behavior
- [DSL 4.0 video playback (experimental)](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-video.md): video regions, planes, z-index, playback controls, activation, and rollback
- [Capability bundle and release contract](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-capability-bundle-release.md): pinned extension packages, embedded IDs, artifact provenance, and rollback policy
- [DSL 3.1/3.2 to 4.0 migration](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-migration.md): conversion classes, warnings, and legacy artifact policy

The current 4.0 stable release uses `@kubohiroya/turbowarp-teachable-machine@4.5.0` and the `kubohiroyatm` embedded Teachable Machine extension ID. Older package names, CLI names, URLs, and SB3 IDs appear only in historical releases and migration notes. Recognition defaults to Auto. In standalone HTML, hover over or tap the edge Tools handle to reveal the shared Dock, then open Teachable Machine next to Camera; Dock settings select the top, bottom, left, or right edge. A settings button registered with the green-flag/stop toolbar API lets users select JavaScript (CPU), WASM, or WebGPU. See the [compute backend guide (Japanese)](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/recognition-compute.ja.md) for developer options and model disposal on restart.

## Develop This Repository

Requirements:

- Node.js 24.0.0 or later. CI runs on Node.js 24, and Node.js 24 is no longer supported.
  The build scripts import TypeScript modules directly using Node's built-in type stripping.
- pnpm 11
- A desktop environment capable of running TurboWarp when changing SB3 or browser integration

This repository is written in TypeScript. Add new modules as `.ts`, including scripts under
`scripts/`; the only JavaScript files kept in `src/` are generated artifacts. Convert a file you
have to edit rather than extending it in JavaScript.

Setup:

```bash
pnpm install --frozen-lockfile
pnpm verify:quick
```

Common checks:

| Command             | Purpose                                                                |
| ------------------- | ---------------------------------------------------------------------- |
| `pnpm verify:quick` | Lint, type-check, and run the lightweight tests during development     |
| `pnpm verify:full`  | Run the CI-equivalent SB3, full test, E2E, site, and package checks    |
| `pnpm format`       | Check formatting with Prettier                                         |
| `pnpm test`         | Run the full unit and integration suite                                |
| `pnpm run build`    | Build the site and fetch verified Release SB3 assets into `site-dist/` |
| `pnpm build:lib`    | Compile `src/` into the published `dist/` package                      |
| `pnpm sb3:check`    | Verify the frozen current DSL 4.0 release                              |
| `pnpm pack:smoke`   | Verify the installable npm package contents                            |

Site navigation is owned by [`@kubohiroya/turbowarp-kamishibai-site-navigation`](https://github.com/kubohiroya/turbowarp-kamishibai-site-navigation). This repository consumes that package from its build scripts instead of tracking a synchronized
`scripts/site-navigation.mjs` artifact. Change shared navigation in the package repository, release
or pin the updated package, then update this repository's dependency.

## Documentation

- [Published documentation](https://kubohiroya.github.io/turbowarp-kamishibai-docs/): operating instructions, author guides, command references, troubleshooting, migration notes, and workshop materials
- [Documentation source](https://github.com/kubohiroya/turbowarp-kamishibai-docs): source documents and issues
- [v4.0.0-rc.82 release notes][rc82]: latest published upstream packages and the document-source 0.2 contract
- [v4.0.0-rc.81 release notes][rc81]: named SB3 save formats and verified retained copies of remote assets
- [v4.0.0-rc.71 release notes][rc71]: actionable runtime errors and original block locations
- [v4.0.0-rc.65 release notes][rc65]: author metadata, family dependencies, and embedded pin updates
- [Pages deployment](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/pages-deployment.md)
- [Issue tracker](https://github.com/kubohiroya/turbowarp-kamishibai-app/issues): bugs, proposals, implementation scope, acceptance criteria, and rollback plans

## Related Projects

- [`kubohiroya/turbowarp-kamishibai-samples`](https://github.com/kubohiroya/turbowarp-kamishibai-samples): sample scripts, images, audio, SB3 projects, and Web stories
- [`kubohiroya/turbowarp-kamishibai-docs`](https://github.com/kubohiroya/turbowarp-kamishibai-docs): documentation for participants, authors, developers, and workshop staff
- [`kubohiroya/sb3-toolchain`](https://github.com/kubohiroya/sb3-toolchain): SB3 extraction, validation, rebuilding, and embedded-extension management
- [`kubohiroya/turbowarp-teachable-machine`](https://github.com/kubohiroya/turbowarp-teachable-machine): pose-recognition extension for TurboWarp

## License

Software and assets copyrighted by this project are licensed under MPL-2.0 unless marked otherwise. See [`LICENSES.md`](LICENSES.md) for third-party works and asset-specific terms. Documentation and samples are governed by the terms in their respective repositories.

[docs]: https://kubohiroya.github.io/turbowarp-kamishibai-docs/
[downloads]: https://kubohiroya.github.io/turbowarp-kamishibai-app/downloads/
[rc65]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.65.md
[rc71]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.71.md
[rc81]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.81.md
[rc82]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.82.md
[rc88]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.88.md
[current-release]: https://github.com/kubohiroya/turbowarp-kamishibai-app/releases/tag/v4.0.93
[stable4]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.93.md
