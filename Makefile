-include .env

# Output folder for packaged artifacts. Override with an environment variable or .env, ex:
#   TARGET_DIR=my_custom_directory make package
TARGET_DIR ?= deploy/

MVN ?= mvn
MVN_TEST_FLAGS = -B -Dxmage.dataCollectors.printGameLogs=false

# The bridge keeps its card database (db/), image cache (images/) and decks (decks/) in its working directory.
BRIDGE_DATA ?= bridge-data

.PHONY: help
help:
	@echo "build              compile and install every Maven module (no tests)"
	@echo "test               run every Maven test"
	@echo "test-engine        run the engine suite (core, common, server, tests)"
	@echo "test-verify-cards  check card data against mtgjson (downloads data)"
	@echo "ui                 install UI dependencies and build ui/dist"
	@echo "ui-dev             start the UI dev server (needs a running bridge)"
	@echo "ui-types           regenerate ui/src/bridge/generated.ts from engine sources"
	@echo "lint               UI lint and format checks"
	@echo "bridge             build the runnable bridge jar (bundles ui/dist when present)"
	@echo "run                run the bridge with $(BRIDGE_DATA)/ as its working directory"
	@echo "package            server zip + bridge jar into $(TARGET_DIR)"
	@echo "release            double-click bundle for this OS (Java runtime included) into $(TARGET_DIR)"
	@echo "                   (RELEASE_VERSION=1.2.3 RELEASE_LABEL=v1.2.3 RELEASE_FLAGS=--smoke to test it)"

.PHONY: clean
clean:
	$(MVN) clean

.PHONY: build
build:
	$(MVN) -B install -DskipTests

.PHONY: test
test:
	$(MVN) $(MVN_TEST_FLAGS) test

.PHONY: test-engine
test-engine:
	$(MVN) $(MVN_TEST_FLAGS) test -pl engine/core,engine/common,engine/server,engine/tests

.PHONY: test-verify-cards
test-verify-cards:
	# Optional vars:
	# VERIFY_CHECK_SET_CODES=MSH or VERIFY_CHECK_SET_CODES='MSH;MSC' to limit sets
	$(MVN) -B -pl engine/verify \
		-Dxmage.dataCollectors.printGameLogs=false \
		-Dtest=VerifyCardDataTest \
		-Dxmage.tests.verifyCheckSetCodes="$(VERIFY_CHECK_SET_CODES)" \
		test

.PHONY: test-with-game-logs
test-with-game-logs:
	$(MVN) -B -pl engine/tests -am \
		-Dxmage.dataCollectors.printGameLogs=true \
		-Dxmage.build.tests.treeViewRunnerShowAllLogs=true \
		test 2>&1 | tee tests_results.log

MAX_GAMES_AMOUNT ?= 1
.PHONY: test-ai-games-build
test-ai-games-build:
	$(MVN) -q -pl engine/tests -am \
	compile test-compile dependency:build-classpath \
	-Dmdep.outputFile=/tmp/mage-cp.txt

.PHONY: test-ai-games-run
test-ai-games-run: test-ai-games-build
	java -cp "engine/tests/target/classes:engine/tests/target/test-classes:$$(cat /tmp/mage-cp.txt)" \
		--add-opens=java.base/java.io=ALL-UNNAMED \
		-Dxmage.dataCollectors.printGameLogs=true \
		-Dxmage.loadTests.maxGamesAmount=$(MAX_GAMES_AMOUNT) \
		org.junit.runner.JUnitCore org.mage.test.load.LoadTest \
		2>&1 | tee tests_results.log

.PHONY: ui
ui:
	cd ui && npm ci && npm run build

.PHONY: ui-dev
ui-dev:
	cd ui && npm run dev

.PHONY: ui-types
ui-types:
	python3 tools/gen-ui-types.py

.PHONY: lint
lint:
	cd ui && npm run lint && npm run format:check

.PHONY: bridge
bridge:
	$(MVN) -B -pl bridge -am package -DskipTests

.PHONY: run
run:
	mkdir -p $(BRIDGE_DATA)
	cd $(BRIDGE_DATA) && java -jar ../bridge/target/archmage-bridge.jar

# the bridge jar (with the UI inside) and the XMage server distribution: what package and release ship
.PHONY: dist-inputs
dist-inputs: ui
	$(MVN) -B install -DskipTests
	cd engine/server && $(MVN) -B package assembly:single -DskipTests

.PHONY: package
package: dist-inputs
	mkdir -p $(TARGET_DIR)
	cp engine/server/target/mage-server.zip $(TARGET_DIR)
	cp bridge/target/archmage-bridge.jar $(TARGET_DIR)

# The download for this OS, as the Release workflow builds it per OS (.github/workflows/release.yml):
# a jlinked Java runtime, the native launcher, the bridge and the server. See release/package.sh.
RELEASE_VERSION ?= 1.0.0
RELEASE_LABEL ?= local
RELEASE_FLAGS ?=
.PHONY: release
release: dist-inputs
	release/package.sh --jar bridge/target/archmage-bridge.jar --server-zip engine/server/target/mage-server.zip \
		--version $(RELEASE_VERSION) --label $(RELEASE_LABEL) --out $(TARGET_DIR) $(RELEASE_FLAGS)
