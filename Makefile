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
	test-unit test-e2e test-e2e-local test-all coverage sonar clean \
	dist-all dist-mac dist-linux dist-win dist-clean docker-check publish-electron

# Local multi-platform release builds. macOS runs natively; Linux and Windows
# run in the same Electron builder images as .gitlab-ci.yml. The containers are
# linux/amd64 so node-pty is compiled/packaged for x64 even on an arm64 Mac.
DOCKER ?= docker
DOCKER_PLATFORM ?= linux/amd64
PNPM_VERSION ?= 12.23.0
BUILDER_LINUX ?= harbor.mws-team.ru/hub.docker.com/electronuserland/builder:22
BUILDER_WIN ?= harbor.mws-team.ru/hub.docker.com/electronuserland/builder:wine
RELEASE_DIR ?= release
NODE_MODULES_LINUX_VOLUME ?= mlens-node-modules-linux-x64
NODE_MODULES_WIN_VOLUME ?= mlens-node-modules-win-x64
PNPM_STORE_VOLUME ?= mlens-pnpm-store
ELECTRON_CACHE_VOLUME ?= mlens-electron-cache
ELECTRON_BUILDER_CACHE_VOLUME ?= mlens-electron-builder-cache
NEXUS_HOST ?= https://nexus.mws-team.ru
NEXUS_REPOSITORY ?= repository/kore-public
ELECTRON_VERSION ?= $(shell node -p "require('./package.json').devDependencies.electron.replace(/^[~^]/, '')")
ELECTRON_MIRROR_DIR ?= electron
ELECTRON_PLATFORMS ?= linux-x64 win32-x64 darwin-x64 darwin-arm64

help:
	@printf '%s\n' \
	  'mLens targets:' \
	  '  make install        pnpm install' \
	  '  make typecheck      TypeScript main/preload/renderer' \
	  '  make build          typecheck + production build' \
	  '  make check          typecheck + build' \
	  '  make dist-all       macOS (arm64+x64), Linux x64 and Windows x64 installers' \
	  '  make dist-mac       macOS DMG+ZIP for arm64 and x64 (native)' \
	  '  make dist-linux     Linux AppImage+deb x64 (Docker)' \
	  '  make dist-win       Windows NSIS x64 (Docker + Wine)' \
	  '  make dist-clean     remove release/' \
	  '  make publish-electron  upload Electron zips to Nexus (once, for CI)' \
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

# ── Local release builds ────────────────────────────────────────────────
# macOS runs natively (electron-builder needs macOS tools for the .app/DMG).
# Linux and Windows run in the Electron builder images. A named volume hides the
# host node_modules from the container, so installing Linux/Windows deps never
# clobbers the Mac node_modules; release/ is shared so artifacts land on the host.
docker-check:
	@command -v $(DOCKER) >/dev/null 2>&1 || { \
	  echo "Docker is required for dist-linux/dist-win. Install Docker Desktop or use dist-mac." >&2; exit 1; }
	@$(DOCKER) info >/dev/null 2>&1 || { \
	  echo "Docker is not running. Start Docker Desktop and retry." >&2; exit 1; }

dist-all:
	$(MAKE) dist-clean
	$(MAKE) dist-mac
	$(MAKE) dist-linux
	$(MAKE) dist-win

dist-mac:
	pnpm build
	CSC_IDENTITY_AUTO_DISCOVERY=$${CSC_IDENTITY_AUTO_DISCOVERY:-false} \
	  pnpm exec electron-builder --mac --arm64 --x64 --publish never

dist-linux: docker-check
	$(DOCKER) run --rm --platform $(DOCKER_PLATFORM) \
	  -v "$(ROOT)":/project \
	  -v "$(NODE_MODULES_LINUX_VOLUME)":/project/node_modules \
	  -v "$(PNPM_STORE_VOLUME)":/project/.pnpm-store \
	  -v "$(ELECTRON_CACHE_VOLUME)":/project/.cache/electron \
	  -v "$(ELECTRON_BUILDER_CACHE_VOLUME)":/project/.cache/electron-builder \
	  -w /project \
	  $(BUILDER_LINUX) \
	  bash -lc 'corepack enable && corepack prepare pnpm@$(PNPM_VERSION) --activate && pnpm config set store-dir .pnpm-store && pnpm install --frozen-lockfile && pnpm build && pnpm exec electron-builder --linux --x64 --publish never'

dist-win: docker-check
	$(DOCKER) run --rm --platform $(DOCKER_PLATFORM) \
	  -v "$(ROOT)":/project \
	  -v "$(NODE_MODULES_WIN_VOLUME)":/project/node_modules \
	  -v "$(PNPM_STORE_VOLUME)":/project/.pnpm-store \
	  -v "$(ELECTRON_CACHE_VOLUME)":/project/.cache/electron \
	  -v "$(ELECTRON_BUILDER_CACHE_VOLUME)":/project/.cache/electron-builder \
	  -w /project \
	  $(BUILDER_WIN) \
	  bash -lc 'corepack enable && corepack prepare pnpm@$(PNPM_VERSION) --activate && pnpm config set store-dir .pnpm-store && pnpm install --frozen-lockfile && pnpm build && pnpm exec electron-builder --win --x64 --publish never'

dist-clean:
	rm -rf "$(RELEASE_DIR)"

# GitLab runners cannot reach GitHub releases. Download the Electron runtimes
# here (the Mac can) and publish them to the Nexus raw repository; then set
# ELECTRON_MIRROR=https://nexus.mws-team.ru/repository/kore-public/electron/
# in GitLab CI/CD variables.
publish-electron:
	@: "$${NEXUS_USER:?set NEXUS_USER}"; : "$${NEXUS_PASSWORD:?set NEXUS_PASSWORD}"
	mkdir -p .electron-mirror
	@for arch in $(ELECTRON_PLATFORMS); do \
	  file=electron-v$(ELECTRON_VERSION)-$$arch.zip; \
	  if [ ! -f ".electron-mirror/$$file" ]; then \
	    echo "Downloading $$file"; \
	    curl -fL --retry 3 -o ".electron-mirror/$$file" \
	      "https://github.com/electron/electron/releases/download/v$(ELECTRON_VERSION)/$$file" || exit 1; \
	  fi; \
	  echo "Uploading $$file"; \
	  curl -fsS --retry 3 -u "$$NEXUS_USER:$$NEXUS_PASSWORD" \
	    --upload-file ".electron-mirror/$$file" \
	    "$(NEXUS_HOST)/$(NEXUS_REPOSITORY)/$(ELECTRON_MIRROR_DIR)/v$(ELECTRON_VERSION)/$$file" || exit 1; \
	done
	curl -fL --retry 3 -o .electron-mirror/SHASUMS256.txt \
	  "https://github.com/electron/electron/releases/download/v$(ELECTRON_VERSION)/SHASUMS256.txt"
	curl -fsS --retry 3 -u "$$NEXUS_USER:$$NEXUS_PASSWORD" \
	  --upload-file .electron-mirror/SHASUMS256.txt \
	  "$(NEXUS_HOST)/$(NEXUS_REPOSITORY)/$(ELECTRON_MIRROR_DIR)/v$(ELECTRON_VERSION)/SHASUMS256.txt"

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
