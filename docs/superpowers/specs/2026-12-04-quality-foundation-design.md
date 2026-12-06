# Quality Foundation Design

## Intent

Make the existing PhoNote product safer to release and more coherent to use while preserving its current REST API, SQLite data model, Electron entry points, and DRiver-api plugin contracts.

## Goals

- Make every packaged PhoNote backend traceable to an exact DRiver-api commit and declared platform/plugin versions.
- Declare the PyInstaller dependency in the platform package so a clean build environment can be created from project metadata.
- Remove the known shortcut-copy mismatch and give the desktop shell a clearer visual hierarchy with the existing vanilla HTML/CSS stack.
- Keep the desktop app, standalone sidecar, external API mode, and mobile page working through their current entry points.

## Non-goals

- Replacing Electron, FastAPI, SQLite, or the plugin architecture.
- Adding a frontend framework or a new runtime dependency for Markdown rendering.
- Implementing real text/image selection anchors, streaming AI, or multi-device conflict resolution in this iteration.
- Changing the `/notes/api/*` response shapes or existing data files.

## Chosen approach

Use a small lock manifest in PhoNote with a validation step in the existing PowerShell backend build. The manifest records the DRiver-api remote, commit, platform version, PhoNote plugin version, and product version. The builder fails when the checkout does not match, with an explicit local-development bypass. The backend repository declares PyInstaller as an optional build dependency.

Keep the desktop UI in its current vanilla stack. Improve spacing, color tokens, status treatment, toolbar grouping, focus states, and narrow-window behavior without changing the DOM contract used by `renderer/app.js`.

## Acceptance criteria

- A clean DRiver-api checkout at the locked commit passes PhoNote backend validation.
- A mismatched remote, commit, or declared version fails with an actionable message.
- The build script can emit a provenance JSON file beside the backend executable.
- `pyproject.toml` exposes a build extra containing PyInstaller.
- The default shortcut and every visible shortcut hint agree on `Control+Alt+P`.
- Existing JavaScript syntax checks pass, and the DRiver-api test suite runs when its declared dev dependencies are installed.

