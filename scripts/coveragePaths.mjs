/*
 * The coverage policy's arithmetic, kept pure so it can be tested without a suite run.
 *
 * `scripts/coverage.mjs` is the entry point; this module answers every question the entry point
 * asks, from data. The split mirrors `hoistPaths.mjs` / `hoist.mjs`: a spec should not have to run
 * a coverage suite to test how a summary is folded, and an entry point should not be a library.
 *
 * The floors live here rather than in the prose, because a number stated in a document and a number
 * enforced in code drift apart the moment either moves. `docs/agents/coverage.md` points at this
 * module instead of repeating it.
 */

/*
 * Floors, cut from the measured level rather than from a target.
 *
 * Each floor sits at the number `pnpm coverage` prints for its lane under the owned-only
 * attribution rule, computed by `percentOf` from the same counts — not at Istanbul's own `pct`,
 * which floors rather than rounds and can sit a hundredth below what the gate prints. The
 * destination is 90% (`#19`), but a floor is not a goal: it is a promise that the number will not go
 * down. Setting it at the measurement makes every regression a failure today, and the ratchet
 * rule — floors move up when the measurement does, never down — is what carries it to the
 * destination without a threshold that fails before the tests exist.
 *
 * A consequence worth stating, because it will be felt: adding an untested file lowers the
 * percentage and fails the floor. That is intended pressure rather than a workaround target, and the
 * answer is a test, not a widened ignore list.
 *
 * A lane now counts only its own `src` and the mounted `@lisachandra/<lane>` files for the six
 * lane-owned packages (`attributeLanes` below). Floors were re-cut to that owned-only measurement on
 * 2026-12-22. `demo` lowered under that attribution change: it has no package of its own, so its old
 * denominator included the mounted packages it imports, while its owned-only denominator is only
 * `test/demo/src`. The change corrects the denominator rather than recording a regression. The
 * other floors rose once each mounted package was counted only in its owning lane. Before
 * attribution, `platform` and `ui` carried `@lisachandra/matter` code in their denominators; the
 * `#75`–`#77` fixes had lowered those floors when `hooks/useDocument.ts` grew, and under attribution
 * that file belongs to `matter` and is only a dependency row in `platform` and `ui`.
 *
 * The floors were raised again on 2026-12-22 after the lane specs landed, to the measured owned-only
 * values. `repository` crossed the 90% destination (`4603/5097` lines); the matter item-pointer seam
 * then raised `matter` to `90.1%` (`2595/2880` lines) and `repository` to `90.4%` (`4643/5136`
 * lines). `demo` remains below 90% (`85.08%`), with the bootstrap entry scripts and r-engine parity
 * gaps as the remaining uncovered lines.
 *
 * `repository` folds every measured lane's owned counts, so it keeps holding as lanes come and go;
 * a lane floor disappears the day that lane stops reporting — as a failure, per `checkFloors`.
 *
 * On 2026-12-23, #120 raised `ui` from `99` to `99.02` (`203/205` lines) when its new
 * `useWorldToScreen` recompute lines were covered by regression specs.
 * On 2026-12-23, #123 raised `react-template` from `91.45` to `91.94` (`114/124` lines) when its
 * extracted default-refresh helper lines were covered by template specs.
 * On 2026-12-23, #125 raised `matter` from `90.1` to `90.88` (`2732/3006` lines) when its
 * required-field item delta fallback lines were covered by item serializer specs.
 * On 2026-12-23, #126–#128 raised `matter` from `90.88` to `90.97` (`2750/3023` lines) when codec
 * cleanup hooks, same-pass item packet commits, and partial-stack tool specs were covered.
 */
export const FLOORS = new Map([
	["core", 90.26],
	["demo", 85.08],
	["matter", 90.97],
	["platform", 94.04],
	["react-router", 100],
	["react-template", 91.94],
	["repository", 90.4],
	["ui", 99.02],
]);

/**
 * One lane's coverage summary, as `json-summary` writes it.
 *
 * `attributeLanes` reads the per-file rows to assign owned, dependency, and unowned counts;
 * `foldSummaries` and `checkFloors` then read the attributed lane's line counts.
 *
 * @typedef {object} CoverageSummary
 * @property {{ covered: number, total: number }} lines - Line counts across the lane.
 */

/**
 * Folds measured lanes into one repository-wide line count.
 *
 * Sums counts, never percentages: averaging lanes' percentages would weight a ten-line lane and a
 * ten-thousand-line lane equally, which is the one thing a repository-wide number must not do.
 *
 * @param measured - Lanes with a summary.
 * @returns The summed counts and the resulting percentage, or `undefined` when nothing was measured.
 */
export function foldSummaries(measured) {
	let covered = 0;
	let total = 0;

	for (const { summary } of measured) {
		const lines = summary.lines;
		if (lines === undefined) {
			continue;
		}

		covered += lines.covered;
		total += lines.total;
	}

	if (total === 0) {
		return undefined;
	}

	return { covered, lines: percentOf(covered, total), total };
}

/**
 * A percentage, rounded the way a report shows it.
 *
 * Two decimals, because the difference between 7.85% and 7.86% is the difference between a floor
 * that holds and a floor that fails for a rounding artefact.
 *
 * @param covered - Counted lines with a probe.
 * @param total - Counted lines.
 * @returns The percentage, or 0 when there is nothing to divide.
 */
export function percentOf(covered, total) {
	if (total <= 0) {
		return 0;
	}

	return Math.round((covered / total) * 10_000) / 100;
}

/** Floors in a stable order, so a report that reorders between runs is a diff nobody can read. */
function sortedFloors(floors) {
	return [...floors].sort(([left], [right]) => left.localeCompare(right));
}

/**
 * Every floor the measured lanes must clear, with the numbers beside each other.
 *
 * A floor below the measured level is a regression budget nobody asked for; a floor above it fails
 * immediately. Both are reported as one verdict per bound, so a failure says which lane, by how much,
 * and against which floor.
 *
 * @param measured - Lanes with a summary.
 * @param floors - Floor per lane name, plus the `repository` key for the repo-wide floor.
 * @returns One verdict per floor, in a stable order.
 */
export function checkFloors(measured, floors) {
	const byLane = new Map(measured.map((entry) => [entry.lane, entry]));
	const verdicts = [];

	for (const [lane, floor] of sortedFloors(floors)) {
		if (lane === "repository") {
			const folded = foldSummaries(measured);
			if (folded === undefined) {
				continue;
			}

			verdicts.push({ actual: folded.lines, floor, lane, passes: folded.lines >= floor });
			continue;
		}

		const entry = byLane.get(lane);
		if (entry === undefined) {
			/*
			 * A floor for a lane that did not report is a failure, not a skip: the floor was written
			 * against a measurement that existed, so its absence means the lane stopped measuring —
			 * exactly the regression the floor is there to catch.
			 */
			verdicts.push({ actual: undefined, floor, lane, passes: false });
			continue;
		}

		const lines = entry.summary.lines;
		const actual = lines === undefined ? 0 : percentOf(lines.covered, lines.total);
		verdicts.push({ actual, floor, lane, passes: actual >= floor });
	}

	return verdicts;
}

/**
 * Separates the lanes that reported from the lanes that could not.
 *
 * @param entries - Lane name and its summary, or `undefined` when no summary was read.
 * @returns The measured lanes and the unmeasured ones with their reasons, each in name order.
 */
export function partitionLanes(entries) {
	const measured = [];
	const unmeasured = [];

	for (const entry of entries) {
		if (entry.summary === undefined) {
			unmeasured.push({
				lane: entry.lane,
				reason: "no coverage summary was written",
			});
		} else {
			measured.push({ lane: entry.lane, summary: entry.summary });
		}
	}

	measured.sort((left, right) => left.lane.localeCompare(right.lane));
	unmeasured.sort((left, right) => left.lane.localeCompare(right.lane));

	return { measured, unmeasured };
}

const LANE_OWNED_PACKAGES = new Set([
	"core",
	"matter",
	"platform",
	"react-router",
	"react-template",
	"ui",
]);

/**
 * Attributes one raw coverage file path to a lane or a non-gating package row.
 *
 * @param lane - The lane whose summary contains the file.
 * @param filePath - The summary key, normalized for Windows separators.
 * @returns The attribution for the file.
 */
function classifyFile(lane, filePath) {
	const normalized = filePath.replaceAll("\\", "/");
	const ownLane = normalized.match(/(?:^|\/)test\/([^/]+)\/src\//u)?.[1];
	if (ownLane === lane) {
		return { kind: "owned" };
	}

	const packageName = normalized.match(/@lisachandra\/([^/]+)\//u)?.[1];
	if (packageName === undefined) {
		throw new Error(`coverage file has no attribution rule: ${filePath}`);
	}

	const packageLabel = `@lisachandra/${packageName}`;
	if (!LANE_OWNED_PACKAGES.has(packageName)) {
		return { kind: "unowned", package: packageLabel };
	}

	if (packageName === lane) {
		return { kind: "owned" };
	}

	return { kind: "dependency", package: packageLabel };
}

/**
 * Adds line counts into the map row for one package.
 *
 * @param rows - Package label to accumulated line counts.
 * @param packageLabel - The mounted package the files belong to.
 * @param lines - Line counts from one summary file row.
 */
function addPackageLines(rows, packageLabel, lines) {
	const current = rows.get(packageLabel) ?? { covered: 0, total: 0 };
	current.covered += lines.covered;
	current.total += lines.total;
	rows.set(packageLabel, current);
}

/**
 * Turns accumulated per-package counts into sorted report rows.
 *
 * @param lane - The lane those rows belong to.
 * @param rows - Package label to accumulated line counts.
 * @returns Non-gating rows in lane-then-package order.
 */
function packageRows(lane, rows) {
	return [...rows]
		.map(([packageLabel, lines]) => ({
			covered: lines.covered,
			lane,
			package: packageLabel,
			total: lines.total,
		}))
		.sort(
			(left, right) =>
				left.lane.localeCompare(right.lane) || left.package.localeCompare(right.package),
		);
}

/**
 * Attributes every measured lane's raw summary to the files its floor may count.
 *
 * A lane owns its own source and mounted packages that belong to a lane-owned package named for
 * that lane. Other lane-owned packages are non-gating dependency rows; packages with no owning lane
 * are non-gating unowned rows. The attributed measured entries are ready for `foldSummaries` and
 * `checkFloors`, which therefore count only owned files.
 *
 * @param measured - Lane entries with raw `coverage-summary.json` summaries.
 * @returns Attributed measured entries plus non-gating dependency and unowned rows.
 */
export function attributeLanes(measured) {
	const lanes = [];
	const dependencies = [];
	const unowned = [];

	for (const { lane, summary } of measured) {
		const owned = { covered: 0, total: 0 };
		const dependencyCounts = new Map();
		const unownedCounts = new Map();

		const files = Object.entries(summary).filter(
			([filePath, counts]) => filePath !== "total" && counts.lines !== undefined,
		);

		for (const [filePath, counts] of files) {
			const lines = counts.lines;
			const classification = classifyFile(lane, filePath);
			if (classification.kind === "owned") {
				owned.covered += lines.covered;
				owned.total += lines.total;
			} else if (classification.kind === "dependency") {
				addPackageLines(dependencyCounts, classification.package, lines);
			} else {
				addPackageLines(unownedCounts, classification.package, lines);
			}
		}

		lanes.push({ lane, summary: { lines: owned } });
		dependencies.push(...packageRows(lane, dependencyCounts));
		unowned.push(...packageRows(lane, unownedCounts));
	}

	lanes.sort((left, right) => left.lane.localeCompare(right.lane));
	dependencies.sort(
		(left, right) => left.lane.localeCompare(right.lane) || left.package.localeCompare(right.package),
	);
	unowned.sort(
		(left, right) => left.lane.localeCompare(right.lane) || left.package.localeCompare(right.package),
	);

	return { dependencies, measured: lanes, unowned };
}
