import { Signal } from "@rbxts/lemon-signal";

/**
 * A single entry in the navigation history stack.
 *
 * @param path - The URL path string for this entry.
 * @param state - Arbitrary state object associated with the route.
 */
export interface HistoryEntry {
	path: string;
	state: object;
}

/**
 * Manages a linear navigation history with support for pushing, replacing, and navigating between
 * entries.
 *
 * @remarks
 *   Fires {@link History.onChanged} on every navigation call, including clamped moves. The initial
 *   index is clamped to `[1, entries.length]`. An empty initial entry list normalizes to a single
 *   `"/"` entry.
 */
export class History {
	private _entries: Array<HistoryEntry>;
	/** 0-based index of the active entry in `_entries`. */
	private _index: number;

	/** The current history entry (path and state). */
	public location: HistoryEntry;
	/** Signal fired with `(path, state)` each time the active location changes. */
	public onChanged: Signal<[string, object]>;

	/**
	 * Creates a new history instance.
	 *
	 * @param initialEntries - Array of initial path strings. Defaults to `["/"]`; an empty array
	 *   normalizes to `["/"]`.
	 * @param initialIndex - 1-based index of the initial active entry, clamped to `[1,
	 *   entries.length]`. Defaults to the last entry.
	 */
	constructor(initialEntries: Array<string> = ["/"], initialIndex = initialEntries.size()) {
		const entries: Array<HistoryEntry> = initialEntries.map((path) => {
			return {
				path,
				state: {},
			};
		});

		if (entries.size() === 0) {
			entries.push({ path: "/", state: {} });
		}

		this._entries = entries;
		this._index = this._clampIndex(initialIndex - 1);
		this.location = this._currentEntry();
		this.onChanged = new Signal<[string, object]>();
	}

	private _clampIndex(index: number): number {
		return math.clamp(index, 0, this._entries.size() - 1);
	}

	private _currentEntry(): HistoryEntry {
		return this._entries[this._index]!;
	}

	private _removeFutureEntries(): void {
		while (this._entries.size() > this._index + 1) {
			this._entries.pop();
		}
	}

	/**
	 * Moves the current index by the given offset, clamped to valid bounds.
	 *
	 * @param offset - Positive or negative integer direction.
	 */
	public go(offset: number): void {
		this._index = this._clampIndex(this._index + offset);

		this.location = this._currentEntry();
		this.onChanged.Fire(this.location.path, this.location.state);
	}

	/** Navigates to the previous history entry. Convenience for `go(-1)`. */
	public goBack(): void {
		this.go(-1);
	}

	/** Navigates to the next history entry. Convenience for `go(1)`. */
	public goForward(): void {
		this.go(1);
	}

	/** Jumps to the most recent (newest) entry in the history. */
	public goToEnd(): void {
		this.go(this._entries.size() - 1 - this._index);
	}

	/** Jumps to the oldest entry in the history. */
	public goToStart(): void {
		this.go(-this._index);
	}

	/**
	 * Adds a new entry after removing any forward history, then navigates to it.
	 *
	 * @param path - The path for the new entry.
	 * @param state - Optional state object. Defaults to `{}`.
	 */
	public push(path: string, state: object = {}): void {
		this._removeFutureEntries();

		const entry = { path, state };

		this._entries.push(entry);
		this._index = this._entries.size() - 1;

		this.location = entry;
		this.onChanged.Fire(entry.path, entry.state);
	}

	/**
	 * Replaces the active entry in place without changing the history length, active index, or
	 * forward entries, then updates {@link History.location} and fires {@link History.onChanged}.
	 *
	 * @param path - The new path.
	 * @param state - Optional state object. Defaults to `{}`.
	 */
	public replace(path: string, state: object = {}): void {
		const entry = { path, state };

		this._entries[this._index] = entry;

		this.location = entry;
		this.onChanged.Fire(entry.path, entry.state);
	}
}
