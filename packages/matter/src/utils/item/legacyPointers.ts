import { store } from "@lisachandra/core/store";

import type { ItemPointers } from "./pointers";

/**
 * Reads the store-backed item pointer map for legacy callers that omit an explicit map.
 *
 * @remarks
 *   New code should pass the owning pointer map to the state helper instead. This adapter exists so
 *   the published deprecated `utils/item` facade and existing call sites keep working while the
 *   pointer-reading helpers themselves depend only on their arguments.
 * @returns The current shared item pointer map.
 */
export function storedItemPointers(): ItemPointers {
	return store.shared.getState("itemPointers");
}
