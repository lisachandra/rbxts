import {
	classifyTeleportInitResult,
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
});
