---
root: true
targets: ['*']
description: 'AG Charts project overview and development guidelines'
globs: ['**/*']
---

# AI Agent Instructions

## Ambiguity and confidence

**NEVER guess:** This is the number one rule; if requirements, facts or details are ambiguous it is much better to admit this and ask for guidance (with context on why the ambiguity where possible) or do more research to ground things out, than to guess with a risk of being wrong.

## Project Overview

Build dependency chain: `ag-charts-types` → `ag-charts-core` → `ag-charts-community` (which also depends on `ag-charts-locale`) → `ag-charts-enterprise` → framework wrappers

## Critical Rules

-   **API verification:** Verify every property against both `ag-charts-types` AND a working example before using it. Training data is unreliable. Ask the user if no working examples are found; do not guess.
-   **Zero runtime dependencies:** Community and enterprise runtime bundles must have ZERO third-party dependencies beyond AG Charts packages.
-   **Language conventions:** UK/British English for documentation text, comments, and JSDocs; US English for API option names.
-   **Terminology:** never use "plot" or "plot area" — in prose, comments, identifiers and test-case names. Say "chart", or "series area" for the region bounded by the axes, matching the `seriesArea` option.
-   **Module ownership:** invoke the `/module-definitions` skill before adding or moving a module; `.rulesync/rules/module-definitions.md` defines which option locations a module owns.
-   **Public docs:** do not write or edit public docs (prose in `packages/ag-charts-website/src/content/docs/**/*.mdoc`, or JSDoc descriptions in `ag-charts-types`) unless a human has asked for that change; a bot or AI review finding counts only when a human endorses it. Otherwise list each page or property and what it needs to say, and propose a docs sub-task for the docs owner. Docs examples, JSDoc `Default:` lines kept matching the runtime default, structural tags (`@deprecated`, `@private`), `*-e2e`/`*-test` pages and example references that a rename or deletion breaks are normal work.

## Pre-Commit Requirements

**`/ag-eng:git-conventions` is authoritative for branch names, commit messages and PR format — it overrides anything in this file.** Do not reconcile a conflict at commit time; follow git-conventions and treat the discrepancy here as the bug.

Before proposing commits, re-read your changes as if reviewing someone else's PR.

Then run from the repo root:

-   `yarn nx format` – format
-   `yarn nx build:types <package>` – type-check
-   `yarn nx lint <package>` – lint

After meaningful chart changes, also run:

-   `yarn nx test ag-charts-community`
-   `yarn nx test ag-charts-enterprise`
-   `yarn nx test:e2e ag-charts-website`

## CI on a draft PR

Draft PRs skip CI. To run it without marking the PR ready, comment on the PR:

-   `/ci` – full run (`nx run-many`)
-   `/ci --affected` – `nx affected` only

Without the comment trigger, dispatch it yourself: `gh workflow run ci.yml -R ag-grid/ag-charts --ref <branch> -f nx_command=run-many`.

The result shows on the PR as the `CI (manual)` status, linked to the run, and in `gh pr checks`. When the PR is later marked ready, CI runs again and a failed `CI (manual)` is replaced by a passing one that says the PR run supersedes it. A manual run that finishes after the PR run stays red until the next push or mark-ready.

Limits:

-   Your own branch only, never `latest` (staging gates can apply there). `/ci` refuses forks, `ghabot-*` branches and PRs that aren't open drafts.
-   `/ci` also runs PR Preview, Snapshot Review and L10n Review (when the PR touches `packages/ag-charts-locale/src/**`) and updates the PR comment, as marking the PR ready does. It does this only when the PR is open, from this repo and on the dispatched branch; otherwise the run warns and skips them. By hand, add `-f pr_number=<N>` to the `gh workflow run` above.
-   CodeQL, the Codex review and the demo port restamp check don't run. Comment `/pr-review` on the draft for the Codex review.
-   The run tests the branch head, not the merge ref, so it can pass where the merge would fail.
-   Marking the PR ready re-runs CI.

## Review guidelines

-   **Hot-path impact:** a chart renders up to a million datums at 60Hz, so the same edit is free in one file and costs frame time in another. Gate every review with `node tools/hot-paths/detect.js --range <base>...<head>` (sub-second); when it reports `triggered`, load the `hot-paths` skill. Do not assert a performance cost without naming the loop or caller that makes it hot.
-   **DOM graph:** review a change to widgets or DOM UI (toolbars, menus, popovers, dialogs, and proxy or keyboard-navigation elements such as `*DOMProxy*` files) against `.rulesync/rules/dom-graph.md`, including write on change and skipped updates.
-   **Must-fix here, whatever the default priority:** per-datum allocation or re-parsing in a hot path; a helper or fixture copied where a util already exists (e.g. `seedRandom` in `chart/test/random.ts`) or test blocks copied instead of parameterised; comment bloat past the `pr-review` budget; tests that copy production logic or cannot fail.
-   **White-box tests:** prefer a black-box unit, integration or e2e test, or a benchmark. Flag a test that spies on internal methods, reaches a wrapper, export or seam added only for the test, or re-asserts what a benchmark in the same PR measures, when one of those could cover the behaviour instead. White-box is the last resort, for behaviour nothing else can observe; then it goes through a shared helper in `chart/test/` or `enterprise/src/test/`, not a one-off spy or a seam added for the test (see the internal-state hierarchy in `testing.md`).
-   **Readers of a series' datum selection:** when a change alters a selection's size, order or membership, check each consumer. Animation matches nodes by `createDatumId` keys (usually `xValue`, e.g. `datumSelection.update(nodeData, undefined, (datum) => createDatumId(datum.xValue))`) on the animatable path; unkeyed updates and some series (heatmap, box plot) match by position or index. Highlight, keyboard focus (`pickFocus`) and tooltips (`getTooltipContent`) address a datum by `datumIndex`. Picking (`pickNodes`, `unsafeClosestDatum`) reads the selection too. Name which consumers you checked.
-   **Test shortcuts:** reuse shared utilities from `chart/test/` and `enterprise/src/test/` rather than reaching into internals such as `(chart.series[0] as any).labelSelection`.

## Tooling Health Check

On the **first response** of a conversation, verify that project skills are available by checking the system-reminder skill list. If **any** of the canary skills are missing, display a one-time warning before doing anything else. Do not repeat the warning on subsequent responses.

**Canary skills:** `example`, `dev-server`, `debug-trace`, `git-conventions`, `jira` — these are plugin-delivered, so they appear under their plugin namespace (`ag-product:example`, `ag-eng:dev-server`, `ag-eng:debug-trace`, `ag-eng:git-conventions`, `ag-product:jira`). A namespaced match counts as present; only warn when a skill is absent under **every** name.

**Warning to display (if any canary skill is missing):**

> **Agentic tooling is not initialised.** Expected skills (example, dev-server, debug-trace, git-conventions, jira) are missing or incomplete. Run `yarn` from the repository root to set up AI tooling configuration, then restart your session. If you are in a worktree, ensure you ran `yarn` in the worktree directory (not just the main checkout).

Continue assisting the user after displaying the warning.

## Cloud sessions (Claude Code on the web)

A cloud session normally starts ready. It can instead come up with a **dependency tree that has not run `postinstall`** — no patches, no built nx plugins — in which case builds, tests and lint are unreliable until you finish the job, once per session. Check before assuming either way, using the doctor below; it reports in under a second.

When the doctor says dependencies are pending:

```
bash /home/user/ag-charts/external/ag-shared/scripts/install-for-cloud/finish-setup.sh
```

This takes around 150 seconds, which is longer than the Bash tool's default 120 second timeout, so **pass an explicit `timeout` of at least 300000 ms**. Let its output through unfiltered rather than piping it to `tail`: on a timeout kill a pipeline buffer is discarded, so the one case where you need the output is the case where filtering loses all of it.

The doctor, which is also what to run first if unsure:

```
bash /home/user/ag-charts/external/ag-shared/scripts/install-for-cloud/cloud-doctor.sh
```

This is written here rather than delivered by the SessionStart hook because hook output does not reach the model in the web harness — verified in cloud sessions through both plain stdout and `hookSpecificOutput.additionalContext`.

Two further cloud-only notes: with more than one repository attached the working directory is `/home/user`, not the repo, so use absolute paths under `/home/user/ag-charts` (`$HOME` is `/root`, so `~/ag-charts` does not exist); and `$AG_CLOUD_CACHE_DIR/setup.log` — normally `/opt/ag-cloud/setup.log` — holds the environment build's log when a session comes up wrong.

## Quick Reference

-   **Default branch:** `latest`
-   **Install:** `yarn install` (or `./external/ag-shared/scripts/install-for-cloud/install-for-cloud.sh` in cloud/remote environments)
-   **Worktrees:** `git worktree add` copy-on-write clones `node_modules`, `.nx` and the plugin builds from the main checkout through a `post-checkout` hook, in seconds on macOS, when `yarn.lock` matches. Claude Code's worktree support then finishes the setup. After a manual `git worktree add`, run `./external/ag-shared/scripts/setup-worktree/setup-worktree.sh` in the worktree instead of a full install; it falls back to a full install when the clone didn't apply. Don't symlink `node_modules`. If imports fail to resolve after a clone, delete the worktree's `node_modules` and run the full install.
-   **Build:** `yarn nx build <package>`
-   **Test:** `yarn nx test <package>`; filter by test name with `yarn nx test <package> -- -t "<name>"`. Always go via `nx test` — it builds the example fixtures the suites load, which bare `npx vitest` skips.
-   **E2E:** `yarn nx test:e2e ag-charts-website`
-   **Dev server:** `yarn nx dev`
-   **Clean:** `yarn nx clean` – purge dist folders and this checkout's `.nx` when switching branches
-   **Nx cache:** every checkout and worktree of this repo shares one Nx cache in `~/.nx/<repo-hash>/`, capped by `maxCacheSize` in `nx.json` (set `NX_MAX_CACHE_SIZE` to override). `yarn nx reset` clears it for every checkout. CI pins it to the workspace `.nx/cache` with `NX_CACHE_DIRECTORY`. A `.nx/cache` left in an older checkout is no longer read; delete it to reclaim the space.
-   **Benchmark:** `tools/benchmark/run-browser-benchmarks.sh -- --examples <name>`. Browser-based runs are the only benchmark harness — there is no `nx benchmark` target.
-   **NX daemon:** Always use `NX_DAEMON=false` for nx commands to avoid pipe hangs. The Claude Code SessionStart hook exports it at startup when `CLAUDE_ENV_FILE` is available; otherwise prefix commands with it yourself
