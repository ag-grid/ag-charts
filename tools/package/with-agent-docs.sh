#!/bin/bash
# Runs a pack command with the package's guide for coding agents at the package root: copies
# tools/package/agent-docs/<package>.md to ./AGENTS.md, writes a ./CLAUDE.md that imports it, runs the
# command, then removes both. The root .gitignore ignores **/AGENTS.md and **/CLAUDE.md, and a package-root
# CLAUDE.md would be loaded by agents working in this repo, so the files exist only while packing.
#
# Usage (from the directory being packed): with-agent-docs.sh <package name> <command...>

set -eu

PACKAGE=$1
shift
SOURCE="$(dirname "$0")/agent-docs/${PACKAGE}.md"

if [ ! -f "${SOURCE}" ]; then
    echo "with-agent-docs: no guide at ${SOURCE}" >&2
    exit 1
fi
if [ -e AGENTS.md ] || [ -e CLAUDE.md ]; then
    echo "with-agent-docs: $(pwd) already has AGENTS.md or CLAUDE.md; not overwriting" >&2
    exit 1
fi

trap 'rm -f AGENTS.md CLAUDE.md' EXIT
cp "${SOURCE}" AGENTS.md
printf 'See AGENTS.md for a guide to this package for coding agents.\n\n@AGENTS.md\n' > CLAUDE.md
"$@"
