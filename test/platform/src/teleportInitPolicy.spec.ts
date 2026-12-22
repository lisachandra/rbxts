import { classifyTeleportInitResult } from "@lisachandra/platform/teleporter";
import { describe, expect, it } from "@rbxts/jest-globals";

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
