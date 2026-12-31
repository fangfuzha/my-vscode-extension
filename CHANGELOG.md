# Changelog

All notable changes to this project will be documented in this file.

## [0.0.10] - 2027-01-01

### Added

- System Editor custom editor: open files in their OS default application and configure file associations from the manager panel.
- Development and release guide; concise root `AGENTS.md` now links to focused project documentation.

### Fixed

- Open Electron-based default applications through VS Code to avoid inheriting `ELECTRON_RUN_AS_NODE`.
- Ensure the System Editor contribution and provider use the same editor identifier.

## [0.0.9] - 2026-12-12

### Added

- Unit-test infrastructure: pure-function self tests live in `src/**/*.test.ts` and run with `pnpm run test` (compile + `node scripts/run-tests.mjs`); CI runs them after Compile.
- A "Check DeepWiki Connection" command and a panel button that probe the actually-active endpoint once and report the result; the DeepWiki status line shows the latest check.
- "Import Skills from Repository (Multi-select)": scan a repository for skills and pick several in one go.
- "Update License" command: locate an existing LICENSE, regenerate its content with the current settings and show a diff preview before overwriting.
- "Export Settings" / "Import Settings" commands and a new "Backup" panel section: export writes a JSON file with every non-secret setting; import validates, filters and confirms the overwrite count before writing.
- A first-run walkthrough (open the manager panel, sign in to GitHub, import skills, check the DeepWiki connection) declared in `contributes.walkthroughs`.
- The status bar badge now shows `$(cloud-download)` next to the license icon while imported skills have updates available.
- JSON5 formatting and diagnostics: format / validate commands, a formatting provider and an error diagnostic for `.json5` files.
- SVG optimization with a diff preview and a workspace-wide batch optimize command; the two existing optimize commands keep writing back directly.

## [0.0.8] - 2026-12-11

### Added

- New "Skills" section in the manager panel: import Agent Skills from a git repository (repository home, a `tree/<branch>/<path>` subdirectory, GitLab's `/-/tree/` form, or an SSH link). Imported skills are installed into `~/.agents/skills` and mirrored into `~/.copilot/skills` so the Copilot harness in VS Code can use them.
- Imported skills carry a `.vscode-skill.json` marker, so updates and removals only ever touch skills that this extension installed.
- The skill repository links are stored in Settings Sync, so the same skills can be pulled again on another machine.
- New "JSON5" and "Diagnostics" sections in the manager panel. They have no settings of their own and only explain what the extension does, so that every feature is listed in one place.
- New "Devin organization ID" field in the DeepWiki section, sent as the `X-Org-Id` header. It is required for enterprise service user keys and personal access tokens; organization-scoped service user keys resolve the organization on their own.
- Two new commands: "Import a skill from a git repository" and "Check imported skills for updates".
- Two skills now ship with the extension and are contributed to Copilot through the `chatSkills` contribution point: one guides the agent to the Context7 MCP server for up-to-date library documentation, the other to the DeepWiki or Devin MCP server for repository documentation.
- Pure-function self tests for the DeepWiki endpoint resolution and the skill source parsing, both wired into CI.
- "Open in GitHub" now supports GitHub, GitLab, Gitea, Bitbucket, VisualStudio.com and custom hosts, matching the feature set of the `vscode-open-in-github` extension.
- Two new commands: "Copy GitHub link to clipboard" and "Open Pull Request", with the same keyboard shortcuts and context menu entries as the upstream extension.
- New panel options for the provider type, protocol, custom GitHub/Gitea domains, line-number behaviour and custom host path layout.

### Changed

- The manager panel was redesigned with a macOS-inspired look: a grouped sidebar, grouped form cards, macOS-style switches and a sticky action bar. It follows the active VS Code theme.
- The panel now has a search box that filters settings by name, both in the current section and in the sidebar.
- The panel stylesheet is now built with Tailwind CSS instead of Pico CSS. Run `pnpm run build:css` after changing any class name in `media/panel.html`.
- The DeepWiki section falls back to the public DeepWiki endpoint when no Devin API key is configured, and the panel now shows which endpoint is actually in use and why.
- The manager panel now loads the license list automatically from GitHub when it opens; the former "Load license list" button became "Refresh license list" and forces a re-fetch.
- The license list is cached for the session so reopening the panel does not consume the anonymous GitHub API quota.
- The "GitHub links" panel section is now called "Open in GitHub".
- Links point at the current commit SHA, as the upstream extension does.

### Fixed

- "Open in GitHub" no longer fails with "No active editor or file selected" when a Markdown Preview has the focus. The command now takes its target from the context menu argument and falls back to the last active text editor.
- Right-clicking a folder in the explorer now opens the repository tree URL instead of a broken blob URL.

## [0.0.7] - 2026-11-05

### Added

- GitHub links module: open the current file (or the selected line range) on GitHub from the editor context menu, the explorer context menu or the command palette.
- The link is built locally from the Git remote, the current branch and the editor selection; no third-party extension is involved.
- The new "GitHub links" section in the manager panel offers a switch to always use the commit SHA instead of the branch name.
- Pure-function self test for the remote parsing and URL building (`node scripts/check-github.mjs`).

## [0.0.6] - 2026-11-05

### Added

- JSON5 syntax highlighting for `.json5` files, following the JSON5 2.x specification (single quotes, comments, trailing commas, unquoted IdentifierName keys, hexadecimal/leading-dot/trailing-dot numbers, signed Infinity and the full escape set).
- Language configuration for JSON5 (comments, brackets, auto-closing pairs) and a TextMate-based self test (`node scripts/check-json5.mjs`) that CI runs.
- `NOTICE.md` carrying the upstream MIT notice for the JSON5 grammar.
- Module documentation under `docs/json5-module.md`.

> Note: this extension now owns the `json5` language id and the `source.json5` scope.
> Uninstall **mrmlnc.vscode-json5** to avoid two grammars competing for the same language.

## [0.0.5] - 2026-11-05

### Added

- Selection highlight module: highlight every occurrence of the selected text in the editor and mark it in the minimap / overview ruler.
- Manager panel gained a "Highlight" section with enable switch, colors, matching options and a "Clear highlight" button.
- New command `My Extension: Clear Selection Highlight`.
- Module documentation under `docs/highlight-module.md`.
- The highlight colors are configured with a color picker; the color fields also accept any CSS color typed by hand.

## [0.0.4] - 2026-11-04

### Added

- SVG module: hover previews, gutter icons, framework-aware inline SVG detection and SVGO optimization.
- Manager panel gained an SVG section with preview and optimization settings.
- SVG hover previews now report the intrinsic dimensions (width x height).
- SVGO plugin toggles: remove viewBox, remove width/height, prefix IDs, merge paths, convert shapes to paths, collapse groups.
- Module documentation under `docs/` covering the SVG, MCP (Context7 + DeepWiki) and license modules.

### Changed

- Manager panel groups the SVG settings into "Preview options" and "SVGO optimization options".
- The GitHub sign-in and sign-out buttons are mutually exclusive; only the one matching the current session is shown.

### Fixed

- The SVG section description now resolves in every locale; it previously fell back to English because the translation key was missing.
- Removed runtime localization entries that no longer had a matching call site.

## [0.0.3] - 2026-11-04

### Added

- DeepWiki MCP support with public and Devin-authenticated connection modes.
- Manager panel navigation and bundled Pico.css styling.

### Changed

- Simplified the status bar item to an icon-only control.

## [0.0.2] - 2026-11-04

### Added

- Context7 API token validation, anonymous fallback, and native OAuth authentication mode.
- Context7 authentication controls and API key verification in the manager panel.

### Fixed

- Context7 API key persistence, clearing, and MCP refresh behavior.

## [0.0.1] - 2026-11-04

### Added

- License manager panel with English and Simplified Chinese localization.
- GitHub license catalog and GitHub authentication for higher API limits.
- Support for adding one or multiple license files.
- Automatic author and year detection from the current Git repository.
- Configurable filename, extension, conventional filenames, and Settings Sync support.
- VSIX packaging and GitHub Actions release workflow with OIDC trusted publishing.
