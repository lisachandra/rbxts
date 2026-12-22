/*
 * Specs for the @lisachandra/constant patch guard checks.
 *
 * The patch carries the replication validation and budget guards, and its exact-version
 * `patchedDependencies` key is silently dropped by pnpm when the catalog moves. These specs
 * mutate the installed output in memory to prove every guard check can fail, while asserting the
 * checked-in tree passes them.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { findConstantGuardProblems, findConstantPinProblems } from "./constantGuards.mjs";

const rootDirectory = path.resolve(import.meta.dirname, "..");
const constantDirectory = path.join(rootDirectory, "node_modules", "@lisachandra", "constant");

function readOptional(filePath) {
	return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : undefined;
}

function loadInstalledConstant() {
	const packageJson = JSON.parse(fs.readFileSync(path.join(constantDirectory, "package.json"), "utf8"));

	return {
		installedVersion: packageJson.version,
		replication: readOptional(path.join(constantDirectory, "out", "replication.luau")),
		replicationValidation: readOptional(
			path.join(constantDirectory, "out", "replicationValidation.luau"),
		),
		replicationValidationTypes: readOptional(
			path.join(constantDirectory, "out", "replicationValidation.d.ts"),
		),
	};
}

function markerExists(text, marker) {
	assert.equal(typeof text, "string", `expected installed output to contain ${marker}`);
	const index = text.indexOf(marker);
	assert.notEqual(index, -1, `expected installed output to contain ${marker}`);
	return index;
}

function removeMarker(text, marker) {
	const index = markerExists(text, marker);
	return `${text.slice(0, index)}${text.slice(index + marker.length)}`;
}

function replaceMarker(text, marker, replacement) {
	const index = markerExists(text, marker);
	return `${text.slice(0, index)}${replacement}${text.slice(index + marker.length)}`;
}

const installed = loadInstalledConstant();

describe("the @lisachandra/constant patch guards", () => {
	test("installed constant keeps bounded replication validation exports", () => {
		assert.deepEqual(findConstantGuardProblems(installed), []);

		assert.ok(
			findConstantGuardProblems({ ...installed, replicationValidation: undefined }).some((problem) =>
				problem.includes("replicationValidation.luau"),
			),
			"a missing validation module must fail the check",
		);

		const missingRegistration = removeMarker(
			installed.replicationValidation,
			"isBoundedRegistration = isBoundedRegistration,",
		);
		const missingExportProblems = findConstantGuardProblems({
			...installed,
			replicationValidation: missingRegistration,
		});
		assert.ok(
			missingExportProblems.some((problem) => problem.includes("isBoundedRegistration")),
			"a dropped validator export must fail the check",
		);

		const wrongBound = replaceMarker(
			installed.replicationValidation,
			"MAX_TEXT_LENGTH = 512",
			"MAX_TEXT_LENGTH = 1024",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replicationValidation: wrongBound }).some((problem) =>
				problem.includes("MAX_TEXT_LENGTH"),
			),
			"a changed text bound must fail the check",
		);
	});

	test("replication sinks keep bounded checks and the 30-request budget", () => {
		assert.deepEqual(findConstantGuardProblems(installed), []);

		const missingAutomaticCheck = replaceMarker(
			installed.replication,
			"if not isReplicationPayload(payload) or not isBoundedConstantUpdate(payload) then",
			"if not isReplicationPayload(payload) then",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingAutomaticCheck }).some((problem) =>
				problem.includes("isBoundedConstantUpdate"),
			),
			"a replication sink without bounded update validation must fail the check",
		);

		const missingRegistrationCheck = replaceMarker(
			installed.replication,
			"return isBoundedRegistration(value)",
			"return true",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingRegistrationCheck }).some(
				(problem) => problem.includes("isBoundedRegistration"),
			),
			"dropping registration validation must fail the check",
		);

		const raisedBudget = replaceMarker(
			installed.replication,
			"budget.count <= 30",
			"budget.count <= 300",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: raisedBudget }).some((problem) =>
				problem.includes("30-request"),
			),
			"changing the request budget must fail the check",
		);

		const missingListenerBudget = replaceMarker(
			installed.replication,
			"if not admitRequest(player, budgets) or not isReplicationPayload(payload) or not isBoundedConstantUpdate(payload) then",
			"if not isReplicationPayload(payload) or not isBoundedConstantUpdate(payload) then",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingListenerBudget }).some((problem) =>
				problem.includes("admitRequest"),
			),
			"an update listener without the request budget must fail the check",
		);

		const widenedWindow = replaceMarker(
			installed.replication,
			"now - budget.start >= 1",
			"now - budget.start >= 60",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: widenedWindow }).some((problem) =>
				problem.includes("per-second"),
			),
			"a budget window longer than a second must fail the check",
		);
	});

	test("replication stays Studio-only", () => {
		assert.deepEqual(findConstantGuardProblems(installed), []);

		const missingGate = replaceMarker(
			installed.replication,
			"if not RunService:IsStudio() then",
			"if false then",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingGate }).some((problem) =>
				problem.includes("Studio-only"),
			),
			"dropping a Studio-only replication gate must fail the check",
		);
	});

	test("client store ownership and per-player store limits stay enforced", () => {
		assert.deepEqual(findConstantGuardProblems(installed), []);

		const missingStoresMap = installed.replication.replaceAll("automaticClientStores", "clientStores");
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingStoresMap }).some((problem) =>
				problem.includes("automaticClientStores"),
			),
			"dropping the per-player store map must fail the check",
		);

		const missingOwnersMap = installed.replication.replaceAll("automaticClientOwners", "clientOwners");
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingOwnersMap }).some((problem) =>
				problem.includes("automaticClientOwners"),
			),
			"dropping the ownership map must fail the check",
		);

		const missingOwnershipCheck = replaceMarker(
			installed.replication,
			"automaticClientOwners[key] ~= nil",
			"false",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingOwnershipCheck }).some((problem) =>
				problem.includes("client store ownership"),
			),
			"dropping the ownership conflict check must fail the check",
		);

		const missingOwnershipClaim = replaceMarker(
			installed.replication,
			"automaticClientOwners[key] = _player_2",
			"automaticClientOwners[key] = nil",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingOwnershipClaim }).some((problem) =>
				problem.includes("client store ownership"),
			),
			"dropping the ownership claim must fail the check",
		);

		const raisedStoreLimit = replaceMarker(
			installed.replication,
			"_size >= 32",
			"_size >= 320",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: raisedStoreLimit }).some((problem) =>
				problem.includes("client store limit"),
			),
			"raising the per-player store limit must fail the check",
		);

		const missingOwnershipCleanup = replaceMarker(
			installed.replication,
			"automaticClientOwners[key] = nil",
			"automaticClientOwners[key] = false",
		);
		assert.ok(
			findConstantGuardProblems({ ...installed, replication: missingOwnershipCleanup }).some((problem) =>
				problem.includes("player removal"),
			),
			"dropping ownership cleanup must fail the check",
		);
	});

	test("constant catalog pin, patch key, and installed package agree", () => {
		const workspaceYaml = fs.readFileSync(path.join(rootDirectory, "pnpm-workspace.yaml"), "utf8");
		const patchFiles = fs
			.readdirSync(path.join(rootDirectory, "patches"))
			.filter((name) => name.endsWith(".patch"));
		const input = {
			installedVersion: installed.installedVersion,
			patchFiles,
			workspaceYaml,
		};

		assert.deepEqual(findConstantPinProblems(input), []);

		const bumpedCatalog = replaceMarker(
			workspaceYaml,
			`"@lisachandra/constant": ${installed.installedVersion}`,
			'"@lisachandra/constant": 9.9.9',
		);
		assert.ok(
			findConstantPinProblems({ ...input, workspaceYaml: bumpedCatalog }).some((problem) =>
				problem.includes("patchedDependencies"),
			),
			"a catalog bump without the matching patch key must fail the check",
		);

		const unpinnedPatch = replaceMarker(
			workspaceYaml,
			`"@lisachandra/constant@${installed.installedVersion}":`,
			'"@lisachandra/constant":',
		);
		assert.ok(
			findConstantPinProblems({ ...input, workspaceYaml: unpinnedPatch }).some((problem) =>
				problem.includes("exact-version"),
			),
			"an unpinned constant patch key must fail the check",
		);

		assert.ok(
			findConstantPinProblems({ ...input, patchFiles: [] }).some((problem) =>
				problem.includes("not present"),
			),
			"a missing constant patch file must fail the check",
		);

		assert.ok(
			findConstantPinProblems({ ...input, installedVersion: "9.9.9" }).some((problem) =>
				problem.includes("installed @lisachandra/constant"),
			),
			"an installed version behind the catalog pin must fail the check",
		);
	});

	test("patches README records the durable home and bump procedure", () => {
		const readme = fs.readFileSync(path.join(rootDirectory, "patches", "README.md"), "utf8");
		const anchor = "Upstream: `@lisachandra/constant`";
		const anchorIndex = readme.indexOf(anchor);
		assert.notEqual(anchorIndex, -1, "patches/README.md must contain the constant entry");

		const headingIndex = readme.lastIndexOf("\n## ", anchorIndex);
		const nextHeadingIndex = readme.indexOf("\n## ", anchorIndex);
		const section = readme.slice(
			headingIndex === -1 ? 0 : headingIndex + 1,
			nextHeadingIndex === -1 ? readme.length : nextHeadingIndex,
		);

		for (const marker of [
			"**Durable home:**",
			"**Bump procedure:**",
			"scripts/constantGuards.test.mjs",
			"pnpm test:scripts",
			"pnpm install",
			`\`${installed.installedVersion}\``,
		]) {
			assert.ok(
				section.split(marker).length > 1,
				`the constant README entry must contain ${marker}`,
			);
		}
	});
});
