#!/bin/bash

set -eu

npx rimraf -g dist/ 'packages/*/dist/' 'libraries/*/dist/' 'plugins/*/dist/' 'external/*/dist/' 'packages/ag-charts-website/node_modules/.vite/ packages/ag-charts-website/.astro/'
# Only this checkout's .nx: the Nx cache in ~/.nx is shared by every worktree, and `nx reset` clears it
# for all of them.
rimraf .nx/
echo Cleaned
