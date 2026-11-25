#!/usr/bin/env bash
# Bring up the real P0 test cluster. No API mocks are involved.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROFILE="${MLENS_TEST_MINIKUBE_PROFILE:-mlens-p0}"
TMP="$ROOT/tests/.tmp"

VERSION_ARGS=()
if [[ -n "${MLENS_TEST_K8S_VERSION:-}" ]]; then
  VERSION_ARGS=(--kubernetes-version="$MLENS_TEST_K8S_VERSION")
fi

for bin in minikube kubectl docker; do
  command -v "$bin" >/dev/null 2>&1 || { echo "Missing required binary: $bin" >&2; exit 1; }
done

if ! docker info >/dev/null 2>&1; then
  echo "Docker daemon is not running; minikube needs it for the Docker driver." >&2
  exit 1
fi

if [[ ${#VERSION_ARGS[@]} -gt 0 ]]; then
  minikube start -p "$PROFILE" --driver=docker --cpus=2 --memory=4096 --wait=all "${VERSION_ARGS[@]}"
else
  minikube start -p "$PROFILE" --driver=docker --cpus=2 --memory=4096 --wait=all
fi

# Metrics are part of the P0 contract; absence is a separate manual/negative case.
minikube -p "$PROFILE" addons enable metrics-server >/dev/null

kubectl --context "$PROFILE" apply -f "$ROOT/tests/fixtures/p0.yaml"
kubectl --context "$PROFILE" apply -f "$ROOT/tests/fixtures/vstask-crd.yaml"
kubectl --context "$PROFILE" wait --for=condition=Established crd/vstasks.example.com --timeout=60s
kubectl --context "$PROFILE" apply -f "$ROOT/tests/fixtures/vstask-cr.yaml"

if command -v helm >/dev/null 2>&1; then
  helm --kube-context "$PROFILE" upgrade --install p0-release "$ROOT/tests/fixtures/p0-chart" \
    --namespace mlens-p0 --create-namespace --wait --timeout 120s >/dev/null
fi
kubectl --context "$PROFILE" -n mlens-p0 rollout status deployment/p0-web --timeout=180s
kubectl --context "$PROFILE" -n mlens-p0 wait --for=condition=Ready pod/p0-shell --timeout=120s

for _ in $(seq 1 60); do
  if kubectl --context "$PROFILE" get --raw /apis/metrics.k8s.io/v1beta1 >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

mkdir -p "$TMP"
kubectl --context "$PROFILE" config view --minify --raw > "$TMP/kubeconfig"
chmod 600 "$TMP/kubeconfig"

cat <<EOF
P0 cluster is ready.

export MLENS_TEST_KUBECONFIG="$TMP/kubeconfig"
export MLENS_TEST_CONTEXT="$PROFILE"

Build and run the tests:
  pnpm build
  MLENS_TEST_KUBECONFIG="$TMP/kubeconfig" pnpm test:e2e
EOF
