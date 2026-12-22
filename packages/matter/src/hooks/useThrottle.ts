import { useHookState } from "@rbxts/matter";

/**
 * Returns `true` at most once every `seconds` seconds, throttling execution.
 *
 * @remarks
 *   Uses `os.clock()` for timing. The first invocation always returns `false` because the timer has
 *   just started. When a discriminator stops being called, its stored timer is kept only until the
 *   current throttle window expires and is then released by Matter's hook cleanup.
 * @example
 * 	```ts
 * 	if (useThrottle(0.5)) {
 * 		sendNetworkUpdate();
 * 	}
 * 	```;
 *
 * @param seconds - The minimum interval in seconds between returning `true`.
 * @param discriminator - An optional value to distinguish between multiple hooks of the same type.
 * @returns `true` if the throttle period has elapsed, `false` otherwise.
 */
export function useThrottle(seconds: number, discriminator?: unknown): boolean {
	const storage = useHookState<{ expiry: number; time: number }>(
		discriminator,
		({ expiry }) => {
			return os.clock() < expiry;
		},
	);

	const now = os.clock();

	if (storage.time === undefined) {
		storage.time = now;
		storage.expiry = now + seconds;
	}

	if (now - storage.time >= seconds) {
		storage.time = now;
		storage.expiry = now + seconds;
		return true;
	}

	return false;
}
