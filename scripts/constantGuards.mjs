/*
 * Fail-loud checks for the replication guards carried by the exact-version-pinned
 * @lisachandra/constant patch.
 *
 * A catalog bump stops matching the exact-version `patchedDependencies` key, and pnpm then silently
 * drops the patch. Nothing in an install fails in that case, so these checks inspect the installed
 * package output and the repository arrangement that is supposed to keep it in place. The entry
 * point is `scripts/constantGuards.test.mjs`; this module is pure data in, problems out so every
 * guard can be tested without touching the tree.
 */

const VALIDATION_FUNCTIONS = [
	"isBoundedSerializedConstant",
	"isBoundedConstantUpdate",
	"isBoundedRegistration",
];

const BOUNDED_HELPERS = ["hasOnlyKeys", "isBoundedText", "isDenseArray"];
const REQUEST_BUDGET_PER_SECOND = 30;

function matchesPattern(text, pattern) {
	const expression = new RegExp(pattern, "u");
	return expression.test(text);
}

function countOccurrences(text, pattern) {
	const matches = text.match(pattern);
	return matches === null ? 0 : matches.length;
}

function checkValidationModule(replicationValidation, problems) {
	if (replicationValidation === undefined) {
		problems.push(
			"@lisachandra/constant out/replicationValidation.luau is missing; reinstall the exact-version-pinned patch or verify equivalent upstream guards",
		);
		return;
	}

	for (const name of VALIDATION_FUNCTIONS) {
		if (!matchesPattern(replicationValidation, `function ${name}\\s*\\(`)) {
			problems.push(`out/replicationValidation.luau does not define ${name}`);
		}

		if (!matchesPattern(replicationValidation, `\\b${name}\\s*=\\s*${name}\\b`)) {
			problems.push(`out/replicationValidation.luau does not export ${name}`);
		}
	}

	for (const helper of BOUNDED_HELPERS) {
		if (!matchesPattern(replicationValidation, `function ${helper}\\s*\\(`)) {
			problems.push(`out/replicationValidation.luau is missing bounded helper ${helper}`);
		}
	}

	if (!/\bMAX_TEXT_LENGTH\s*=\s*512\b/u.test(replicationValidation)) {
		problems.push("out/replicationValidation.luau is missing MAX_TEXT_LENGTH = 512");
	}

	if (!/\bMAX_REGISTRATION_DEFINITIONS\s*=\s*128\b/u.test(replicationValidation)) {
		problems.push("out/replicationValidation.luau is missing MAX_REGISTRATION_DEFINITIONS = 128");
	}
}

function checkValidationTypes(replicationValidationTypes, problems) {
	if (replicationValidationTypes === undefined) {
		problems.push(
			"@lisachandra/constant out/replicationValidation.d.ts is missing; reinstall the exact-version-pinned patch or verify equivalent upstream guards",
		);
		return;
	}

	for (const name of VALIDATION_FUNCTIONS) {
		if (!matchesPattern(replicationValidationTypes, `export declare function ${name}\\s*\\(`)) {
			problems.push(`out/replicationValidation.d.ts does not declare ${name}`);
		}
	}

	if (
		!/export declare const MAX_REGISTRATION_DEFINITIONS\s*=\s*128\b/u.test(
			replicationValidationTypes,
		)
	) {
		problems.push(
			"out/replicationValidation.d.ts is missing MAX_REGISTRATION_DEFINITIONS = 128",
		);
	}
}

function checkReplicationSinks(replication, problems) {
	if (countOccurrences(replication, /isBoundedConstantUpdate\(/gu) < 2) {
		problems.push(
			"out/replication.luau does not wire isBoundedConstantUpdate into both automatic and explicit replication sinks",
		);
	}

	if (countOccurrences(replication, /isBoundedRegistration\(/gu) < 1) {
		problems.push(
			"out/replication.luau does not wire isBoundedRegistration into registration handling",
		);
	}

	if (!/function admitRequest\s*\(\s*player,\s*budgets\s*\)/u.test(replication)) {
		problems.push("out/replication.luau is missing the per-player admitRequest budget");
	}

	if (!matchesPattern(replication, `budget\\.count\\s*<=\\s*${REQUEST_BUDGET_PER_SECOND}\\b`)) {
		problems.push(
			"out/replication.luau is missing the 30-request per-player budget cap (budget.count <= 30)",
		);
	}

	if (!/now\s*-\s*budget\.start\s*>=\s*1\b/u.test(replication)) {
		problems.push("out/replication.luau is missing the per-second admitRequest budget window");
	}

	if (countOccurrences(replication, /not admitRequest\(player\b/gu) < 2) {
		problems.push(
			"out/replication.luau does not enforce admitRequest on both automatic and explicit update listeners",
		);
	}
}

function checkStudioGates(replication, problems) {
	if (countOccurrences(replication, /not RunService:IsStudio\(\)/gu) < 3) {
		problems.push(
			"out/replication.luau is missing a Studio-only replication gate (expected automatic relay and both explicit builders)",
		);
	}
}

function checkClientStoreOwnership(replication, problems) {
	if (!replication.includes("automaticClientStores")) {
		problems.push(
			"out/replication.luau is missing the automaticClientStores map for client store ownership",
		);
	}

	if (!replication.includes("automaticClientOwners")) {
		problems.push(
			"out/replication.luau is missing the automaticClientOwners map for client store ownership",
		);
	}

	if (!/automaticClientOwners\[key\]\s*~=\s*nil/u.test(replication)) {
		problems.push(
			"out/replication.luau does not check client store ownership (automaticClientOwners[key] ~= nil)",
		);
	}

	if (!/automaticClientOwners\[key\]\s*=\s*_player/u.test(replication)) {
		problems.push(
			"out/replication.luau does not claim client store ownership (automaticClientOwners[key] = _player)",
		);
	}

	if (!/automaticClientOwners\[key\]\s*=\s*nil/u.test(replication)) {
		problems.push(
			"out/replication.luau does not clear client store ownership on player removal (automaticClientOwners[key] = nil)",
		);
	}

	if (!/>=\s*32\b/u.test(replication)) {
		problems.push("out/replication.luau is missing the per-player client store limit (>= 32)");
	}
}

/**
 * Reports missing replication validation, sink wiring, budget, Studio-only, and ownership guards.
 *
 * @param input - Installed @lisachandra/constant output.
 * @param input.replicationValidation - Contents of out/replicationValidation.luau.
 * @param input.replicationValidationTypes - Contents of out/replicationValidation.d.ts.
 * @param input.replication - Contents of out/replication.luau.
 * @returns Human-readable problems; empty when every guard is present.
 */
export function findConstantGuardProblems({
	replication,
	replicationValidation,
	replicationValidationTypes,
}) {
	const problems = [];

	checkValidationModule(replicationValidation, problems);
	checkValidationTypes(replicationValidationTypes, problems);

	if (replication === undefined) {
		problems.push(
			"@lisachandra/constant out/replication.luau is missing; reinstall the exact-version-pinned patch or verify equivalent upstream guards",
		);
	} else {
		checkReplicationSinks(replication, problems);
		checkStudioGates(replication, problems);
		checkClientStoreOwnership(replication, problems);
	}

	return problems;
}

function readIndentedSection(text, heading) {
	const lines = text.split(/\r?\n/u);
	const headingIndex = lines.findIndex((line) => line.trim() === `${heading}:`);
	if (headingIndex === -1) {
		return [];
	}

	const section = [];
	for (let index = headingIndex + 1; index < lines.length; index += 1) {
		const line = lines[index];
		if (line.trim().length === 0) {
			if (section.length > 0) {
				break;
			}

			continue;
		}

		if (!/^\s/u.test(line)) {
			break;
		}

		section.push(line);
	}

	return section;
}

/**
 * Reports disagreement between the constant catalog pin, exact-version patch key, patch file,
 * and installed package version.
 *
 * @param input - Repository manifest state.
 * @param input.workspaceYaml - Contents of pnpm-workspace.yaml.
 * @param input.installedVersion - Version from installed @lisachandra/constant package.json.
 * @param input.patchFiles - Filenames present in the patches directory.
 * @returns Human-readable problems; empty when the pin arrangement agrees.
 */
export function findConstantPinProblems({ installedVersion, patchFiles = [], workspaceYaml }) {
	const problems = [];
	const catalogPins = readIndentedSection(workspaceYaml, "catalog")
		.map((line) => line.match(/^\s+"?@lisachandra\/constant"?:\s*(\S+)\s*$/u))
		.filter((match) => match !== null)
		.map((match) => match[1]);

	if (catalogPins.length !== 1) {
		problems.push("pnpm-workspace.yaml catalog must contain exactly one @lisachandra/constant pin");
	}

	const patchEntries = readIndentedSection(workspaceYaml, "patchedDependencies")
		.map((line) =>
			line.match(/^\s+"?@lisachandra\/constant(?:@([^"\s]+))?"?:\s*patches\/(\S+)\s*$/u),
		)
		.filter((match) => match !== null);

	const pin = catalogPins[0];
	if (patchEntries.length !== 1) {
		problems.push(
			"pnpm-workspace.yaml patchedDependencies must contain exactly one @lisachandra/constant entry",
		);
	} else {
		const [, keyVersion, patchFile] = patchEntries[0];
		if (keyVersion === undefined) {
			problems.push(
				"pnpm-workspace.yaml patchedDependencies must pin @lisachandra/constant to an exact-version key so a bump cannot silently drop the patch",
			);
		} else if (pin !== undefined && keyVersion !== pin) {
			problems.push(
				`pnpm-workspace.yaml patchedDependencies key @lisachandra/constant@${keyVersion} disagrees with catalog pin ${pin}; update both together per patches/README.md`,
			);
		}

		if (!patchFiles.includes(patchFile)) {
			problems.push(
				`pnpm-workspace.yaml patchedDependencies points at patches/${patchFile}, which is not present`,
			);
		}
	}

	if (pin !== undefined && installedVersion !== pin) {
		problems.push(
			`installed @lisachandra/constant version ${installedVersion} disagrees with pnpm-workspace.yaml catalog pin ${pin}; reinstall the exact-version-pinned patch`,
		);
	}

	return problems;
}
