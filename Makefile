# mLens local test/coverage commands.
# Requirements: Node 22+, pnpm, Docker for the cluster targets.
SHELL := /bin/bash
.DEFAULT_GOAL := help

ROOT := $(CURDIR)
MLENS_TEST_KUBECONFIG ?= $(ROOT)/tests/.tmp/kubeconfig
MLENS_TEST_CONTEXT ?= mlens-p0
export MLENS_TEST_KUBECONFIG
export MLENS_TEST_CONTEXT

.PHONY: help install typecheck build check cluster-up cluster-down \
	test-unit test-e2e test-e2e-local test-all coverage sonar clean

help:
	@printf '%s\n' \
	  'mLens targets:' \
	  '  make install        pnpm install' \
	  '  make typecheck      TypeScript main/preload/renderer' \
	  '  make build          typecheck + production build' \
	  '  make check          typecheck + build' \
	  '  make cluster-up     real minikube in Docker + P0/P1 fixtures' \
	  '  make cluster-down   delete the minikube test cluster and tests/.tmp' \
	  '  make test-unit      Vitest pure utility tests' \
	  '  make test-e2e       Playwright Electron suite (cluster when kubeconfig exists)' \
	  '  make test-e2e-local Playwright launch/catalog/security only' \
	  '  make test-all       unit + E2E' \
	  '  make coverage       Vitest + Electron main coverage -> coverage/' \
	  '  make sonar          coverage + sonar-scanner (if installed)' \
	  '  make clean          remove coverage/, reports and tests/.tmp'

install:
	pnpm install

typecheck:
	pnpm typecheck

build:
	pnpm build

check: typecheck build

cluster-up:
	bash tests/cluster/up.sh

cluster-down:
	bash tests/cluster/down.sh

test-unit:
	pnpm test:unit

test-e2e:
	pnpm test:e2e

test-e2e-local:
	pnpm test:e2e:local

test-all:
	pnpm test

coverage:
	pnpm coverage

sonar:
	@command -v sonar-scanner >/dev/null 2>&1 || { \
	  echo "sonar-scanner is not installed. Install SonarScanner CLI or upload coverage/*.info manually." >&2; \
	  exit 1; \
	}
	pnpm coverage
	sonar-scanner

clean:
	rm -rf coverage tests/.tmp test-results playwright-report
