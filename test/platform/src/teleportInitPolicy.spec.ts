import {
	classifyTeleportInitResult,
	configureTeleport,
	createTeleportInitFailureHandler,
	decideTeleportInitRetry,
} from "@lisachandra/platform/teleporter";
import { describe, expect, it } from "@rbxts/jest-globals";

const POLICY = { attempts: 3, flood_delay: 5, retry_delay: 1 };
const FRESH_STATE = { pending: false, playerPresent: true, retries: 0 };
const TERMINAL_RESULTS = [
	Enum.TeleportResult.GameFull,
	Enum.TeleportResult.GameNotFound,
	Enum.TeleportResult.GameEnded,
	Enum.TeleportResult.Unauthorized,
	Enum.TeleportResult.IsTeleporting,
];

interface RecordedAttempt {
	options: undefined | TeleportOptions;
	placeId: number;
	players: Array<Player>;
}

interface RecordedSchedule {
	callback: () => void;
	delay: number;
}

interface HandlerFixture {
	attempts: Array<RecordedAttempt>;
	handler: ReturnType<typeof createTeleportInitFailureHandler>;
	schedules: Array<RecordedSchedule>;
}

function fakePlayer(userId: number, present = true): Player {
	return {
		Name: `Player${userId}`,
		Parent: present ? ({} as Instance) : undefined,
		UserId: userId,
	} as unknown as Player;
}

function mutablePlayer(userId: number): {
	player: Player;
	setPresent: (present: boolean) => void;
} {
	const raw: { Name: string; Parent: Instance | undefined; UserId: number } = {
		Name: `Player${userId}`,
		Parent: {} as Instance,
		UserId: userId,
	};

	return {
		player: raw as unknown as Player,
		setPresent: (present) => {
			raw.Parent = present ? ({} as Instance) : undefined;
		},
	};
}

function fakeOptions(): TeleportOptions {
	return {} as unknown as TeleportOptions;
}

function createHandlerFixture(
	attempt: () => Promise<unknown> = () => Promise.resolve(undefined),
): HandlerFixture {
	const attempts = new Array<RecordedAttempt>();
	const schedules = new Array<RecordedSchedule>();
	const handler = createTeleportInitFailureHandler({
		attempt: (placeId, players, options) => {
			attempts.push({ options, placeId, players });
			return attempt();
		},
		schedule: (delay, callback) => {
			schedules.push({ callback, delay });
		},
	});

	return { attempts, handler, schedules };
}

describe("classifyTeleportInitResult", () => {
	it("should classify terminal teleport results as terminal", () => {
		expect.assertions(5);

		for (const result of TERMINAL_RESULTS) {
			expect(classifyTeleportInitResult(result)).toEqual({ kind: "terminal" });
		}
	});

	it("should classify Flooded and Failure as retryable with their delay config keys", () => {
		expect.assertions(2);

		expect(classifyTeleportInitResult(Enum.TeleportResult.Flooded)).toEqual({
			delay: "flood_delay",
			kind: "retryable",
		});
		expect(classifyTeleportInitResult(Enum.TeleportResult.Failure)).toEqual({
			delay: "retry_delay",
			kind: "retryable",
		});
	});

	it("should classify Success and unknown teleport results as unexpected", () => {
		expect.assertions(2);

		expect(classifyTeleportInitResult(Enum.TeleportResult.Success)).toEqual({
			kind: "unexpected",
		});
		expect(
			classifyTeleportInitResult({ Name: "FutureResult" } as unknown as Enum.TeleportResult),
		).toEqual({ kind: "unexpected" });
	});
});

describe("decideTeleportInitRetry", () => {
	it("should retry Flooded after flood_delay and Failure after retry_delay", () => {
		expect.assertions(2);

		const policy = { attempts: 3, flood_delay: 7, retry_delay: 2 };

		expect(decideTeleportInitRetry(Enum.TeleportResult.Flooded, FRESH_STATE, policy)).toEqual({
			action: "retry",
			delay: 7,
		});
		expect(decideTeleportInitRetry(Enum.TeleportResult.Failure, FRESH_STATE, policy)).toEqual({
			action: "retry",
			delay: 2,
		});
	});

	it("should stop without retrying for terminal and unexpected teleport results", () => {
		expect.assertions(7);

		for (const result of TERMINAL_RESULTS) {
			expect(decideTeleportInitRetry(result, FRESH_STATE, POLICY)).toEqual({
				action: "stop",
				reason: "terminal",
			});
		}

		expect(decideTeleportInitRetry(Enum.TeleportResult.Success, FRESH_STATE, POLICY)).toEqual({
			action: "stop",
			reason: "unexpected",
		});
		expect(
			decideTeleportInitRetry(
				{ Name: "FutureResult" } as unknown as Enum.TeleportResult,
				FRESH_STATE,
				POLICY,
			),
		).toEqual({ action: "stop", reason: "unexpected" });
	});

	it("should stop retrying once the configured attempt bound is reached", () => {
		expect.assertions(5);

		const nearLimit = { pending: false, playerPresent: true, retries: 2 };
		const atLimit = { pending: false, playerPresent: true, retries: 3 };

		for (const result of [Enum.TeleportResult.Flooded, Enum.TeleportResult.Failure]) {
			expect(decideTeleportInitRetry(result, nearLimit, POLICY).action).toBe("retry");
			expect(decideTeleportInitRetry(result, atLimit, POLICY)).toEqual({
				action: "stop",
				reason: "attempts-exhausted",
			});
		}

		expect(
			decideTeleportInitRetry(Enum.TeleportResult.Flooded, FRESH_STATE, {
				...POLICY,
				attempts: 0,
			}),
		).toEqual({ action: "stop", reason: "attempts-exhausted" });
	});

	it("should ignore a retryable result while a retry is already pending for the player and place", () => {
		expect.assertions(2);

		const pendingState = { pending: true, playerPresent: true, retries: 0 };

		expect(decideTeleportInitRetry(Enum.TeleportResult.Flooded, pendingState, POLICY)).toEqual({
			action: "stop",
			reason: "already-retrying",
		});
		expect(decideTeleportInitRetry(Enum.TeleportResult.Failure, pendingState, POLICY)).toEqual({
			action: "stop",
			reason: "already-retrying",
		});
	});

	it("should not retry a teleport result for a player who has left", () => {
		expect.assertions(2);

		const absentState = { pending: false, playerPresent: false, retries: 0 };

		expect(decideTeleportInitRetry(Enum.TeleportResult.Flooded, absentState, POLICY)).toEqual({
			action: "stop",
			reason: "player-absent",
		});
		expect(decideTeleportInitRetry(Enum.TeleportResult.Failure, absentState, POLICY)).toEqual({
			action: "stop",
			reason: "player-absent",
		});
	});
});

describe("createTeleportInitFailureHandler", () => {
	it("should warn and stop for terminal and unexpected teleport results", () => {
		expect.assertions(2);

		configureTeleport({});
		const { attempts, handler, schedules } = createHandlerFixture();
		const player = fakePlayer(101);
		const options = fakeOptions();

		for (const result of TERMINAL_RESULTS) {
			handler(player, result, "failed", 123, options);
		}

		handler(player, Enum.TeleportResult.Success, "failed", 123, options);
		handler(
			player,
			{ Name: "FutureResult" } as unknown as Enum.TeleportResult,
			"failed",
			123,
			options,
		);

		expect(schedules.size()).toBe(0);
		expect(attempts.size()).toBe(0);
	});

	it("should delay Flooded and Failure retries by their configured delays", async () => {
		expect.assertions(6);

		configureTeleport({ attempts: 3, flood_delay: 5, retry_delay: 2 });
		const { attempts, handler, schedules } = createHandlerFixture();
		const player = fakePlayer(102);
		const options = fakeOptions();

		handler(player, Enum.TeleportResult.Flooded, "flooded", 123, options);

		expect(schedules[0]!.delay).toBe(5);

		schedules[0]!.callback();
		await Promise.delay(0.01);

		expect(attempts.size()).toBe(1);
		expect(attempts[0]!.placeId).toBe(123);
		expect(attempts[0]!.players).toEqual([player]);
		expect(attempts[0]!.options).toBe(options);

		handler(player, Enum.TeleportResult.Failure, "failed", 124, options);

		expect(schedules[1]!.delay).toBe(2);

		configureTeleport({});
	});

	it("should ignore a retryable result while a retry is already pending for the player and place", () => {
		expect.assertions(2);

		configureTeleport({ attempts: 3, flood_delay: 5, retry_delay: 1 });
		const { handler, schedules } = createHandlerFixture();
		const player = fakePlayer(103);
		const options = fakeOptions();

		handler(player, Enum.TeleportResult.Flooded, "flooded", 123, options);
		handler(player, Enum.TeleportResult.Flooded, "flooded again", 123, options);

		expect(schedules.size()).toBe(1);
		expect(schedules[0]!.delay).toBe(5);

		configureTeleport({});
	});

	it("should stop retrying once the configured attempt bound is reached", () => {
		expect.assertions(2);

		configureTeleport({ attempts: 2, flood_delay: 1, retry_delay: 1 });
		const pending = new Promise<unknown>(() => {
			// Never settles so the retry budget stays active across the events below.
		});
		const { attempts, handler, schedules } = createHandlerFixture(() => pending);
		const player = fakePlayer(104);
		const options = fakeOptions();

		handler(player, Enum.TeleportResult.Flooded, "first", 123, options);
		schedules[0]!.callback();
		handler(player, Enum.TeleportResult.Flooded, "second", 123, options);
		schedules[1]!.callback();
		handler(player, Enum.TeleportResult.Flooded, "third", 123, options);

		expect(schedules.size()).toBe(2);
		expect(attempts.size()).toBe(2);

		configureTeleport({});
	});

	it("should not retry a departed player", () => {
		expect.assertions(3);

		configureTeleport({ attempts: 3, flood_delay: 5, retry_delay: 1 });
		const { attempts, handler, schedules } = createHandlerFixture();
		const departed = fakePlayer(105, false);
		const { player, setPresent } = mutablePlayer(106);
		const options = fakeOptions();

		handler(departed, Enum.TeleportResult.Flooded, "flooded", 123, options);

		expect(schedules.size()).toBe(0);

		handler(player, Enum.TeleportResult.Flooded, "flooded", 123, options);

		expect(schedules.size()).toBe(1);

		setPresent(false);
		schedules[0]!.callback();

		expect(attempts.size()).toBe(0);

		configureTeleport({});
	});

	it("should release the retry budget after a successful retry", async () => {
		expect.assertions(2);

		configureTeleport({ attempts: 1, flood_delay: 1, retry_delay: 1 });
		const { attempts, handler, schedules } = createHandlerFixture();
		const player = fakePlayer(107);
		const options = fakeOptions();

		handler(player, Enum.TeleportResult.Flooded, "first", 123, options);
		schedules[0]!.callback();
		await Promise.delay(0.01);
		handler(player, Enum.TeleportResult.Flooded, "second", 123, options);

		expect(schedules.size()).toBe(2);
		expect(attempts.size()).toBe(1);

		configureTeleport({});
	});

	it("should cancel a pending retry when a terminal result arrives for the same player and place", () => {
		expect.assertions(2);

		configureTeleport({ attempts: 3, flood_delay: 5, retry_delay: 1 });
		const { attempts, handler, schedules } = createHandlerFixture();
		const player = fakePlayer(108);
		const options = fakeOptions();

		handler(player, Enum.TeleportResult.Flooded, "flooded", 123, options);
		handler(player, Enum.TeleportResult.GameFull, "full", 123, options);
		schedules[0]!.callback();

		expect(schedules.size()).toBe(1);
		expect(attempts.size()).toBe(0);

		configureTeleport({});
	});
});
