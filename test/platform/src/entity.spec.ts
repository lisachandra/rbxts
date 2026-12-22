import { store } from "@lisachandra/core/store";
import { Components } from "@lisachandra/matter";
import { Entities, Entity } from "@lisachandra/platform/centurion/types";
import { afterAll, beforeAll, describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { World } from "@rbxts/matter";

describe("entity centurion types", () => {
	let world: World;
	let inventoryEntity: AnyEntity;
	let soundEntity: AnyEntity;
	let originalWorld: World;

	function executorFor(entityId: AnyEntity, name = tostring(entityId)): Player {
		return {
			GetAttribute(attributeName: string) {
				return attributeName === "serverEntityId" ? entityId : undefined;
			},
			Name: name,
			UserId: 7,
		} as unknown as Player;
	}

	beforeAll(() => {
		originalWorld = store.world;
		world = new World();
		store.world = world as never;
		inventoryEntity = world.spawn(Components.Inventory({ items: [] })) as AnyEntity;
		soundEntity = world.spawn(Components.Sound({ id: 1 })) as AnyEntity;
	});

	afterAll(() => {
		store.world = originalWorld;
	});

	it("should transform an existing numeric entity id and reject missing ones", () => {
		expect.assertions(3);

		const executor = executorFor(inventoryEntity);
		const found = Entity.transform(tostring(inventoryEntity), executor);
		const missing = Entity.transform("999999999", executor);

		expect(found.ok).toBe(true);

		if (found.ok) {
			expect(found.value).toBe(inventoryEntity);
		}

		expect(missing.ok ? "ok" : missing.value).toContain("Entity not found");
	});

	it("should resolve @me through the executor name", () => {
		expect.assertions(2);

		const executor = executorFor(inventoryEntity);
		const result = Entity.transform("@me", executor);

		expect(result.ok).toBe(true);

		if (result.ok) {
			expect(result.value).toBe(inventoryEntity);
		}
	});

	it("should suggest entities, @me and players", () => {
		expect.assertions(2);

		const executor = executorFor(inventoryEntity);
		const suggestions = Entity.suggestions!("", executor);

		expect(suggestions).toContain("@me");
		expect(suggestions).toContain(tostring(inventoryEntity));
	});

	it("should transform entity lists, deduplicate and ignore invalid entries", () => {
		expect.assertions(4);

		const executor = executorFor(inventoryEntity);
		const result = Entities.transform(
			[
				tostring(inventoryEntity),
				tostring(inventoryEntity),
				tostring(soundEntity),
				"missing",
			],
			executor,
		);

		expect(result.ok).toBe(true);

		if (result.ok) {
			expect(result.value).toEqual([inventoryEntity, soundEntity]);
			expect(result.value.size()).toBe(2);
			expect(result.value).toContain(inventoryEntity);
		}
	});

	it("should resolve @me, @all, @others, @only and @except prefixes", () => {
		expect.assertions(5);

		const executor = executorFor(inventoryEntity);

		const me = Entities.transform(["@me"], executor);

		expect(me.ok && me.value).toEqual([inventoryEntity]);

		const all = Entities.transform(["@all"], executor);

		expect(all.ok && all.value).toEqual([inventoryEntity, soundEntity]);

		const others = Entities.transform(["@others"], executor);

		expect(others.ok && others.value).toEqual([soundEntity]);

		const only = Entities.transform(["@all", `@only(${soundEntity})`], executor);

		expect(only.ok && only.value).toEqual([soundEntity]);

		const except = Entities.transform(["@all", `@except(${inventoryEntity})`], executor);

		expect(except.ok && except.value).toEqual([soundEntity]);
	});

	it("should query entities by component and reject unknown queries", () => {
		expect.assertions(3);

		const executor = executorFor(inventoryEntity);

		const query = Entities.transform(["@query(Inventory)"], executor);

		expect(query.ok).toBe(true);

		if (query.ok) {
			expect(query.value).toEqual([inventoryEntity]);
		}

		const emptyQuery = Entities.transform(["@query()"], executor);

		expect(emptyQuery.ok ? "ok" : emptyQuery.value).toContain("is not valid");
	});

	it("should reject malformed and unknown prefixes", () => {
		expect.assertions(2);

		const executor = executorFor(inventoryEntity);
		const malformed = Entities.transform(["@"], executor);
		const unknown = Entities.transform(["@bogus"], executor);

		expect(malformed.ok ? "ok" : malformed.value).toContain("is not valid");
		expect(unknown.ok ? "ok" : unknown.value).toContain("is not valid");
	});

	it("should suggest prefixes along with entities and players", () => {
		expect.assertions(3);

		const executor = executorFor(inventoryEntity);
		const suggestions = Entities.suggestions!([""], executor);

		expect(suggestions).toContain("@all");
		expect(suggestions).toContain("@query()");
		expect(suggestions).toContain(tostring(soundEntity));
	});
});
