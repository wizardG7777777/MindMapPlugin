# MindMap

**English** · [中文](./README.zh-CN.md)

Ask your AI agent to draw a mind map, chart, or project timeline, then edit it in your browser. MindMap supports 18 view types and seven themes. Your diagrams live in local HTML files. You can also export a single file that anyone can edit offline.

[Try the live demo](https://mindmap-plugin.vercel.app/?lang=en#mind-map) · [Install](#install-the-cli-and-agent-skill) · [Edit diagrams](#editor) · [Share and migrate files](#upgrades-removal-and-sharing)

## Multi-view editor

### Install the CLI and agent skill

You need Node.js 22.18.0 or later with npm and npx. Run the command below to install the latest stable release from [npm](https://www.npmjs.com/package/@magic_mindmap/cli) and detect your agents automatically. The [installation guide](https://mindmap-plugin.vercel.app/?lang=en#install) also provides commands for specific agents.

```sh
npx --yes --fetch-retries=0 --fetch-timeout=10000 @magic_mindmap/cli@latest init
```

Restart your agent after installation and try this prompt.

> Use MindMap to draw a mind map for a weekend trip. Give it three branches for transportation, lodging, and activities. Open it so I can edit it.

The offline installation example uses the `1.0.8` archive. For local builds, check `package.json` for the CLI version and `app/src/model.ts` for the editor version.

**Upgrading from a preview.** Keep `@latest` in the command so npx fetches the stable release instead of reusing a cached preview. The first download happens before the installer starts. The command sets a ten-second timeout per request and disables retries. Increase the timeout on slower networks. If you cannot reach npm or your mirror is behind, copy a trusted package to the target computer for offline installation.

**If an early test build already owns the command.** Run `npm ls -g --depth=0`. If `@mindmap-plugin/cli` or `@magic-inspiration/mindmap` owns `mindmap-cli`, run `npm uninstall -g <old-package-name>` with the name of the package you found, then install the new version. Skip this step on a new computer.

**Offline installation.** Put the trusted archive in its own directory. Open a terminal in that directory and run the following command.

```sh
npx --offline --yes ./magic_mindmap-cli-1.0.8.tgz init
```

If you built the archive with `npm run pack:public`, use the actual filename printed by the build under `./dist/public/`. For a downloaded package, match the filename to your version. Some npm versions resolve relative paths from the nearest project root. If PowerShell blocks scripts, use `npx.cmd` and `mindmap-cli.cmd`.

**Restricted environments.** Use `init --agent codex --dry-run --json` to preview the shared directory, `~/.agents/skills`, without probing for other agents. Automatic detection warns when it skips an optional directory because of insufficient permissions. If installation fails, check `stage`, `node`, `npm`, and the optional `hint` in the JSON output. Set `MINDMAP_DEBUG=1` for a stack trace. If a sandbox blocks the default resource directory, see [local resources and themes](docs/design/file-interface.md#本机资源与主题).

#### What the installer does

The installer adds the CLI, editor, themes and skills. Starting with 1.0.8, it starts a per-user file service on loopback and sets it to run at login. Use `--skip-service` to skip that step. You can remove the archive and npx cache afterward. Restart running agents to discover the new skill.

The installer uses the [Vercel Skills agent detection API](https://github.com/vercel-labs/skills/blob/main/docs/api.md) to detect agents on your computer and in the current directory. It writes the skill to `~/.agents/skills` and to each detected agent’s dedicated user directory, if applicable. Codex, Cursor, and Gemini CLI share one copy. If detection finds no agents, the installer writes only to the shared directory. Old configuration directories can affect detection. Add `--dry-run` to check the destinations before installing.

| Option | Effect |
| --- | --- |
| `--select` | List detected agents. Enter numbers or IDs separated by commas, or press Enter to accept automatic selection. |
| `--agent auto,trae-cn` | Keep the detected agents and add Trae CN. |
| `--agent codex,claude-code` | Write only to the selected agents’ skill directories. The legacy alias `claude` also works. |
| `--agent deepseek-harness` | Register DeepSeek Harness. The short form is `--agent dsh`. By default, it shares a directory with Codex. |
| `--agent shared` | Write only to `~/.agents/skills/mindmap-open`. |
| `--skills-dir "./my-agent/skills"` | Set the parent directory for the skill. Repeat for more directories. Combine with `--agent auto` to keep automatic detection. |
| `--agent all` | Create user directories for every supported agent, **including agents you have never installed**. The default `auto` is usually enough. |
| `--skip-skills` | Skip agent skill registration. |
| `--skip-service` | Skip installing and starting the local file service. |
| `--prefix <directory>` | Choose a writable npm prefix. Add that directory to `PATH` on Windows, or its `bin` subdirectory on macOS and Linux. |
| `--dry-run` | Preview the destinations. npx may still create temporary cache files. |
| `--json` | Print the detection results and selected destinations as a single JSON object. |

The `standard` preset in DeepSeek Harness reads `~/.agents/skills` directly. The installer detects it through `~/.dsh`, `DSH_HOME`, or `DSH_AGENTS_HOME` and honors the shared root set by `DSH_AGENTS_HOME`. For a DSH-only installation under the default configuration, run `mindmap-cli init --skills-dir "$HOME/.dsh/skills"`. A skill in its dedicated directory takes precedence over a shared skill with the same name, so one copy usually suffices. See the [DSH filesystem skill rules](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/skill/skill-filesystem/README.zh.md).

For agents that support only project-level directories, pass `--skills-dir` explicitly. For example, run `mindmap-cli init --skills-dir ./.agents/skills` from the root of a Replit project. You can rerun the installer for the same version. If it finds a conflicting command or custom skill, it reports the conflict and preserves the existing files. It leaves `PATH` unchanged.

#### Check the installation and open a diagram

```sh
mindmap-cli doctor
mindmap-cli skills agents
mindmap-cli skills list
mindmap-cli create "Project plan.html" "Project plan"
mindmap-cli open "Project plan.html"
```

Keep the launch process running while you edit. The editor opens in your default browser. Pass `--url` to open it in a host application's browser. You can also double-click the HTML file. The package includes the file interface guide at `dist/html/file-interface.md`.

**Build from source.** Use Node.js 22.20.0 or later. Run `npm --prefix app ci` from the repository root to install development dependencies. Run `npm run setup` to build and install automatically, or `npm run setup -- --select` to choose agents. To create only a local archive in `dist/`, run `npm run pack:local`. Run `npm run test:install` to test installation in a temporary user directory and `npm run test:package` to verify the installed commands and file binding. The root package stays marked `private: true`.

**Package a release.** Run `npm run pack:public` to build a publishable archive in `dist/public/` from the package file list. Development scripts stay out of the archive. Stable releases use the `latest` tag and previews use `alpha`. The website defaults to npm installation, pins the exact version for previews, and offers a download for both channels. Before publishing to npm, use `npm run build:site -- --direct` to generate installation commands that point to the hosted archive. Verify the result with `node verification/showcase/smoke.mjs`.

### Upgrades, removal, and sharing

To upgrade, run the installation command with the new local package. To add skills later, run `mindmap-cli init --select`. To remove skills from known locations, run `mindmap-cli skills remove --agent all` or specify one target. **Removing a shared copy affects every agent that uses it.** For custom directories, pass the same `--skills-dir` to `init`, `skills list`, and `skills remove`. Updates and removals leave a backup one level above the skill’s parent directory. Back up any modified skill yourself and move it aside before resolving a conflict.

To uninstall completely, run `mindmap-cli service remove` and remove the skills, then run `npm uninstall -g @magic_mindmap/cli`. If you used a custom prefix, pass the same `--prefix <directory>`. The original `mindmap` command is installed separately and remains in place after an upgrade. Avoid installing a similarly named `mindmap` package from a public registry.

Since `alpha.68`, HTML files created by `mindmap-cli create` reference a specific editor version in your user directory. Keep that directory to continue opening, editing, and saving files offline on the same computer after upgrading or uninstalling the npm package.

**Migrating older diagrams.** Files from `alpha.67` and earlier may reference an old installation, build, or test directory. Back up the original HTML and its `runtime/<version>` folder before upgrading. The CLI leaves existing files alone unless you select them. Choose the command that fits your goal below. The first inspects dependencies, the second keeps the original editor version, and the third creates a copy using the current editor. Each output path must be new.

```sh
mindmap-cli inspect "Original.html"
mindmap-cli migrate "Original.html" "Migrated.html" --runtime-dir "./Backup/runtime/1.0.0-alpha.67"
mindmap-cli upgrade "Original.html" "Upgraded.html"
```

To keep the original filename, replace the output path with `--in-place`, as in `mindmap-cli migrate "Original.html" --in-place`. The CLI first saves `Original.html.bak`, then updates the resource references. It stops if the backup already exists or the original has changed in the meantime. Omit `--runtime-dir` if the shared resources for that version are already installed. Import runtime files only from a trusted source. If both the old package and its resources are gone, `upgrade` can create a current copy of a compatible document.

**Sharing a file.** Before switching computers, sharing a diagram, or cleaning your user directory, choose **File → Export standalone HTML** or run `mindmap-cli standalone "Original.html" "Standalone.html"`. The single file includes the editor, styles, themes, and embedded images so the recipient can keep editing offline. **Download copy** preserves the existing storage format. Only open HTML files you trust.

Use **Theme** to change every view of the current dataset, including comparisons and views added later. Other datasets keep their own themes. Run `mindmap-cli theme install ./manifest.json` to make a new theme available to new diagrams. Use `mindmap-cli doctor` to check local versions and file integrity, or `mindmap-cli repair` to install or repair the current runtime.

### Editor

**Resize nodes.** Hover over a node and drag a side or corner to set its size. Text wraps and scrolls inside the card. Right-click to lock or unlock resizing. Under **Lock aspect ratio**, choose free resizing, one of five proportions (4:3, 16:9, 1:1, 3:4, 9:16), or automatic sizing. The dimensions apply to the current view. All five shapes use their bounding rectangle. If an older diagram lacks the controls, run `mindmap-cli upgrade "old.html" "new.html"` and open the new copy.

**Theme colors.** Starting with 1.0.5, each main branch cycles through up to four theme colors to distinguish parents from children and adjacent siblings from one another. To keep custom groups, ask your agent to assign `themeSlots`. Nodes with manually assigned colors keep those colors when you change themes. Right-click a node to restore its theme color, or choose **Theme → Restore theme colors** to reset the current view. You can undo the reset.

All 18 view types start with Jade lake. The **Theme** menu offers Clear sky, Jade lake, Woodland, Sunshine, Miami · Day, Miami · Night, and Cats & dogs. You can undo a theme change in one step. Objects you colored manually keep their colors. For older files, first create an updated copy with `mindmap-cli upgrade`.

- **Select and edit.** Right-click an object to duplicate it, show details, change its color, or hide it. Right-click empty space to create an object. Ctrl-click or Shift-click to add or remove selections, or drag from empty space to select a region. Use Ctrl+D to duplicate and Ctrl+F to find an item. You can inspect the individual records behind an aggregate.
- **Connect nodes.** Click a link to select it. Double-click or press F2 to edit its label. Drag an endpoint to reconnect it. Node graphs support directed, undirected, and mixed links. Under **Format → Layout**, choose free, grid, force-directed, or hierarchical layout. Returning to free layout keeps the current positions.
- **Edit bubbles.** Drag a white handle on a bubble to another bubble to add a directed link. Hold Shift while dragging to make it undirected. Directed links are solid with arrows, and undirected links are dashed. Colors help distinguish crossing and parallel links. Drag the center to move a bubble or the blue square at the lower right of a selected bubble to resize it. Click a number to edit it.
- **Delete or hide.** Select an editable bubble, sector, or link and press Delete to remove the object. Backspace deletes text. Deleting an object also removes its links and updates other views of the same data. To keep it in the dataset, right-click and choose **Hide in this view**. Use Ctrl+Z to undo before saving.

One local HTML file can hold several datasets and views. Node graphs, statistical charts, and schedules can share data, and you can compare views side by side. Click text or a shape to edit it. Tab cycles through fields on the same object, Enter commits, and Esc cancels the current input. Reading mode locks editing. See [architecture and interactions](docs/design/multiple-views.md), the [document format](docs/design/document-format.md), and the [review steps](verification/multiple-views/README.md).

**Run the examples from source.** With Node.js 22.20.0 or later, run `npm --prefix app ci` and then `npm run prepare:verification` from the repository root. The `studio` example has five datasets and 24 views. The `starter` example begins with one new node. Each run creates a separate directory so later builds leave your test copies intact.

To keep an old diagram and create a multi-view copy, run `npm run upgrade:copy -- --v3 "Original.html" "Multi-view copy.html"`. Ordinary saves preserve the old format. Avoid editing version markers by hand. For development checks, use `npm run check`, `npm test`, `npm run test:workspace`, and the [legacy regression tests](verification/undirected-edges/README.md).

### File interface

After building, run `npm run --silent mindmap -- open "Project plan.html"`. From a standalone package, run `node mindmap.mjs open "Project plan.html"`. Your default browser opens an editor linked to the original file. Keep the process running while you edit. Firefox, Chrome, and Edge can all save repeatedly to that file and detect external changes in this mode.

**Save in place after double-clicking a local HTML file.** With 1.0.8 installed through `init`, open a diagram created by `create`, `standalone` or `upgrade` at its original path. Chrome and Edge switch to a local editor automatically. Click **Save** or press Ctrl+S to update the same file. No browser extension is needed. Make a new copy of a legacy diagram with `mindmap-cli standalone "old.html" "new.html"`. Use `mindmap-cli service status` to check the service.

If the file has moved or the service is unavailable, the new editor asks for access to the original on first save. Drop the file onto the prompt or select it and allow writing. In Firefox, click **Download to save** or press Ctrl+S to download the edited HTML. Each save creates a separate download. The page keeps your draft and undo history. Check the browser’s downloads list and keep the original runtime directory. See [browser compatibility and verification](verification/firefox/README.md).

All hosts use the same [file interface](docs/design/file-interface.md) for creating, reading, patching, saving, validating, watching, and upgrading copies. To open the editor in a sidebar, use the private URL from `open --url`. Keep this URL out of conversations and logs. Run `npm run test:interface` to check the standalone package and older diagrams.

### Link the original file and refresh automatically

**Codex HTML preview.** Version 1.0.7 can open standalone diagrams in the Codex file preview. To update an older standalone file, run `mindmap-cli standalone "old.html" "preview.html"` and open the new copy. Saving in place and watching for changes require a file grant or a linked editor session.

Double-click a recent HTML file in a browser that supports file handles. Choose **Link original file** and select the file you opened. The editor checks the filename and initial contents, keeps your draft, and can detect external changes even before the first save. This works without a background service. Select the correct directory carefully. The browser cannot distinguish two paths if the files have identical names and contents. Grant write access when prompted on the first save.

An agent can use [mindmap-open](skills/mindmap-open/SKILL.md) to open a linked tab in the default browser. `MindMap connected` means the editor has started checking the on-disk version. Keep the launch process running while you edit.

**Drafts and saves.** Starting with 1.0.6, the editor backs up local drafts separately from the HTML. Reopen the same file to restore a draft. Use **Save** or Ctrl+S and wait for confirmation before sharing the HTML. If backup fails, keep the tab open and download a copy.

An external change refreshes a clean editor. If you have unsaved edits, the editor pauses refresh and blocks overwriting the file. **Check merge** combines independent edits in the editor for review before saving. If both sides changed the same field, download your copy before comparing it with the file on disk.

### Build and preview the demo site

Install dependencies with `npm --prefix app ci`, then run `npm run build:site`. The build uses the project CLI to export the [sample data](app/scripts/showcase-data.ts) to `site/demo.html` with the same editor and styles as the local package. The home page and gallery share this document. The examples use prepared data. The browser makes no calls to a generative AI service.

Run `node verification/showcase/server.mjs` for a local preview with a read-only server. Run `npm run test:site` to check editing, offline export, session isolation, and rejection of write requests. Publish only the built `site/` directory, including the generated `demo.html`, `catalog.js`, and public installation archive for the current version. Visitors edit the examples in their own tab. **File → Export standalone HTML** saves an editable offline copy.

#### Website languages

The website supports 17 languages. On a first visit, it checks the browser’s preferred languages in order. If the browser follows the operating system, the site follows that preference too. It falls back to English when no language matches. A manual choice is saved locally. Select **Use browser language** to clear that choice and detect the language again on the next visit or refresh. An explicit `?lang=` takes priority. For example, `/?lang=ja#models` opens the Japanese bubble chart and `/?lang=ar#install` opens the Arabic installation guide.

Each file in `app/scripts/locales/` contains the website copy, installation prompts, demo data, and common embedded editor controls for one language. To add a language, follow the line order and pipe separators in `zh-CN.txt`. Preserve placeholders in braces and the emphasis markers in headings. The builder validates each group and uses the native editor to export every language edition. All languages share the same model names, numbers, relationships, commands, and versions.

Export your work before switching languages because the examples will reload. Localization applies to the website and example content. Downloaded standalone files use the editor interface included in the package.

Preview the built site with `node verification/showcase/server.mjs`. Run `node verification/showcase/languages.mjs` in Chrome to test every language, example, clipboard action, and HTML export. This test uses the system clipboard.

## Legacy node graphs

`mindmap/2` supports directed, undirected, and mixed graphs. Use **Link** on the left to choose the default direction and line style for new links, or right-click an existing link to change its direction. Run `npm run prepare:verification` to generate [two independent review diagrams](verification/undirected-edges/README.md). Use the `undirected` and `mixed` paths printed by the command.

Existing `mindmap/1` files continue to use their matching runtime. To try undirected links on a copy, run `npm run upgrade:copy -- "Original.html" "Updated copy.html"`. This command only creates a new file. It preserves existing files and points the copy at the updated resources in your user directory.

To hand off an editable test diagram, use the open action in [mindmap-open](skills/mindmap-open/SKILL.md).

## Original design and development history

This section records the original node graph design. For current multi-view behavior, see the sections above. The web application uses HTML, CSS, and TypeScript, organized into four parts covering source text, presentation, logic, and the application shell.

### First file workflow milestone

On October 16, 2026, [version `1.0.0-alpha.2`](app/README.md) passed local checks in Chrome and Codex. These covered opening a local HTML file, granting file access, saving to disk, refreshing after an agent changed the file, discarding an unsaved draft, and clearing undo history. The user operated the page and granted permissions. The agent checked the file contents, hashes, and code. See the [verification record](verification/html-milestone/README.md).

To reproduce the development workflow, run `npm ci` inside `app/`. From the repository root, run `npm run build`, `npm run check`, and `npm test`. The original `build:html`, `check:html`, and `test:html` aliases still work. The milestone record describes what was implemented at that point. The sections below describe the original requirements.

### Rendering and application shell

**Cards.** The default rounded cards kept a 4:3 aspect ratio in both collapsed and expanded states. Collapsed cards fit their visible content. Expanded cards aimed to occupy at least 52% of the content viewport while remaining fully visible, even in unusually shaped windows. Long content scrolled inside the card. An expanded card appeared as a temporary overlay with a shadow. Expanding, collapsing, or resizing the overlay left the canvas and neighboring cards in place.

**Rendering.** HTML held node content, SVG drew the links, and CSS controlled the appearance. Links followed nodes continuously during dragging. KaTeX could produce SVG fragments while the HTML source remained authoritative.

- **S1 — Shared resources.** A diagram stored source text, essential document structure, and resource references. Relative paths pointed to versioned local files shared by diagrams, including styles, logic, the shell, and dependencies. The first delivery needed to include these resources. Once available, they supported offline use without a browser extension. Normal saves kept the resource version and excluded runtime code and generated controls.
- **S2 — New and open.** The first design provided New and Open and omitted Save As. A new diagram began in memory with one node titled “New node.” The first manual save prompted for a location. Opening another file replaced the current diagram. A user could delete every node, save an empty diagram, and reopen it without a replacement node appearing.
- **S3 — Tool areas.** A vertical floating toolbar stayed open on the left. The upper-right status area prompted for a location for a temporary diagram or displayed diagnostics. It disappeared when a linked file was healthy. Find opened below it on demand and included a result count and a close button. These three areas used white backgrounds and black borders and stayed fixed while the graph moved or zoomed. Reference screenshots did not add requirements.
- **S4 — Controls.** Three file buttons occupied the top of the left toolbar. A shape button changed the focused node’s shape or created a node if none had focus. Drawing a link manually began with a line tool. Automatically created links kept the Bézier default, and duplication followed the existing rules for associated links. Ctrl+Z or Cmd+Z handled undo. Copy and delete retained their shortcuts, and the context menu depended on the object clicked. The upper-right controls grouped the zoom slider and percentage, recentering, and search. Up and down arrows stepped through matches.
- **S5 and S6.** S5 remained open. S6 used only the default theme and provided no theme switcher.

### Graph behavior

The file stored nodes as peers. Each link had its own direction and optional label. The format assigned no business meaning to a link. Users could freely mix rounded rectangles, rectangles, diamonds, parallelograms, and circles. Switching shapes preserved the entire card. The data model had no diagram-type or business-specific node-type field.

A tree was one possible directed graph. Cycles, multiple parents, and multiple roots were permitted. Users could expand a card to read notes, but could not collapse a subtree. A collapsed card displayed its selected shape. An expanded card used a rounded rectangle with an indicator of its collapsed shape, preserving the stored shape.

- **A2 — Links and labels.** Bézier curves were the default. Users could also draw right-angled paths and straight lines. Curves and right-angled paths routed around unrelated nodes. Nodes could cover straight lines. Crossing links used different colors. A visible label box sat centered on its link, expanded to show the full text, and generally avoided nodes and other visible labels. When space on a straight line ran out, nodes could obscure its label. That edge case remained open.
- **A3 — Focus and selection.** A thick outline, blue by default, showed focus. Drag selection selected nodes and did not edit multiple bodies at once. A click selected a link. Double-clicking displayed its label for editing. Leaving edit mode hid the label while keeping it searchable and saved. Find highlighted only the current match. Hover highlighting applied to tool and context menu options. Only a long press on a node displayed a circular progress indicator.
- **A4 — Canvas.** A light gray dot grid covered the default canvas. Canvas elements scaled proportionally without a minimum display size, except for text in expanded reading mode. Toolbars, search tools, and warnings shared the default white background and black border. The A1–A4 and first shell decisions were settled while implementation and testing continued.

Explicit deletion and automatic deletion of an empty title followed the same rule. Only the target node and its incoming and outgoing links were removed. Cycles, multiple incoming links, empty diagrams, and isolated nodes could all be saved.

### Layout and navigation

The first release focused on manual layout. It preserved positions set by users and agents when there were no collisions. Content-specific and relationship-based automatic layouts were deferred until the manual workflow was complete. The design kept placement of new nodes, local collision avoidance, link routing, and Markdown table layout independent of a diagram-type field.

Nodes could not overlap in the base layout. Expanded reading cards could temporarily cover other cards. There were no persistent layer controls. Requested positions were treated as targets. A collision moved the node to the nearest free space and could shift nearby nodes while preserving relative positions within a multi-selection. Only the final coordinates were saved. Collision handling stayed local and did not rearrange the full graph by topic or relationship.

Opening or refreshing a diagram fitted all nodes into view. Users could then zoom manually or recenter. The original controls omitted manual Fit All and Reset to 100% actions. Find could filter by nodes or links and searched all text with no filter. A matching node was centered without expanding its card. The viewport followed the editing focus to keep it visible.

Images and spreadsheet-style tables used Markdown. Directed links represented sequences. Freehand drawing, extra spreadsheet features, partition boundaries, wireframes, and templates were outside the original scope.

### Design references

Most of the linked design documents and verification notes are in Chinese.

- [Current architecture](docs/design/architecture.md)
- [Source text design](docs/design/source-text.md)
- [Logic design](docs/design/logic.md)
- [Presentation design](docs/design/appearance.md)
- [Application shell design](docs/design/shell.md)
- [Context menu design](docs/design/context-menu.md) — The right-click target was independent of editing focus. Delete affected only the targeted node or link and supported keyboard undo. The original record listed seven actions, including creating a node at the pointer position from a five-shape submenu on empty canvas. Text operations were separate.
- [General graphs, node shapes, and content](docs/design/diagram-types.md)
- [HTML source examples](docs/design/examples/README.md)
- [Documentation index](docs/README.md)
- [Previous design archive](docs/archive/2026-10-09-previous-design/README.md)

The earlier CLI and local Web UI design was archived on October 9, 2026. The project retired its implementation, tests, dependencies, and build commands on October 16, 2026. The current implementation lives in `app/`. The archive retains historical documents, examples, and acceptance records. Check the implementation and verification records for the status of any proposed feature.
