import { store } from "@lisachandra/core";
import { type ChangeRecord, HookConnector } from "@lisachandra/matter";
import type { AnyEntity } from "@rbxts/matter";
import type { Component } from "@rbxts/matter/lib/component";
import { useEffect, useState } from "@rbxts/react";

/**
 * Retrieves a replicated component record for a given entity from React.
 *
 * @remarks
 *   This hook does not query Matter's topologically-aware storage directly from React. Instead, it
 *   seeds from `world.get(...)` when the entity exists and has the observed component, clears the
 *   record to `undefined` when the entity is absent or lacks the component, and subscribes through
 *   the runtime hook connector, which is serviced by a Matter client system.
 * @template T - Component payload type.
 * @param clientEntityId - The replicated client entity id, if available.
 * @param component - The component constructor to observe.
 * @returns The latest change record for that entity/component pair.
 */
// eslint-disable-next-line react/no-unnecessary-use-prefix -- allowed
export function useComponentRecord<T extends object>(
	clientEntityId: AnyEntity | undefined,
	component: (() => Component<T>) | ((data?: T) => Component<T>),
): N<ChangeRecord<T>> {
	const [record, setRecord] = useState<N<ChangeRecord<T>>>();

	useEffect(() => {
		if (clientEntityId === undefined) {
			setRecord(undefined);
			return;
		}

		if (store.world.contains(clientEntityId)) {
			const current = store.world.get(clientEntityId, component);
			setRecord(current ? { new: current, old: current } : undefined);
		} else {
			setRecord(undefined);
		}

		const requestId = HookConnector.addComponentRecordRequest(
			clientEntityId,
			component,
			(nextRecord) => {
				setRecord(nextRecord as ChangeRecord<T>);
			},
		);

		return () => {
			delete HookConnector.componentRecordRequests[requestId];
		};
	}, [clientEntityId, component]);

	return record;
}
