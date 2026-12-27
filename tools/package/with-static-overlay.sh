#!/bin/bash
# Runs a pack command with a package's static/ folder overlaid on the directory being packed: copies every
# file under <static dir> to the same relative path in the current directory, runs the command, then removes
# exactly the files and directories it created, whether the command succeeds or fails. It refuses to overwrite
# anything already there. static/ itself is excluded from the tarball by the package's .npmignore.
#
# When the overlay has an AGENTS.md (the package's guide for coding agents), a CLAUDE.md importing it is
# written alongside for the same duration. CLAUDE.md is generated rather than kept in static/ because Claude
# Code loads every CLAUDE.md under the directory it works in, so agents working in this repo would pick it up.
#
# Usage (from the directory being packed): with-static-overlay.sh <static dir> <command...>

set -eu

if [ $# -lt 2 ]; then
    echo "Usage: with-static-overlay.sh <static dir> <command...>" >&2
    exit 2
fi
STATIC=${1%/}
shift

if [ ! -d "${STATIC}" ]; then
    echo "with-static-overlay: no static folder at ${STATIC}" >&2
    exit 1
fi

# Relative paths of everything to place, checked up front so nothing is copied when any target exists.
FILES=()
while IFS= read -r -d '' file; do
    FILES+=("${file#"${STATIC}"/}")
done < <(find "${STATIC}" -mindepth 1 \( -type f -o -type l \) -print0 | sort -z)
if [ -f "${STATIC}/AGENTS.md" ] && [ ! -e "${STATIC}/CLAUDE.md" ]; then
    FILES+=(CLAUDE.md)
fi
if [ ${#FILES[@]} -eq 0 ]; then
    echo "with-static-overlay: ${STATIC} is empty" >&2
    exit 1
fi
for file in "${FILES[@]}"; do
    if [ -e "${file}" ] || [ -L "${file}" ]; then
        echo "with-static-overlay: $(pwd)/${file} already exists; not overwriting" >&2
        exit 1
    fi
    dir=$(dirname "${file}")
    while [ "${dir}" != "." ]; do
        if { [ -e "${dir}" ] || [ -L "${dir}" ]; } && [ ! -d "${dir}" ]; then
            echo "with-static-overlay: $(pwd)/${dir} exists and is not a directory" >&2
            exit 1
        fi
        dir=$(dirname "${dir}")
    done
done

CREATED_FILES=()
CREATED_DIRS=()
cleanup() {
    local i
    for file in ${CREATED_FILES[@]+"${CREATED_FILES[@]}"}; do
        rm -f "${file}"
    done
    # Deepest first, and only directories this script made.
    for ((i = ${#CREATED_DIRS[@]} - 1; i >= 0; i--)); do
        rmdir "${CREATED_DIRS[i]}" 2>/dev/null || true
    done
}
trap cleanup EXIT

for file in "${FILES[@]}"; do
    dir=$(dirname "${file}")
    missing=()
    while [ "${dir}" != "." ] && [ ! -d "${dir}" ]; do
        missing=("${dir}" ${missing[@]+"${missing[@]}"})
        dir=$(dirname "${dir}")
    done
    for dir in ${missing[@]+"${missing[@]}"}; do
        mkdir "${dir}"
        CREATED_DIRS+=("${dir}")
    done
    CREATED_FILES+=("${file}")
    if [ "${file}" = CLAUDE.md ] && [ ! -e "${STATIC}/CLAUDE.md" ]; then
        printf 'See AGENTS.md for a guide to this package for coding agents.\n\n@AGENTS.md\n' > CLAUDE.md
    else
        cp -P "${STATIC}/${file}" "${file}"
    fi
done

"$@"
