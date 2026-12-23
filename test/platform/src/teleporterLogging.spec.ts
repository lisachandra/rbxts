import {
	configureTeleport,
	configureTeleportSecret,
	isValidTeleport,
	signTeleportData,
} from "@lisachandra/platform/teleporter";
import { afterAll, beforeEach, describe, expect, it } from "@rbxts/jest-globals";
import Log, { Logger, LogLevel } from "@rbxts/log";
import type { ILogEventSink, LogEvent } from "@rbxts/log/Core";

const SECRET = "platform-teleporter-logging-secret";
const events = new Array<LogEvent>();
const recordingSink: ILogEventSink = {
	Emit(message) {
		events.push(message);
	},
};
const originalLogger = Log.Default();

function fakePlayer(teleportData: unknown, userId = 123): Player {
	return {
		GetJoinData: () => ({ TeleportData: teleportData }),
		UserId: userId,
	} as unknown as Player;
}

function now(): number {
	return os.time(os.date("!*t"));
}

describe("teleporter invalid-verification warnings", () => {
	beforeEach(() => {
		configureTeleport({ expiration: 300 });
		configureTeleportSecret(SECRET);
		events.clear();
		Log.SetLogger(Logger.configure().WriteTo(recordingSink).Create());
	});

	afterAll(() => {
		Log.SetLogger(originalLogger);
	});

	it("should warn with structured fields for an unexpired token with an invalid hash", () => {
		expect.assertions(9);

		const token = signTeleportData({ fromLobby: true, target: "Arena" }, now());
		const tampered = { ...token, target: "Vault" };
		const result = isValidTeleport(fakePlayer(tampered, 123));

		expect(result.success).toBe(false);
		expect(result.unexpired).toBe(true);
		expect(result.validHash).toBe(false);
		expect(events).toHaveLength(1);

		const warning = events[0]!;

		expect(warning.Level).toBe(LogLevel.Warning);
		expect(warning.UserId).toBe(123);
		expect(warning.ValidData).toBe(true);
		expect(warning.ValidHash).toBe(false);
		expect(warning.Unexpired).toBe(true);
	});

	it("should warn with structured fields for a validly signed expired token", () => {
		expect.assertions(9);

		const expired = signTeleportData({ fromLobby: true }, now() - 1000);
		const result = isValidTeleport(fakePlayer(expired, 124));

		expect(result.success).toBe(false);
		expect(result.validHash).toBe(true);
		expect(result.unexpired).toBe(false);
		expect(events).toHaveLength(1);

		const warning = events[0]!;

		expect(warning.Level).toBe(LogLevel.Warning);
		expect(warning.UserId).toBe(124);
		expect(warning.ValidData).toBe(true);
		expect(warning.ValidHash).toBe(true);
		expect(warning.Unexpired).toBe(false);
	});

	it("should warn with structured fields for a validly signed future-skewed token", () => {
		expect.assertions(9);

		const future = signTeleportData({ fromLobby: true }, now() + 1000);
		const result = isValidTeleport(fakePlayer(future, 125));

		expect(result.success).toBe(false);
		expect(result.validHash).toBe(true);
		expect(result.unexpired).toBe(false);
		expect(events).toHaveLength(1);

		const warning = events[0]!;

		expect(warning.Level).toBe(LogLevel.Warning);
		expect(warning.UserId).toBe(125);
		expect(warning.ValidData).toBe(true);
		expect(warning.ValidHash).toBe(true);
		expect(warning.Unexpired).toBe(false);
	});

	it("should warn with its format reason for malformed teleport data", () => {
		expect.assertions(8);

		const result = isValidTeleport(fakePlayer({ hash: "abc" }, 126));

		expect(result.success).toBe(false);
		expect(result.validData).toBe(false);
		expect(result.format).toBeDefined();
		expect(events).toHaveLength(1);

		const warning = events[0]!;

		expect(warning.Level).toBe(LogLevel.Warning);
		expect(warning.UserId).toBe(126);
		expect(warning.ValidData).toBe(false);
		expect(warning.Format).toBe(result.format);
	});

	it("should log nothing for a successful teleport verification", () => {
		expect.assertions(2);

		const valid = signTeleportData({ fromLobby: true }, now());
		const result = isValidTeleport(fakePlayer(valid, 127));

		expect(result.success).toBe(true);
		expect(events).toHaveLength(0);
	});
});
