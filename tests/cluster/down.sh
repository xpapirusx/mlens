#!/usr/bin/env bash
# Tear down the P0 minikube profile. Safe to run when it does not exist.
set -euo pipefail

PROFILE="${MLENS_TEST_MINIKUBE_PROFILE:-mlens-p0}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

minikube delete -p "$PROFILE" || true
rm -rf "$ROOT/tests/.tmp"
