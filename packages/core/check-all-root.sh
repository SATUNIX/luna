#!/usr/bin/env bash
# Run one npm check script the way a root container with a deep temporary directory does: uid 0, an
# environment holding nothing but what is set here, and scratch HOME, pi agent directory and TMPDIR,
# the last longer than a Unix socket address (108 bytes). A check that relies on file modes stopping
# it, on whose files it sees or on a short temporary path fails here and nowhere else.
#
# Usage, as root, in a checkout root owns with its dependencies installed, below directories that root
# owns or that everyone may enter (a sandbox's user namespace cannot pass another user's closed one):
#   bash packages/core/check-all-root.sh test:security
#   bash packages/core/check-all-root.sh check:all -- --jobs=4 --check-timeout=600
#
# The scratch directory is under /tmp, not $TMPDIR: the firewall rates a write under /root, /opt or
# another system directory as one, wherever TMPDIR points. An npm cache named in npm_config_cache is
# passed on, so a host with no network can use one filled earlier. The `root` job in ci.yml runs this.
# Pinned by tests/check-all-suite-smoke.ts and tests/workflow-policy-smoke.ts.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "check-all-root: run this as root (uid 0)" >&2; exit 2; }
[ "$#" -gt 0 ] || { echo "usage: check-all-root.sh <npm script> [-- args]" >&2; exit 2; }
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
scratch="$(mktemp -d /tmp/luna-check-root-XXXXXX)"
trap 'rm -rf "$scratch"' EXIT
tmp="$scratch/$(printf 'long-temporary-directory-%.0s' 1 2 3 4 5)"
mkdir -m 700 "$scratch/home" "$scratch/agent" "$tmp"
echo "check-all-root: npm run $* as uid 0, node $(node --version), $(git --version), TMPDIR of ${#tmp} bytes"
env -i PATH="$PATH" HOME="$scratch/home" PI_CODING_AGENT_DIR="$scratch/agent" TMPDIR="$tmp" LANG=C.UTF-8 \
  ${CI:+CI="$CI"} ${npm_config_cache:+npm_config_cache="$npm_config_cache"} npm run -s "$@"
