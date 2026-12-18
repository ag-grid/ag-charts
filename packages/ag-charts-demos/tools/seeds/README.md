# Demo seed tooling

The demo apps under `src/demos/<demo>/` are the React golden masters. Each is published as a set
of standalone Vite seed projects under `seeds/<demo>/<framework>/`, mirrored to
`ag-grid/ag-charts-demos` (`export-seed-mirror.mjs`), where the website links them on GitHub and
opens them in StackBlitz. The React seed is generated; the Angular, Vue and TypeScript seeds
are hand-maintained ports. The scripts here keep both kinds honest.

Every seed carries a `.seed-manifest.json` whose `sourceHash` is a content hash of
`src/demos/<demo>/**` plus every file the demo imports from a sibling demo (`hashDemoSource` in
`seed-common.mjs`; procurement draws on web-analytics' topology, so a topology change moves the
procurement hash too) and whose `sourceCommit` is the last commit that touched any of those files.
The React generator writes it; a port's is stamped by hand after a sync.

The hash covers exactly what the React seed copies: the files git would commit (tracked, or
untracked and not ignored, so `.DS_Store` and the like never count), less test files
(`*.test.*`, `*.spec.*`), which stay with the workspace. A test-only edit therefore changes no
seed and makes no port stale. When a manifest is rewritten with an unchanged hash its
`sourceCommit` is kept, so regenerating from a shallow clone (a version bump, a CI job) cannot
replace it with the clone's starting commit.

## The manifest is what makes a seed exist

Nothing lists the seeds. Everything that needs to know which seeds there are walks
`seeds/<demo>/<framework>/` and takes the folders that carry a `.seed-manifest.json`:

- the website: the demo page's "Open in StackBlitz" and "See on GitHub" buttons list every
  framework with a manifest, in the order React, Angular, Vue, TypeScript (`readSeedManifests`
  in `packages/ag-charts-website/src/components/demo-examples/seedLinks.ts`);
- the parity harness, with `PARITY_DISCOVER=1`, serves and compares every port with a manifest
  that is not stale, and lists the stale ones it skips (`e2e/parity/README.md`, "Discovered ports");
- the functional specs step (`port-spec-plan.mjs` and `run-port-specs.mjs` below) runs the demo's
  `e2e/*.spec.ts` against every such port that is not stale;
- `check-seeds.mjs --stale` reports every port with a manifest whose `sourceHash` is behind, and
  `check-seeds.mjs --pins` fails when one pins a different `ag-charts-*` version from the seeds';
- the post-deploy check `tools/ci/check-demo-seed-links.mjs` reads the seed links the deployed
  demo pages render and verifies that each, and every seed with a manifest, resolves in the
  `ag-grid/ag-charts-demos` mirror at the ref the deployed site links.

So a new port becomes visible on the site, and part of the CI gates, by committing its folder with a
manifest; no registry, website or workflow change is needed. A folder without a manifest is ignored
by all of the above, which is what a port in progress should be. A manifest whose `demo` or
`framework` disagrees with the folder it lives in fails the website build and every check.

A port's manifest carries:

```json
{
    "demo": "trading-terminal",
    "framework": "angular",
    "sourceHash": "sha256-…", // of src/demos/<demo>/** and its sibling-demo imports when last synced; stamped
    "sourceCommit": "…", // the commit that last touched any of those files; also stamped
    "pinnedVersion": "latest", // what the seed's package.json pins every ag-charts-* dependency to; kept by pin-ports.mjs
    "pinSource": "dist-tag", // "release" for an exact X.Y.Z, "dist-tag" for npm's "latest" tag; likewise (see "Pins")
    "dist": "dist", // the seed-relative build output the parity harness serves
    "vendored": ["web-analytics/topology.ts"] // sibling-demo files copied under src/vendored/, if any
}
```

`framework` must be one of `react`, `angular`, `vue` or `typescript`: the website has a label for
those and fails on anything else. The Nx targets in `seeds/project.json` are per framework, so a
seed in a new framework also needs its build and typecheck targets there.

## Pins

A seed is installed from public npm, which is where StackBlitz installs from, so every `ag-charts-*`
dependency in its `package.json` must be something npm resolves. Between releases the workspace
carries a pre-release, `X.Y.Z-beta.<date>[.<time>]` (`tools/calculate-next-version.js`), and betas
are published only to the private registry at registry.ag-grid.com, never to public npm. So the
pin follows the workspace version, whatever the branch (`readPinnedChartsVersion` in
`seed-common.mjs`):

| Workspace version                                                                 | Pin                                       | `pinSource` |
| --------------------------------------------------------------------------------- | ----------------------------------------- | ----------- |
| A plain `X.Y.Z` (the "Release X.Y.Z Prep" commit that is tagged)                  | `X.Y.Z`                                   | `release`   |
| A pre-release, on any branch, release branches `bX.Y.Z` included                  | `latest`                                  | `dist-tag`  |
| A pre-release, while every seed carries one released `X.Y.Z` in from a merge-back | that `X.Y.Z`, until the next version bump | `release`   |

The `latest` dist-tag makes `npm install` fetch the newest published release, so a seed may lag a
feature its demo already uses until that release ships. That is what the committed seeds pin, and
what `check-seeds.mjs` checks, so a publication never turns a pull request red. The copy the mirror
publishes is not always the committed one: see "Installing a build instead of `latest`" and "Mirror
refs and sync order" below for what the `staging`, `bX.Y.Z` and `release-X.Y.Z` refs install.

### Installing a build instead of `latest`

A `dist-tag` seed installs the last release, which lags the build a staging site or a release branch
was made from. The mirror export can point such a seed at that build instead: `export-seed-mirror.mjs
--charts-build <prefix>`, where `<prefix>` is the `npm-packages` URL of the docs site that serves the
build's tarballs (`https://charts-staging.ag-grid.com/npm-packages`; a trailing slash is fine). In
the exported `package.json` of every seed whose manifest has `pinSource` `dist-tag`:

- each `ag-charts-*` dependency becomes `<prefix>/<package>.tgz`;
- an `overrides` block gives the same URL for `ag-charts-types`, `ag-charts-core`, `ag-charts-locale`,
  `ag-charts-community`, `ag-charts-enterprise` and the seed's wrapper (`ag-charts-react`,
  `ag-charts-angular` or `ag-charts-vue3`; a TypeScript seed has none). Without them,
  `ag-grid-community`'s `ag-charts-types` dependency and `ag-grid-enterprise`'s optional AG Charts
  dependencies would install a second, published copy beside the tarball, or fail to resolve.

A `release` seed is never rewritten, flag or not, so a release tag and a merge-back pin keep
installing `X.Y.Z` from npm. Without the flag the export is unchanged. Only the exported copy is
rewritten: the committed seeds, and so `check-seeds.mjs`, never see the tarball URLs. An `ag-charts-*`
dependency that is not one of the eight packages a docs site serves fails the export.

### Mirror refs and sync order

The "Mirror Demo Seeds" workflow (`.github/workflows/demo-seeds-mirror.yml`) publishes the export to
`ag-grid/ag-charts-demos`. Each ref there installs the AG Charts packages differently, and the demo
pages link the ref that suits the site (`getSeedGitRef` in `seedLinks.ts`):

| Mirror ref      | Synced from                                                      | Seeds pinned to the `latest` dist-tag install                                                          | Linked by                                        |
| --------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `staging`       | ag-charts `latest`, after a successful "Deploy to Staging" in CI | the tarballs staging serves, `https://charts-staging.ag-grid.com/npm-packages/<package>.tgz`           | staging, local and preview builds                |
| `bX.Y.Z`        | a push to the release branch `bX.Y.Z`                            | the tarballs of that release's archive, `<production>/charts/archive/X.Y.Z/npm-packages/<package>.tgz` | the archive deployed at `/charts/archive/X.Y.Z/` |
| `release-X.Y.Z` | the tag `release-X.Y.Z`, whose seeds pin `X.Y.Z` (`release`)     | not applicable: `X.Y.Z` from npm, as tagged                                                            | production, for version `X.Y.Z`                  |
| `latest`        | the newest `release-X.Y.Z` tag only                              | not applicable: the released seeds, `X.Y.Z` from npm                                                   | nothing                                          |

The rules that follow from that:

- **The mirror's `latest` is released seeds only.** A push to ag-charts `latest` does not sync it. It
  moves when a `release-X.Y.Z` tag is pushed, to that tag's seeds, and only if no newer release is
  already tagged in the mirror (a hotfix on an older line leaves it). The check is repeated on every
  push attempt, so two tag runs in flight cannot leave it on the older release. The tag run also
  waits (up to 20 minutes) for npm to serve the release's packages before it moves the branch, and
  fails with the branch untouched if they do not appear; re-run it once the release is published. So
  it always works from published packages, whatever the state of the staging site or the release
  branches.
- **Staging is synced after its deploy.** CI's "Sync Demo Seeds (staging)" job calls the workflow once
  the "Deploy to Staging" step has succeeded, because the seeds it publishes name tarballs that only
  exist once that deploy has put them on the site. The sync is for the deployed commit, so a seed
  opened from staging installs the build staging was made from. The post-deploy verification
  (`.github/workflows/post-deploy-verification.yml`) starts when CI succeeds, so it runs after the
  sync and checks the staging links and tarballs (`tools/ci/check-demo-seed-links.mjs`). A failed
  sync fails the `latest` CI run, which skips the whole post-deploy verification, not only the seed
  check. To re-sync `staging`, re-run the failed "Sync Demo Seeds (staging)" job; the workflow's
  manual dispatch syncs only release branches and release tags. A re-run for a commit older than the
  one the mirror's `staging` last synced (named in its head commit's message) leaves the branch as it
  is, so it cannot undo a newer deployment's sync; if GitHub cannot compare the two commits the job
  fails instead, and is re-run.
- **A release branch can be ahead of its archive.** `bX.Y.Z` syncs on every push to the branch, and
  its tarball URLs resolve only once the archive for that release is deployed, so between a push and
  the next archive deploy the branch's seeds may install what the archive does not hold yet. This is
  known and accepted; the demo pages link `bX.Y.Z` only from the archive itself.
- **A release tag is exported as tagged.** The tagged commit's seeds pin `X.Y.Z` (`pinSource`
  `release`), so they are not rewritten. The export names the ref it was made for, so the tag lands
  on a commit on top of the mirror's `bX.Y.Z` (the branch holds the rewritten seeds, and its own push
  can run after the tag's). The tag run fast-forwards `bX.Y.Z` to the tagged commit in the same
  push, so the tag is on a branch, and the branch's next sync builds on top of it. A mirror tag that
  already holds different content fails the run.
- **A release pin carried in by a merge-back is not rewritten.** Where ag-charts `latest` carries an
  `X.Y.Z` pin from a merge-back (see below), its seeds are `release` seeds, so `staging` installs
  that release from npm instead of the build until the next beta bump restores `latest`.

### A release carried in by a merge-back

Release branches are merged back into `latest` several times per release, both directly and
through `bX.Y.Z-to-latest` branches, and git carries the release branch's pin lines across without
a conflict. Before the release both sides pin `latest`, so nothing changes. After it, the release
branch can carry the tagged `X.Y.Z` pins, and `latest` would otherwise fail `check-seeds.mjs` on the
merge. So where the workspace carries a pre-release, a plain `X.Y.Z` is accepted too, provided the
seeds agree on it completely: every `ag-charts-*` dependency in every seed's `package.json`, React
seeds and ports alike, and every manifest's `pinnedVersion`, with `pinSource` `release`. A plain
version only ever comes from a tagged Release Prep, which publishes it to npm, so the seeds still
install. Anything else, a mixture of pins or a pre-release pin such as `14.3.0-beta.1`, is held to
`latest`, and the check's message lists which seeds carry which pin.

`generate-react-seed.mjs` and `pin-ports.mjs` keep such a release by default, so regenerating a
React seed after a demo change leaves it, and the other seeds, as they were. Passing `--reset-pin`
to either drops it and writes the pin the workspace version calls for. `tools/bump-versions.sh`
passes it on every bump, so the next version bump puts `latest` back.

Every message names the pin and the rule that chose it, for example
`14.2.0 (release carried in by a merge-back; the next beta bump restores latest)` or
`latest (npm dist-tag: workspace version 14.3.0-beta.20260920 is a pre-release, which public npm does not have)`.

### Pins through a release

- **Cutting the branch.** `tools/create-release-automated.sh` (and `create-release.sh`) checks out
  `bX.Y.Z` and runs `tools/bump-versions.sh` twice: to `X.Y.Z`, which pins `X.Y.Z`, then to the
  branch's first `X.Y.Z-beta.*`, which pins `latest` again. Both bumps pass `--reset-pin`.
- **Beta bumps.** `update-release.sh` and the Bump Beta Version workflow (`beta-publish.yml`) run
  `bump-versions.sh`, so the seeds pin `latest` on every branch after a beta bump, and a carried-in
  release on `latest` is dropped at the next weekly bump.
- **"Release X.Y.Z Prep".** This commit is made outside this repository's release scripts, and is
  what gets tagged `release-X.Y.Z`. It changes exactly the files `bump-versions.sh` writes, run
  with the plain version, which pins `X.Y.Z` with `pinSource` `release`, so the tagged commit's
  pins are what production links and what `check-seeds.mjs --pins` expects there.
- **Merging a release branch into `latest`.** Before the release the merge carries no pin change.
  After it the merge carries the `X.Y.Z` pins, which `latest` accepts as above until its next beta
  bump; nothing needs rerunning on the merge. A merge that leaves the seeds mixed, for example
  after a conflict resolved by hand, fails `check-seeds.mjs`; run
  `node packages/ag-charts-demos/tools/seeds/generate-react-seed.mjs --reset-pin` and
  `node packages/ag-charts-demos/tools/seeds/pin-ports.mjs --reset-pin` to put `latest` back.

## Scripts

All commands run from the repository root.

### `generate-react-seed.mjs`

Regenerates the React seed for every demo (or the ids given) from its golden master. Also
available as `yarn nx run ag-charts-demos:generate-seeds`. Beside the copied demo source it writes
the seed's `src/main.tsx`, which mounts the demo at once. The seed does not wait for the demo's web
fonts: the demos app does that only in an e2e run, for the parity harness (see "Web fonts and the
first render" in the package README), and the parity harness compares the ports with the demos
app, not with this seed.

It reads the pin once, before writing any seed, and keeps a release every seed carries in from a
merge-back unless it is given `--reset-pin` (see "Pins"). `--out <dir>` writes the seeds below
another folder, as the freshness check does.

### Combining the `check-seeds.mjs` flags

`--react`, `--pins`, `--touched <base>` and `--stale` combine: every check asked for runs, in that
order, even after one fails, and the exit status is non-zero if any fails. Stdout carries the
`--stale` JSON and nothing else; every other line, success messages included, goes to stderr, so
`check-seeds.mjs --stale --pins > stale.json` still writes a parseable report.

### `check-seeds.mjs --react`

Regenerates every React seed into a temporary folder and diffs it against the committed one. A
difference fails the check with a summary of what changed. CI runs it, together with `--pins`
below, as `yarn nx run ag-charts-demos:check-seeds` in the lint job, so a demo change must be
committed together with its regenerated seed.

### `check-seeds.mjs --pins`

Fails when a framework port's `ag-charts-*` dependencies, or the `pinnedVersion` / `pinSource` in
its manifest, disagree with what the seeds install (see "Pins" above). The message
names each port and what is off, the pin expected and why, and the command that fixes it. The React
seed is not listed: `--react` regenerates it with its pins.

### `pin-ports.mjs`

Rewrites every framework port to the pinned version: each `ag-charts-*` entry in the port's
`package.json` (whichever dependency section it is in) and `pinnedVersion` / `pinSource` in its
`.seed-manifest.json`, inserting the manifest fields after `framework` if a port lacks them. Values
are replaced in the file text, not re-serialised, so each port keeps its own JSON formatting.
Reports what it changed; changes nothing when every port is already in step.

`tools/bump-versions.sh` runs it with `--reset-pin` right after regenerating the React seeds the
same way, so a version bump moves the ports' pins in the same commit. Run it by hand after adding a
port, or when `--pins` fails. Without `--reset-pin` it keeps a release every seed carries in from a
merge-back; with it, it writes the pin the workspace version calls for (see "Pins"):

```sh
node packages/ag-charts-demos/tools/seeds/pin-ports.mjs [--reset-pin]
```

### `check-seeds.mjs --stale [--fail-on-stale]`

Reports the ports whose manifest no longer matches the hash of their golden master (sibling-demo
imports included, so a shared module's change lists every demo that uses it), as JSON on stdout:

```json
{
    "stale": [
        {
            "demo": "trading-terminal",
            "framework": "angular",
            "sourceHash": "sha256-…",
            "manifestHash": "sha256-…",
            "sourceCommit": "…",
            "manifestCommit": "…"
        }
    ]
}
```

`sourceHash` and `sourceCommit` describe the golden master now; `manifestHash` and
`manifestCommit` are what the port was last synced to. A manifest without a `sourceHash` has never
been synced and is reported. The React seed is never listed here; `--react` covers it.

It is a report, so it exits 0 whatever it finds unless `--fail-on-stale` is passed, and it needs
nothing installed: the generator and its Prettier dependency are only loaded for `--react`. The
lint job prints it as non-blocking warnings, and the parity run reads it to skip stale ports.

### `check-seeds.mjs --touched <base>`

Fails when a port the change edits is still stale: a file under `seeds/<demo>/<framework>/` differs
between `<base>` and `HEAD`, and the port's manifest is behind its golden master. A port is aligned
by editing it and restamping its manifest; edited and still stale means the restamp was forgotten,
and the blocking parity run, which skips stale ports, would not compare it. The message names each
port, the files that touched it and the stamp command. Changes to a port's `package.json`,
`.seed-manifest.json` and root `README.md` alone do not count. `pin-ports.mjs` rewrites the first
two in every port on each version bump and at the release-branch cut, stale or not; the README
carries no demo behaviour and is not part of the demo source hash, so editing it aligns nothing. A
README edited together with any other port file still counts, as does one below the port root.

A stale port is excused only when it was already stale at `<base>` **and** the change moves its React
demo's source hash. That is an API migration swept across the demo and every port (a rename that
the ports have to follow, say): the change did not cause the drift and cannot clear it, so it is
reported as a warning ("nothing to restamp on this PR") and left for the release-branch cut to
align. A port that was stale at `<base>` but whose demo the change leaves alone is an alignment,
which only ever edits ports that were already stale, and it still fails if it was not restamped.
Staleness and the demo's hash at `<base>` are read from `<base>`'s own demo sources and port
manifests (`findStalePortsAtBase`), not from the working tree, and hashed with `HEAD`'s hashing
code. Under GitHub Actions the warning is emitted as a `::warning` annotation.

It compares the trees at `<base>` and `HEAD`, so it needs no merge base and works in a shallow
clone once `<base>` is fetched (`<base>`'s demos and manifests are extracted with `git archive`);
uncommitted changes are not seen. CI runs it in the lint job with the same base as the affected
checks (`findTouchedStalePorts` in `stale-ports.mjs` takes the changed files as input, for the
unit tests):

```sh
node packages/ag-charts-demos/tools/seeds/check-seeds.mjs --touched origin/latest
```

### `stamp-port-manifest.mjs <demo> <framework>`

Records that a port is in step with its golden master by rewriting the manifest's `sourceHash`
and `sourceCommit` from the current source (the commit is kept when the hash has not moved).
Every other field is left as it was. Run it once the
port reproduces the demo change, and commit the manifest with the port; `--stale` then stops
reporting it.

```sh
node packages/ag-charts-demos/tools/seeds/stamp-port-manifest.mjs trading-terminal angular
```

### `port-spec-plan.mjs` and `run-port-specs.mjs`

The CI step "playwright functional specs on framework ports" runs the demos' functional specs
(`e2e/*.spec.ts`, the `test:e2e` suite) against each port, as its own `port-specs` matrix entry of the
job that runs the parity suites and from the same built seed `dist/`, so nothing is built twice. The two scripts split the work along the
line the parity step already draws: git is set up on the runner, Playwright is in the container.

`port-spec-plan.mjs [--stale-report <file>] [--out <file>]` runs on the runner. It lists every port
with a manifest, drops the stale ones (worked out with `findStalePorts`, or read from a
`check-seeds.mjs --stale` report when one is given) and writes the plan, `{ run, skipped }`,
as JSON. Each entry to run carries the port's `dist` and the `--grep` that selects only its demo's
specs, since a port is a single-demo app and cannot answer the others'. Stale ports are named in a
`::warning` annotation and in the job output, as in the parity step; when nothing is left to run it
says so and the step passes.

`run-port-specs.mjs --plan <file> [--port-base <port>] [-- <playwright args>]` runs in the
container, from the demos package. For each port in turn it serves the `dist` with
`e2e/parity/serve-dist.mjs`, runs `playwright test -g <demo>` with `DEMOS_BASE_URL` pointing at it,
and stops the server. Each port gets its own JUnit report (`reports/ag-charts-demos-e2e-port-<demo>-<framework>.xml`)
and results folder (`test-results/ports/<demo>-<framework>`). A failing port is named in an `::error`
annotation and in the closing summary, and the exit status is non-zero if any port failed or could not
run (no built `dist`). To try it by hand, build the ports, then:

```sh
node packages/ag-charts-demos/tools/seeds/port-spec-plan.mjs --out /tmp/plan.json
(cd packages/ag-charts-demos && node tools/seeds/run-port-specs.mjs --plan /tmp/plan.json)
```

A port that is edited and restamped by the alignment PR at a release cut is current again, so this
step runs its specs there.

### `export-seed-mirror.mjs --out <dir> --ref <ref> [--charts-build <prefix>]`

Builds the tree the "Mirror Demo Seeds" workflow publishes to `ag-grid/ag-charts-demos` (see "Seed
projects" in the package README) into an empty folder, from the seeds in this checkout. Every
folder with a manifest is copied to `<demo>/<framework>/`, with its demo's `<framework>.PORTING.md`;
the root README, the per-demo READMEs, `.gitignore`, `.vscode/settings.json` and `LICENSE.txt` are
written beside them. A relative Markdown link to anything the mirror does not carry, such as the
demo source under `src/demos/`, is rewritten to the same path in `ag-grid/ag-charts` at `<ref>`, the
branch or tag being published; a link to a path that does not exist fails the export.

```sh
node packages/ag-charts-demos/tools/seeds/export-seed-mirror.mjs --out /tmp/mirror --ref latest
```

`--charts-build <prefix>` additionally points the seeds pinned to the `latest` dist-tag at build
tarballs served under `<prefix>` (see "Installing a build instead of `latest`" under "Pins"):

```sh
node packages/ag-charts-demos/tools/seeds/export-seed-mirror.mjs --out /tmp/mirror --ref staging \
    --charts-build https://charts-staging.ag-grid.com/npm-packages
```

## How a port gets aligned

1. A PR changes a React demo. Its ports are now stale, which is expected: the lint job's "Stale
   demo ports" step warns without blocking, and the blocking parity run skips them, listing each
   in its output and in `summary.json`. The ports stay stale on `latest` until the next release.
2. When a release branch `bX.Y.Z` is cut, the "Demo Port Alignment" workflow
   (`.github/workflows/demo-port-align.yml`) runs the stale report on it. With nothing stale it ends
   there. Otherwise it runs the `/port-showcases` skill headlessly, which ports each React change
   following the port's `seeds/<demo>/<framework>.PORTING.md` (keeping the React CSS and class
   names, which the pixel comparison depends on), restamps the manifests with
   `stamp-port-manifest.mjs` and runs the gates, then opens one PR into the release branch listing
   the stale ports and the gate results. It can also be run by hand from the Actions tab, with the
   release branch as input.
3. The PR is gated by CI like any other. Once restamped a port is current again, so the parity run
   compares it: every port screenshot must match React within tolerance. The lint job's
   `check-seeds.mjs --touched` fails a PR that aligns a port without restamping it.

To align ports yourself on any branch, run `/port-showcases [demo] [framework]` in Claude Code. The
functional specs must pass with `DEMOS_BASE_URL` pointing at an aligned port too: CI runs them against
every current port (`port-spec-plan.mjs`, above; `e2e/parity/README.md`).
