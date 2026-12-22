import {
	configureTeleport,
	configureTeleportSecret,
	isValidTeleport,
	serializeTeleportData,
	signTeleportData,
	verifyTeleportData,
} from "@lisachandra/platform/teleporter";
import { describe, expect, it } from "@rbxts/jest-globals";

const SECRET = "platform-teleporter-extra-secret";

function now(): number {
	return os.time(os.date("!*t"));
}

function fakePlayer(teleportData: unknown, userId = 123): Player {
	return {
		GetJoinData: () => ({ TeleportData: teleportData }),
		UserId: userId,
	} as unknown as Player;
}

describe("teleporter runtime validation", () => {
	it("should serialize signed data into TeleportOptions", () => {
		expect.assertions(1);

		configureTeleportSecret(SECRET);
		configureTeleport({ expiration: 300 });

		const options = serializeTeleportData({ target: "Arena" });

		expect(options.ClassName).toBe("TeleportOptions");
	});

	it("should validate teleport data from a player and log invalid tokens", () => {
		expect.assertions(5);

		configureTeleportSecret(SECRET);
		configureTeleport({ expiration: 300 });
		const timestamp = now();
		const valid = signTeleportData({ fromLobby: true }, timestamp);

		expect(isValidTeleport(fakePlayer(valid)).success).toBe(true);
		expect(isValidTeleport(fakePlayer(valid), false).success).toBe(true);
		expect(isValidTeleport(fakePlayer({ hash: "bad", stamp: timestamp })).success).toBe(false);
		expect(isValidTeleport(fakePlayer("not a table"), false).success).toBe(false);
		expect(isValidTeleport(fakePlayer({ hash: "bad", stamp: timestamp - 1000 })).success).toBe(
			false,
		);
	});

	it("should treat a correctly signed but expired token as a hash-valid failure", () => {
		expect.assertions(3);

		configureTeleportSecret(SECRET);
		configureTeleport({ expiration: 300 });
		const expired = signTeleportData({ fromLobby: true }, now() - 1000);
		const result = verifyTeleportData(expired, now());

		expect(result.validHash).toBe(true);
		expect(result.unexpired).toBe(false);
		expect(result.success).toBe(false);
	});
});
