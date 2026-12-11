#!/usr/bin/env node
/* eslint-disable no-console */
// Builds the standalone React seeds of the showcase demos once per AG Charts version, for the
// showcase benchmark (see README.md beside this file).
//
//   node packages/ag-charts-demos/e2e/benchmark/build-sides.mjs \
//       --side base=npm:15.0.0 --side head=local [--demo trading-terminal --demo web-analytics --demo procurement] [--out <dir>]
//
// A side is `npm:<version>` (the published packages) or `local` (the tarballs `nx pack <pkg>
// --configuration production` leaves in dist/packages, as tools/benchmark/swap-local-lib.sh uses;
// run the packs first). For each side and demo the seed is copied to `<out>/<side>/<demo>`, its
// charts packages are pointed at the side's version, it is installed with npm and built with Vite.
// The seed in the repo is never touched. Three changes are made to the copy, and only to the copy:
//
// - `ag-charts-*` dependencies and `overrides` name the side's packages, so the whole charts graph
//   (types, core, locale, community, enterprise, react) comes from one version.
// - The Vite config splits every `ag-charts-*` module into its own chunk, `ag-charts-*.js`, so that
//   script time can later be attributed to the library by URL. Both sides get the same split.
// - `src/main.tsx` waits for the declared web fonts before the first render when the page is
//   loaded with `?deterministic=1`, as the demos app shell does (src/App.tsx, src/fonts.ts). The
//   standalone seed renders at once, so its charts would lay out twice, once in the fallback font.
//   The wait is the shell's own `fonts.ts` and `deterministicMode.ts`, copied in unchanged.
//
// Writes `<out>/<side>/<demo>/dist` and `<out>/build-manifest.json`, which records for each build
// the resolved versions of every dependency that is not a charts package (they must match across
// sides, or the comparison is not like-for-like), the chunk sizes and a hash of the charts chunk.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEMOS_ROOT = resolve(HERE, '../..');
const REPO_ROOT = resolve(DEMOS_ROOT, '../..');
const CHARTS_PACKAGES = [
    'ag-charts-types',
    'ag-charts-core',
    'ag-charts-locale',
    'ag-charts-community',
    'ag-charts-enterprise',
    'ag-charts-react',
];

function readArgs(argv) {
    const args = { sides: [], demos: [], out: join(REPO_ROOT, 'dist/demo-benchmark') };
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const value = argv[++i];
        if (value == null) throw new Error(`${flag} needs a value`);
        if (flag === '--side') {
            const [name, spec] = value.split('=');
            if (!name || !spec || !(spec === 'local' || spec.startsWith('npm:'))) {
                throw new Error(`--side takes <name>=npm:<version> or <name>=local, not ${value}`);
            }
            args.sides.push({ name, spec });
        } else if (flag === '--demo') args.demos.push(value);
        else if (flag === '--out') args.out = resolve(value);
        else throw new Error(`unknown argument ${flag}`);
    }
    if (args.sides.length === 0) throw new Error('name at least one --side');
    if (args.demos.length === 0) args.demos = ['trading-terminal', 'web-analytics', 'procurement'];
    return args;
}

/** The dependency spec of each charts package for a side. */
function chartsSpecs(spec) {
    if (spec.startsWith('npm:')) {
        const version = spec.slice('npm:'.length);
        return Object.fromEntries(CHARTS_PACKAGES.map((pkg) => [pkg, version]));
    }
    return Object.fromEntries(
        CHARTS_PACKAGES.map((pkg) => {
            const tgz = join(REPO_ROOT, 'dist/packages', `${pkg}.tgz`);
            if (!existsSync(tgz)) {
                throw new Error(`${tgz} is missing: run yarn nx pack ${pkg} --configuration production first`);
            }
            return [pkg, `file:${tgz}`];
        })
    );
}

const VITE_CONFIG = `import { defineConfig } from 'vite';

// Written by e2e/benchmark/build-sides.mjs: the seed's own config, plus every ag-charts-* module in a
// chunk of its own so that script time can be attributed to the library by URL.
export default defineConfig({
    // Relative asset URLs, so each side serves every demo from one root: <root>/<demo>/dist/.
    base: './',
    oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
    build: {
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [{ name: 'ag-charts', test: /[\\\\/]node_modules[\\\\/]ag-charts-/ }],
                },
            },
        },
    },
});
`;

/** The seed's main.tsx, with the demos app shell's font wait in front of the first render. */
function patchMain(source) {
    const render = 'createRoot(container).render(';
    if (!source.includes(render)) throw new Error('main.tsx no longer calls createRoot(container).render(');
    const imports = "import { beforeFirstRender } from './benchmark-fonts';\n";
    // Top-level await is fine in an ES module entry; the demos app awaits the same promise in its
    // lazy loader before it renders the demo.
    return imports + source.replace(render, `await beforeFirstRender();\n${render}`);
}

function copySeed(demo, dest) {
    const seed = join(DEMOS_ROOT, 'seeds', demo, 'react');
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dest, { recursive: true });
    cpSync(seed, dest, {
        recursive: true,
        filter: (src) => !/[\\/](node_modules|dist)([\\/]|$)/.test(src.slice(seed.length)),
    });
    // The shell's font wait, copied unchanged; fonts.ts imports './deterministicMode'.
    cpSync(join(DEMOS_ROOT, 'src/fonts.ts'), join(dest, 'src/benchmark-fonts.ts'));
    cpSync(join(DEMOS_ROOT, 'src/deterministicMode.ts'), join(dest, 'src/deterministicMode.ts'));
    const main = join(dest, 'src/main.tsx');
    writeFileSync(main, patchMain(readFileSync(main, 'utf8')));
    rmSync(join(dest, 'vite.config.ts'));
    writeFileSync(join(dest, 'vite.config.mjs'), VITE_CONFIG);
}

function pointAtSide(dest, specs) {
    const file = join(dest, 'package.json');
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    for (const name of Object.keys(pkg.dependencies)) {
        if (specs[name]) pkg.dependencies[name] = specs[name];
    }
    pkg.overrides = { ...specs };
    writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
}

function run(cmd, args, cwd) {
    execFileSync(cmd, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, CI: '1' } });
}

/** Every installed package that is not a charts package, with its version. */
function resolvedVersions(dest) {
    const lock = JSON.parse(readFileSync(join(dest, 'package-lock.json'), 'utf8'));
    const versions = {};
    for (const [path, entry] of Object.entries(lock.packages ?? {})) {
        if (!path.startsWith('node_modules/')) continue;
        const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
        if (CHARTS_PACKAGES.includes(name)) continue;
        versions[path.slice('node_modules/'.length)] = entry.version;
    }
    return versions;
}

function chartsVersions(dest) {
    return Object.fromEntries(
        CHARTS_PACKAGES.map((pkg) => {
            const file = join(dest, 'node_modules', pkg, 'package.json');
            return [pkg, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).version : null];
        })
    );
}

function describeDist(dist) {
    const assets = join(dist, 'assets');
    const chunks = {};
    let chartsHash = null;
    for (const name of readdirSync(assets)) {
        const file = join(assets, name);
        chunks[name] = statSync(file).size;
        if (/^ag-charts.*\.js$/.test(name)) {
            chartsHash = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
        }
    }
    if (chartsHash == null) throw new Error(`${dist}: no ag-charts-*.js chunk; the split did not apply`);
    return { chunks, chartsHash };
}

const args = readArgs(process.argv.slice(2));
const manifestFile = join(args.out, 'build-manifest.json');
const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : { builds: {} };

for (const side of args.sides) {
    const specs = chartsSpecs(side.spec);
    for (const demo of args.demos) {
        const dest = join(args.out, side.name, demo);
        const started = Date.now();
        console.log(`== ${side.name} (${side.spec}) ${demo} -> ${dest}`);
        copySeed(demo, dest);
        pointAtSide(dest, specs);
        // --install-links: a file: tarball is unpacked like a registry package, not linked.
        run('npm', ['install', '--no-audit', '--no-fund', '--prefer-offline', '--install-links'], dest);
        const installed = Date.now();
        run(join(dest, 'node_modules/.bin/vite'), ['build', '--logLevel', 'warn'], dest);
        manifest.builds[`${side.name}/${demo}`] = {
            side: side.name,
            spec: side.spec,
            demo,
            dist: join(dest, 'dist'),
            builtAt: new Date().toISOString(),
            installMs: installed - started,
            buildMs: Date.now() - installed,
            chartsVersions: chartsVersions(dest),
            otherVersions: resolvedVersions(dest),
            ...describeDist(join(dest, 'dist')),
        };
    }
}

// Like-for-like guard: per demo, every side must have resolved the same non-charts dependencies.
for (const demo of args.demos) {
    const builds = Object.values(manifest.builds).filter((build) => build.demo === demo);
    for (const build of builds.slice(1)) {
        const a = builds[0].otherVersions;
        const b = build.otherVersions;
        const differing = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => a[key] !== b[key]);
        if (differing.length > 0) {
            throw new Error(
                `${demo}: ${builds[0].side} and ${build.side} resolved different dependencies: ${differing.join(', ')}`
            );
        }
    }
}

// Each side is served from its own root (e2e/parity/serve-dist.mjs needs an index.html there), with
// every demo at <root>/<demo>/dist/.
for (const side of args.sides) {
    const built = readdirSync(join(args.out, side.name)).filter((demo) =>
        existsSync(join(args.out, side.name, demo, 'dist'))
    );
    const links = built.map((demo) => `<li><a href="./${demo}/dist/?deterministic=1">${demo}</a></li>`);
    writeFileSync(join(args.out, side.name, 'index.html'), `<!doctype html>\n<ul>${links.join('')}</ul>\n`);
}

mkdirSync(args.out, { recursive: true });
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
console.log(`wrote ${manifestFile}`);
