import type { CollectionData } from "@lisachandra/core/store";
import { store } from "@lisachandra/core/store";
import type { Profile, Store } from "@rbxts/dataforge";
import Log from "@rbxts/log";
import { None } from "@rbxts/sift";

/**
 * Failed loads a load generation gets before the hook stops trying and kicks its player.
 *
 * @remarks
 *   Private and non-tunable on purpose: it bounds a retry loop, it is not a gameplay knob, and a
 *   `Constant` would make this module require `configureConstant()` before its first load — for a
 *   value no game should be changing.
 */
const LOAD_ATTEMPT_LIMIT = 3;

/**
 * Failed loads per discriminator for the current load generation.
 *
 * @remarks
 *   The retry after a failed load is driven by the caller polling this hook, so it needs a bound:
 *   `waitForPlayerLoaded` polls once a second and a render loop can poll every frame, which would
 *   turn a DataStore outage into a load storm. A caller that supplies a `player` owns a budget per
 *   `Player` instance: a new instance for the same discriminator starts a fresh budget, so a player
 *   kicked after exhaustion can rejoin the same server and load. An omitted `player` has no session
 *   to end, so an exhausted budget is released and the next call starts a fresh bounded sequence
 *   instead of leaving the discriminator poisoned forever.
 */
interface LoadAttemptBudget {
	failures: number;
	session: Player | undefined;
}

const attempts = new Map<string, LoadAttemptBudget>();

function getAttemptBudget(discriminator: string, player?: Player): LoadAttemptBudget {
	const current = attempts.get(discriminator);
	if (current !== undefined && current.session === player) {
		return current;
	}

	const budget: LoadAttemptBudget = { failures: 0, session: player };
	attempts.set(discriminator, budget);
	return budget;
}

function releaseAttemptBudget(discriminator: string, budget: LoadAttemptBudget): void {
	if (attempts.get(discriminator) === budget) {
		attempts.delete(discriminator);
	}
}

/**
 * A hook that retrieves a Dataforge Profile for a given player. Handles loading and caching of
 * player documents in the shared store.
 *
 * @remarks
 *   A load is claimed synchronously by writing the `None` sentinel into `store.documents`, so
 *   concurrent callers share one load instead of starting their own. Every path that does not cache
 *   a profile clears the slot again: a leaver's abandoned load and a failed one both retry, and
 *   only a successful load leaves a profile behind. Retries are bounded at three attempts per load
 *   generation; after that the hook stops touching the store and a caller that supplied a `player`
 *   is kicked rather than left waiting. A new `Player` instance for the same discriminator starts a
 *   fresh budget, a call whose player has already left is ignored without touching the store or
 *   budget, a failure that settles after its player left is discarded, and the no-player overload
 *   releases its exhausted budget so a later call can retry after a transient failure.
 * @param dataStore - The Dataforge store to load profiles from.
 * @param userId - The userId of the player.
 * @param player - The Player instance (optional). When present it supplies the name for logging and
 *   receives the kick once the load attempts are exhausted. Omitting it loads and caches the
 *   document without a kick target; it does **not** mean the player has left.
 * @returns An object containing the profile (if loaded) and the discriminator string used to
 *   identify the document.
 * @server
 */
export function useDocument(
	dataStore: Store<CollectionData>,
	userId: number,
	player?: Player,
): { discriminator: string; document?: Profile<CollectionData> } {
	const name = player ? player.Name : `${userId}`;
	const discriminator = `Player_${userId}`;

	/*
	 * A player whose session has ended must not start or reuse a load for a later session on the
	 * same discriminator; a load already in flight clears itself when it settles.
	 */
	if (player !== undefined && !player.Parent) {
		return { discriminator, document: undefined };
	}

	if (!(discriminator in store.documents)) {
		const budget = getAttemptBudget(discriminator, player);
		if (budget.failures >= LOAD_ATTEMPT_LIMIT) {
			// Already given up on this discriminator: answer `undefined` without touching the store.
			return { discriminator, document: undefined };
		}

		Log.Info(`loading document for Player: ${name}`);
		store.documents[discriminator] = None as never;

		Promise.defer<Profile<CollectionData>>((resolve, reject) => {
			const loaded = dataStore.load(discriminator, [userId]);

			if (!loaded.success) {
				reject(loaded.error);
				return;
			}

			resolve(loaded.value);
		})
			.then((profile) => {
				/*
				 * Only a player who has *left* abandons the load. A missing `player` is the
				 * no-kick-target overload — reading it as "left" left that overload permanently
				 * unable to answer a document (#76).
				 */
				if (player !== undefined && !player.Parent) {
					profile.unload();
					// The session is over, so the next one starts with a clean attempt count.
					releaseAttemptBudget(discriminator, budget);
					delete store.documents[discriminator];
					return;
				}

				releaseAttemptBudget(discriminator, budget);

				Log.Info(`document loaded for Player: ${name}`);
				store.documents[discriminator] = profile;

				profile.on_closed(() => {
					/*
					 * A rejoining player's profile can replace this one before this callback runs, so
					 * only evict the slot if it still holds the profile that closed.
					 */
					if (store.documents[discriminator] !== profile) {
						return;
					}

					delete store.documents[discriminator];
					store.server
						.update({
							documents: (documents) => {
								delete documents[discriminator];
								return documents;
							},
						})
						.await();
				});
			})
			.catch((err: unknown) => {
				/*
				 * Clearing the sentinel is what makes the next call retry. Leaving it behind made the
				 * discriminator permanently unusable: every later call saw the sentinel, concluded a
				 * load was in flight, and started nothing (#76).
				 */
				delete store.documents[discriminator];

				/*
				 * A failure that settles after its player left belongs to a finished session: do not
				 * count it against a later session or kick a departed player.
				 */
				if (player !== undefined && !player.Parent) {
					Log.Warn(
						`Document failed to load for Player: ${name} (${err}); player already left`,
					);
					releaseAttemptBudget(discriminator, budget);
					return;
				}

				const failed = budget.failures + 1;
				budget.failures = failed;

				const exhausted = failed >= LOAD_ATTEMPT_LIMIT;
				Log.Warn(
					`Document failed to load for Player: ${name} (${err}); attempt ${failed}/${LOAD_ATTEMPT_LIMIT}`,
				);

				if (exhausted) {
					Log.Warn(`Giving up loading the document for Player: ${name}`);

					if (player === undefined) {
						releaseAttemptBudget(discriminator, budget);
					} else if (player.Parent) {
						player.Kick("Document failed to load, please rejoin");
					}
				}
			});
	}

	const document =
		store.documents[discriminator] === (None as never)
			? undefined
			: store.documents[discriminator];

	return {
		discriminator,
		document,
	};
}
