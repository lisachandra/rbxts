import { catcher } from "@lisachandra/core/utils/main";
import { iterate } from "@lisachandra/core/utils/type";
import { Boba } from "@rbxts/boba";
import Log from "@rbxts/log";
import HashLib from "@rbxts/rbxts-hashlib";
import { TeleportService } from "@rbxts/services";

// ─── Runtime Configuration ──────────────────────────────────────────────────

/** Configuration for teleport behavior including expiration, retry attempts, and flood delay. */
export interface TeleportConfig {
	/** Max teleport retry attempts (default: 3). */
	attempts?: number;
	/** Teleport data expiration in seconds (default: 300). */
	expiration?: number;
	/** Delay when teleport is flooded in seconds (default: 5). */
	flood_delay?: number;
	/** Delay between retries in seconds (default: 1). */
	retry_delay?: number;
}

const defaultConfig: Required<TeleportConfig> = {
	attempts: 3,
	expiration: 300,
	flood_delay: 5,
	retry_delay: 1,
};

let teleportConfig = { ...defaultConfig };
let teleportSecret = "";

/**
 * How far a token's `stamp` may lead the verifier's clock, in seconds.
 *
 * @remarks
 *   Exists because the expiry check below is one-sided without it: `now < stamp + expiration` is
 *   satisfied by `stamp = now + 10^9` for about 31 years. Real skew between servers is seconds, so
 *   60 is generous while still bounding a forged far-future token to the same window as a fresh
 *   one.
 */
const maximumClockSkew = 60;

/** The secret currently in use, halting when none has been configured. */
function requireTeleportSecret(): string {
	if (teleportSecret === "") {
		Log.Fatal(
			"No teleport secret configured; call configureTeleportSecret before minting or validating a teleport.",
		);
	}

	return teleportSecret;
}

/** Configures teleport behavior (expiration, retry, flood delay). */
export function configureTeleport(config: TeleportConfig): void {
	teleportConfig = { ...defaultConfig, ...config };
}

/**
 * Configures the secret used for teleport hash verification.
 *
 * @remarks
 *   Refuses a blank or whitespace-only secret here rather than deferring to the first mint or
 *   validation: an empty secret makes the MAC computable by anyone, so the failure belongs at the
 *   call site where it can be read against the configuration code. This replaced the old behaviour
 *   of hashing the payload alone, which admitted a forged `{hash = sha256(stamp), stamp = t}`.
 * @param secret - A non-blank string shared by every participating place.
 */
export function configureTeleportSecret(secret: string): void {
	if (string.match(secret, "^%s*$")[0] !== undefined) {
		Log.Fatal(
			"configureTeleportSecret was called with a blank secret; the secret must be a non-empty string shared by every participating place.",
		);
	}

	teleportSecret = secret;
}

const checkTeleportData = Boba.Struct({
	hash: Boba.String,
	stamp: Boba.Number,
}) satisfies Boba<PossibleTeleportData>;

const teleportAsync = Promise.promisify(
	(placeId: number, players: Array<Player>, options?: TeleportOptions) => {
		return TeleportService.TeleportAsync(placeId, players, options);
	},
);

/**
 * Reasons why a teleport may be considered invalid.
 *
 * @remarks
 *   Vestigial: nothing constructs or returns one. {@link verifyTeleportData} answers with a
 *   {@link TeleportVerification} object because a caller needs several booleans at once, not a
 *   single reason. Kept because it is a published export, but do not add members here — a new
 *   reason belongs on the verification result, where it can actually be observed.
 */
export enum TeleportReason {
	TeleportInvalidData,
	TeleportInvalidHash,
	TeleportOldHash,
}

/** The caller's own fields, which ride along with the attached `hash` and `stamp`. */
export type TeleportPayload = Record<string, defined>;

/** Defines the structure for teleport data that can be serialized and sent with a teleport. */
export type PossibleTeleportData = TeleportPayload & {
	/** A hash value used to verify the integrity of the teleport data. */
	hash: string;
	/** A timestamp indicating when the teleport data was generated. */
	stamp: number;
};

/**
 * Renders a value as a string that depends on every key and value inside it, in a fixed order.
 *
 * @remarks
 *   Sorting matters as much as the content: the same table iterated in a different order must
 *   produce the same string, or a legitimate token fails verification. Strings are quoted so that
 *   `a: "1,2"` cannot be confused with `a: "1"`, `b: "2"`.
 * @param value - Any value that may appear in teleport data.
 * @returns A canonical string.
 */
function canonicalize(value: unknown): string {
	if (typeIs(value, "table")) {
		const entries = new Array<[string, unknown]>();
		for (const [key, child] of iterate(value)) {
			entries.push([tostring(key), child]);
		}

		entries.sort(([left], [right]) => left < right);

		const parts = new Array<string>();
		for (const [key, child] of entries) {
			parts.push(`${key}:${canonicalize(child)}`);
		}

		return `{${parts.join(",")}}`;
	}

	if (typeIs(value, "string")) {
		return string.format("%q", value);
	}

	return tostring(value);
}

/**
 * Computes the MAC over a whole payload, not just its timestamp.
 *
 * @remarks
 *   The secret follows a NUL so no payload value can move text across the boundary.
 * @param payload - Every field being authenticated, including `stamp`.
 * @param secret - The shared secret.
 * @returns The hex digest carried as `hash`.
 */
export function generateTeleportHash(payload: TeleportPayload, secret: string): string {
	return HashLib.sha256(`${canonicalize(payload)}\0${secret}`);
}

/**
 * Attaches a `hash` and `stamp` to a payload.
 *
 * @remarks
 *   Pure and separate from {@link serializeTeleportData} so a token can be minted and checked
 *   without owning a `TeleportOptions` instance.
 * @param payload - The caller's fields.
 * @param stamp - The timestamp to sign, in seconds since the epoch.
 * @returns The payload with its MAC and timestamp, ready to send.
 */
export function signTeleportData(payload: TeleportPayload, stamp: number): PossibleTeleportData {
	const secret = requireTeleportSecret();

	return { ...payload, hash: generateTeleportHash({ ...payload, stamp }, secret), stamp };
}

/** The outcome of checking a token, field by field. */
export interface TeleportVerification {
	/** Boba's explanation of a malformed token. */
	format?: string;
	/** True only when the MAC matches and the stamp is inside the window. */
	success: boolean;
	/**
	 * Whether the stamp is inside the accepted window. False covers both directions: older than
	 * `expiration`, or further ahead than {@link maximumClockSkew}.
	 */
	unexpired?: boolean;
	/** Whether every field the verifier needs is present and correctly typed. */
	validData?: boolean;
	/** Whether the MAC matches the payload. */
	validHash?: boolean;
}

/**
 * Checks a token's MAC and timestamp.
 *
 * @remarks
 *   Exists as a pure function because the emulator backend cannot round-trip `TeleportOptions` —
 *   its `GetTeleportData` returns `nil` — so anything reachable only through {@link isValidTeleport}
 *   is unreachable in the test lane. This takes the data directly, which is also the shape a server
 *   receives it in.
 * @param data - The teleport data as received, before any checking.
 * @param now - The verifier's clock, in seconds since the epoch.
 * @returns The verification result.
 */
export function verifyTeleportData(data: unknown, now: number): TeleportVerification {
	const secret = requireTeleportSecret();
	const validData = checkTeleportData.match(data);
	if (!validData.ok) {
		return { format: validData.format(), success: false, validData: false };
	}

	const { hash, stamp, ...payload } = data as PossibleTeleportData;
	/*
	 * A plain `===` on the digest, deliberately. A constant-time comparison defends a secret compared
	 * byte by byte; here the compared value is the MAC, which travels in the token and is already
	 * known to whoever sent it, and the secret itself is never an operand. Luau also gives an attacker
	 * no per-byte timer worth modelling over a 64-character string a network round trip dominates. If
	 * this ever compares a secret-derived value not present in the input, that is when the timing
	 * argument becomes real.
	 */
	const validHash = hash === generateTeleportHash({ ...payload, stamp }, secret);
	const withinAge = now < stamp + teleportConfig.expiration;
	const withinSkew = stamp - now <= maximumClockSkew;
	const unexpired = withinAge && withinSkew;

	return { success: validHash && unexpired, unexpired, validData: true, validHash };
}

/**
 * Serializes teleport data into a TeleportOptions object, adding a hash and timestamp for security.
 *
 * @param data - The teleport data to serialize. It should not include `hash` or `stamp`.
 * @returns A TeleportOptions object with serialized data, hash, and timestamp.
 */
export function serializeTeleportData(data: TeleportPayload): TeleportOptions {
	const options = new Instance("TeleportOptions");
	options.SetTeleportData(signTeleportData(data, os.time(os.date("!*t"))));

	return options;
}

/**
 * Logs a failed teleport verification with its field-level checks.
 *
 * @remarks
 *   Skips only when the overall verification succeeded. A passed sub-check does not make a failed
 *   token valid: tampered tokens have `unexpired = true`, while expired or future-skewed tokens
 *   have `validHash = true`, and either failure must stay visible to operators.
 */
function logInvalidTeleport(
	{ format, success, unexpired, validData, validHash }: TeleportVerification,
	userId: number,
): void {
	if (success) {
		return;
	}

	Log.Warn(
		"Invalid teleport detected for user {UserId}: validData={ValidData}, validHash={ValidHash}, unexpired={Unexpired} {Format}",
		userId,
		validData,
		validHash,
		unexpired,
		format,
	);
}

/**
 * Validates the teleport data received by a player upon joining a game instance.
 *
 * @remarks
 *   Halts if no secret has been configured: without one the MAC is computable by anyone, so there
 *   is no safe answer to return. The work itself is {@link verifyTeleportData}, so the checks are
 *   reachable without a `Player` — this lane's emulator does not round-trip `TeleportOptions`.
 * @param player - The player whose teleport data needs to be validated.
 * @param logInvalid - Whether it should log invalid teleports.
 * @returns The verification result, including which check failed.
 */
export function isValidTeleport(player: Player, logInvalid = true): TeleportVerification {
	const teleportData = player.GetJoinData().TeleportData as unknown;
	const returned = verifyTeleportData(teleportData, os.time(os.date("!*t")));
	if (!returned.success && logInvalid) {
		logInvalidTeleport(returned, player.UserId);
	}

	return returned;
}

/** How a `TeleportInitFailed` result should be handled by the teleport failure policy. */
export interface TeleportInitClassification {
	/** Which configured delay applies before retrying; present only for retryable results. */
	delay?: "flood_delay" | "retry_delay";
	/** Outcome family: retryable, terminal expected, or unexpected. */
	kind: "terminal" | "retryable" | "unexpected";
}

/**
 * Classifies a `TeleportInitFailed` result without retrying or halting.
 *
 * @remarks
 *   Pure so the classification matrix can be checked without a live `TeleportService`, whose
 *   failure signal the emulator cannot fire. `Flooded` and `Failure` are retryable with their
 *   configured delay keys; `GameFull`, `GameNotFound`, `GameEnded`, `Unauthorized`, and
 *   `IsTeleporting` are terminal expected failures to warn and stop on; `Success` and unknown
 *   values are unexpected and also stop.
 * @param result - The result reported by `TeleportService.TeleportInitFailed`.
 * @returns The classification for the result.
 */
export function classifyTeleportInitResult(
	result: Enum.TeleportResult,
): TeleportInitClassification {
	if (result === Enum.TeleportResult.Flooded) {
		return { delay: "flood_delay", kind: "retryable" };
	}

	if (result === Enum.TeleportResult.Failure) {
		return { delay: "retry_delay", kind: "retryable" };
	}

	if (
		result === Enum.TeleportResult.GameFull ||
		result === Enum.TeleportResult.GameNotFound ||
		result === Enum.TeleportResult.GameEnded ||
		result === Enum.TeleportResult.Unauthorized ||
		result === Enum.TeleportResult.IsTeleporting
	) {
		return { kind: "terminal" };
	}

	return { kind: "unexpected" };
}

/** Why the failure policy stopped retrying a teleport init failure. */
export type TeleportInitStopReason =
	| "terminal"
	| "unexpected"
	| "player-absent"
	| "already-retrying"
	| "attempts-exhausted";

/** What the failure policy decided for one `TeleportInitFailed` result. */
export type TeleportInitRetryDecision =
	| { action: "retry"; delay: number }
	| { action: "stop"; reason: TeleportInitStopReason };

/** Retry state for one player and target place. */
export interface TeleportInitRetryState {
	/** True while a retry timer for this player and place is waiting to fire. */
	pending: boolean;
	/** True while the failed player is still in the current server. */
	playerPresent: boolean;
	/** Retries already scheduled from the init-failure path for this player and place. */
	retries: number;
}

/** Retry limits and delays from {@link TeleportConfig}. */
export interface TeleportInitRetryPolicy {
	/** Max init-failure retries allowed for one player/place chain. */
	attempts: number;
	/** Delay before retrying a Flooded result, in seconds. */
	flood_delay: number;
	/** Delay before retrying a Failure result, in seconds. */
	retry_delay: number;
}

/**
 * Decides whether a `TeleportInitFailed` outcome should be retried and how long to wait.
 *
 * @remarks
 *   Pure so the retry policy can be checked without a live `TeleportService` or scheduler. Checks
 *   run in order: classification (terminal and unexpected stop without retrying), player presence
 *   (a departed player stops), pending gate (a pending retry stops so events cannot stack), and the
 *   configured `attempts` bound. Retryable results use `flood_delay` or `retry_delay`.
 * @param result - The result reported by `TeleportService.TeleportInitFailed`.
 * @param state - Retry state for the same player and target place.
 * @param policy - Configured retry limits and delays.
 * @returns A retry decision carrying the delay in seconds, or a stop reason.
 */
export function decideTeleportInitRetry(
	result: Enum.TeleportResult,
	state: TeleportInitRetryState,
	policy: TeleportInitRetryPolicy,
): TeleportInitRetryDecision {
	const classification = classifyTeleportInitResult(result);
	if (classification.kind !== "retryable") {
		return { action: "stop", reason: classification.kind };
	}

	if (!state.playerPresent) {
		return { action: "stop", reason: "player-absent" };
	}

	if (state.pending) {
		return { action: "stop", reason: "already-retrying" };
	}

	if (state.retries >= policy.attempts) {
		return { action: "stop", reason: "attempts-exhausted" };
	}

	return {
		action: "retry",
		delay: classification.delay === "flood_delay" ? policy.flood_delay : policy.retry_delay,
	};
}

/**
 * Teleports a group of players to a specified place, retrying upon failure.
 *
 * @param placeId - The ID of the target place.
 * @param players - An array of players to teleport.
 * @param options - Optional TeleportOptions to include with the teleport request.
 * @returns A promise resolving to a tuple indicating success and the result of the teleport
 *   attempt.
 */
export async function teleport(
	placeId: number,
	players: Array<Player>,
	options?: TeleportOptions,
): Promise<[success: false, result: unknown] | [success: true, result: TeleportAsyncResult]> {
	let attemptIndex = 0;
	let success = false;
	let result: unknown;

	while (!success && attemptIndex < teleportConfig.attempts) {
		[success, result] = teleportAsync(placeId, players, options).await();
		attemptIndex++;
		if (!success) {
			task.wait(teleportConfig.retry_delay);
		}
	}

	if (!success) {
		Log.Warn("Teleport unsuccessful: {$Result}", result);
		return [false, result];
	}

	return [true, result as TeleportAsyncResult];
}

interface TeleportInitRetryBudget {
	pending: boolean;
	retries: number;
	session: Player;
}

/** Side effects the teleport-init failure handler delegates to the Roblox runtime. */
export interface TeleportInitFailureEffects {
	/** Performs one teleport request with no internal retry loop. */
	attempt: (
		placeId: number,
		players: Array<Player>,
		options?: TeleportOptions,
	) => Promise<unknown>;
	/** Runs `callback` after `delay` seconds on the scheduler. */
	schedule: (delay: number, callback: () => void) => void;
}

/** The callback shape `TeleportService.TeleportInitFailed` delivers. */
export type TeleportInitFailureHandler = (
	player: Player,
	teleportResult: Enum.TeleportResult,
	errorMessage: string,
	targetPlaceId: number,
	teleportOptions: TeleportOptions,
) => void;

function initRetryKey(player: Player, placeId: number): string {
	return `${player.UserId}:${placeId}`;
}

/**
 * Creates the `TeleportInitFailed` handler and its per-player/place retry budgets.
 *
 * @remarks
 *   Terminal and unexpected results warn and stop instead of halting. `Flooded`/`Failure` retries
 *   are delayed by the configured policy and bounded per player and place; a pending timer blocks
 *   stacked retries, and a departed player is never retried. Side effects are injected so the
 *   handler can be driven without a live `TeleportService` or scheduler.
 * @param effects - The single-attempt teleport and delay scheduler to use.
 * @returns A listener matching the `TeleportInitFailed` signal signature.
 */
export function createTeleportInitFailureHandler(
	effects: TeleportInitFailureEffects,
): TeleportInitFailureHandler {
	const budgets = new Map<string, TeleportInitRetryBudget>();

	function getBudget(player: Player, placeId: number): TeleportInitRetryBudget {
		const key = initRetryKey(player, placeId);
		const current = budgets.get(key);
		if (current !== undefined && current.session === player) {
			return current;
		}

		const budget: TeleportInitRetryBudget = { pending: false, retries: 0, session: player };
		budgets.set(key, budget);
		return budget;
	}

	function releaseBudget(key: string, budget: TeleportInitRetryBudget): void {
		if (budgets.get(key) === budget) {
			budgets.delete(key);
		}
	}

	function clearBudget(player: Player, placeId: number): void {
		const key = initRetryKey(player, placeId);
		const current = budgets.get(key);
		if (current !== undefined && current.session === player) {
			budgets.delete(key);
		}
	}

	return (player, teleportResult, errorMessage, targetPlaceId, teleportOptions) => {
		const key = initRetryKey(player, targetPlaceId);
		const budget = getBudget(player, targetPlaceId);
		const decision = decideTeleportInitRetry(
			teleportResult,
			{
				pending: budget.pending,
				playerPresent: player.Parent !== undefined,
				retries: budget.retries,
			},
			teleportConfig,
		);

		if (decision.action === "stop") {
			switch (decision.reason) {
				case "already-retrying": {
					Log.Debug(
						`Ignoring teleport failure [${teleportResult.Name}] for ${player.Name}: retry pending`,
					);
					break;
				}
				case "attempts-exhausted": {
					Log.Warn(
						`Giving up teleport [${teleportResult.Name}] for ${player.Name} to place ${targetPlaceId} after ${budget.retries}/${teleportConfig.attempts} retries: ${errorMessage}`,
					);
					break;
				}
				case "player-absent": {
					Log.Debug(
						`Not retrying teleport [${teleportResult.Name}] for departed player ${player.Name}`,
					);
					releaseBudget(key, budget);
					break;
				}
				case "terminal":
				case "unexpected": {
					Log.Warn(
						`Teleport init failed [${teleportResult.Name}] for ${player.Name} to place ${targetPlaceId}: ${errorMessage}`,
					);
					clearBudget(player, targetPlaceId);
					break;
				}
			}

			return;
		}

		budget.retries += 1;
		budget.pending = true;

		effects.schedule(decision.delay, () => {
			if (budgets.get(key) !== budget) {
				return;
			}

			budget.pending = false;

			if (player.Parent === undefined) {
				releaseBudget(key, budget);
				return;
			}

			effects
				.attempt(targetPlaceId, [player], teleportOptions)
				.then(() => {
					releaseBudget(key, budget);
				})
				.catch(catcher());
		});
	};
}

const teleportInitEffects: TeleportInitFailureEffects = {
	attempt: teleportAsync,
	schedule: task.delay,
};

TeleportService.TeleportInitFailed.Connect(createTeleportInitFailureHandler(teleportInitEffects));
