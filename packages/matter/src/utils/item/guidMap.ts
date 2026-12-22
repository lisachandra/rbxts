/**
 * Derives the GUID-to-numeric-id map from the current item pointers.
 *
 * @remarks
 *   Existing GUIDs keep their numeric ids. Newly seen GUIDs receive the lowest unused ids in the
 *   `0..maxItems-1` range. The helper builds a table from the used ids once and advances a single
 *   cursor only as far as needed to assign the new GUIDs, so it never scans the full id space or
 *   allocates a list of every free id. The input map is not mutated.
 * @param itemGUIDMap - The current GUID-to-id map.
 * @param itemPointers - The current GUID-to-pointer map whose keys define the next map.
 * @param maxItems - The number of numeric ids available (the existing 16-bit range size).
 * @returns The next map, or `undefined` when the available id space cannot satisfy every new GUID.
 */
export function deriveItemGUIDMap(
	itemGUIDMap: Record<string, number>,
	itemPointers: Record<string, string>,
	maxItems: number,
): N<Record<string, number>> {
	const used: Record<number, true> = {};
	for (const [, id] of pairs(itemGUIDMap)) {
		used[id] = true;
	}

	const itemGUIDMapNext: Record<string, number> = {};
	let candidate = 0;

	for (const [guid] of pairs(itemPointers)) {
		const existing = itemGUIDMap[guid];
		if (existing !== undefined) {
			itemGUIDMapNext[guid] = existing;
			continue;
		}

		while (candidate < maxItems && used[candidate] !== undefined) {
			candidate += 1;
		}

		if (candidate >= maxItems) {
			return undefined;
		}

		itemGUIDMapNext[guid] = candidate;
		used[candidate] = true;
		candidate += 1;
	}

	return itemGUIDMapNext;
}
