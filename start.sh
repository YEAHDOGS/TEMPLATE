#!/bin/sh
# DOGS app setup (see start.js). Run once in a fresh copy of the template.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Install Node.js 24 or newer from https://nodejs.org, then run this again."; exit 1; }
exec node start.js "$@"
