# Quality Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stabilize the PhoNote ↔ DRiver-api release boundary and polish the desktop shell without changing product contracts.

**Architecture:** PhoNote owns a lock manifest and validates the checked-out DRiver-api source before PyInstaller runs. DRiver-api remains an independently versioned platform with a declared build extra. The renderer keeps its existing DOM and API calls while CSS tokens and interaction states are refined in place.

**Tech Stack:** PowerShell, Python packaging metadata, Electron renderer JavaScript, vanilla CSS, Node syntax checks, pytest.

**Spec:** `docs/superpowers/specs/2026-12-04-quality-foundation-design.md`

## Global Constraints

- Preserve `/notes/api/*`, SQLite data, Electron IPC names, and the plugin registry contract.
- Keep Python support at `>=3.11` and Node support at `>=22.12`, matching the Electron 45 build toolchain.
- Keep the standalone backend sidecar build available for Windows.
- Do not introduce a frontend framework or a Markdown runtime dependency.

## Review Focus

- A wrong DRiver-api remote, commit, or version must fail before PyInstaller starts.
- A dirty local checkout must require an explicit bypass when building a release artifact.
- A fresh checkout must still be able to build after installing the declared platform build extra.
- Shortcut hints must match the configured default.
- Narrow desktop windows must retain usable controls and readable content.

### Task 1: Lock and validate the backend source

**Files:**
- Create: `backend/backend-lock.json`
- Modify: `scripts/build-backend.ps1`
- Modify: `README.md`
- Test: `scripts/verify-backend-lock.ps1`

**Interfaces:**
- Consumes the checked-out DRiver-api repository at `-Platform` or `$env:PHONOTE_PLATFORM`.
- Produces a verified source checkout and `backend/bin/phonote-backend.build.json` provenance file.

- [x] Write `scripts/verify-backend-lock.ps1` with a failing mismatch case and a passing current-checkout case.
- [x] Run the verifier against the current DRiver-api checkout and observe the expected failure before adding the lock data.
- [x] Add the lock manifest with the current repository URL, commit, platform version, plugin version, product version, and Python floor.
- [x] Implement validation in the build script, including an explicit `-SkipLockVerification` path for local development and a dirty-tree check for release builds.
- [x] Emit provenance beside the generated executable and document the exact build command.
- [x] Run the verifier and the PowerShell parser check again.

### Task 2: Declare platform build dependencies

**Files:**
- Modify: `DRiver-api/pyproject.toml`
- Modify: `DRiver-api/README.md`
- Test: `DRiver-api/tests/test_build_metadata.py`

**Interfaces:**
- Produces a `build` optional dependency containing PyInstaller.

- [x] Write a metadata test that fails while the build extra is absent.
- [x] Run the test and observe the expected failure.
- [x] Add `pyinstaller>=6.11` to the build extra and document `pip install -e ".[build]"`.
- [x] Run the metadata test and the full available test suite.

### Task 3: Correct and polish the desktop shell

**Files:**
- Modify: `renderer/index.html`
- Modify: `renderer/app.js`
- Modify: `renderer/styles.css`
- Test: existing Node syntax checks and a focused text-contract check.

**Interfaces:**
- Preserves existing element IDs and `window.phonote` calls.

- [x] Write a focused contract check that fails when visible shortcut hints disagree with `DEFAULT_HOTKEY`.
- [x] Run it and observe the mismatch.
- [x] Update hints to use the actual default and centralize the displayed shortcut label.
- [x] Refine tokens, pane hierarchy, focus states, buttons, status treatment, and narrow-window layout in CSS.
- [x] Run the contract check and all JavaScript syntax checks.

### Task 4: Cross-repository verification

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `DRiver-api/.github/workflows/ci.yml`

- [x] Add a lightweight PhoNote CI job that checks the lock file and backend build script without downloading the Electron runtime.
- [x] Add the build metadata test to the DRiver-api CI checks. The existing pytest CI step discovers the new test automatically, so no workflow line was needed.
- [x] Run all local checks that the environment supports and record unavailable tools explicitly.

