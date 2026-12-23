# This crate is a member of the `contract` workspace, so cargo writes the
# WASM to the workspace root's `target/` directory, not to a `target/`
# directory next to this Makefile. Resolve the paths from the workspace root
# so `make build` and `make preflight` work from this directory.
WORKSPACE_DIR := $(realpath $(dir $(lastword $(MAKEFILE_LIST)))/../..)
WASM_FILE := $(WORKSPACE_DIR)/target/wasm32v1-none/release/vault_registry.wasm
# 230 KiB. The batch APIs (register_batch, *_many, delist_many) and the restored
# maintenance, memo, and flag-deadline APIs grew the optimized image past the
# earlier 172 KiB ceiling; the budget was re-baselined to the current image plus
# headroom instead of trimming shipped surface.
WASM_MAX_SIZE := 235520

default: build

all: test

test: build
	cargo test

build:
	stellar contract build --manifest-path $(WORKSPACE_DIR)/Cargo.toml
	@ls -l $(WASM_FILE)

fmt:
	cargo fmt --all

clean:
	cargo clean

# Run all locally-verifiable pre-deploy checks in one step.
# Mirrors what .github/workflows/contract-ci.yml enforces in CI:
#   1. cargo test   — full test suite including event-schema and workflow tests
#   2. optimized build + WASM size guard (budget: 235,520 bytes)
#   3. no_std compatibility check
#
# See docs/contract-upgrade-checklist.md for the full deployment checklist,
# including network, contract ID, and client binding regeneration steps that
# cannot be automated here.
# Print the storage footprint report (see docs/contract-storage-footprint.md).
# The same test also enforces the per-entry budgets during `make test`.
footprint:
	cargo test storage_footprint_report -- --nocapture

check-wasm-size:
	@set -e; SIZE=$$(stat -c%s "$(WASM_FILE)" 2>/dev/null || stat -f%z "$(WASM_FILE)"); \
	MAX=$(WASM_MAX_SIZE); \
	echo "    WASM size: $$SIZE bytes (budget: $$MAX bytes)"; \
	if [ "$$SIZE" -gt "$$MAX" ]; then \
	  echo "    ERROR: WASM over budget by $$(( $$SIZE - $$MAX )) bytes."; \
	  echo "    Optimize the contract or explicitly review the WASM_MAX_SIZE budget."; \
	  exit 1; \
	fi; \
	echo "    OK: within budget."

preflight:
	@echo "==> [1/3] Running tests..."
	cargo test
	@echo "==> [2/3] Building optimized WASM..."
	stellar contract build --manifest-path $(WORKSPACE_DIR)/Cargo.toml --optimize
	$(MAKE) check-wasm-size
	@echo "==> [3/3] Checking no_std compatibility..."
	cargo build --release --target wasm32-unknown-unknown --no-default-features
	@echo "==> preflight passed."

.PHONY: default all test build fmt clean footprint check-wasm-size preflight
