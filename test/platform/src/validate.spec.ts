import { createDataStoreValidator } from "@lisachandra/platform/document/validate";
import { describe, expect, it } from "@rbxts/jest-globals";

type Schema = ReadonlyArray<unknown>;

interface Validator {
	assert(value: unknown): unknown;
	match(value: unknown): { ok: boolean };
}

function raw(schema: Schema): Validator {
	return createDataStoreValidator(true, schema as never) as unknown as Validator;
}

function accepts(schema: Schema, value: unknown): boolean {
	return raw(schema).match(value).ok;
}

describe("createDataStoreValidator", () => {
	it("should validate primitive schemas", () => {
		expect.assertions(6);

		expect(accepts(["bool"], true)).toBe(true);
		expect(accepts(["bool"], "true")).toBe(false);
		expect(accepts(["number"], 42)).toBe(true);
		expect(accepts(["number"], "42")).toBe(false);
		expect(accepts(["string"], "hello")).toBe(true);
		expect(accepts(["string"], 5)).toBe(false);
	});

	it("should validate list schemas", () => {
		expect.assertions(2);

		const schema = ["list", ["number"]];

		expect(accepts(schema, [1, 2, 3])).toBe(true);
		expect(accepts(schema, [1, "two"])).toBe(false);
	});

	it("should validate literal schemas with one and several literals", () => {
		expect.assertions(4);

		expect(accepts(["literal", ["only"]], "only")).toBe(true);
		expect(accepts(["literal", ["only"]], "other")).toBe(false);
		expect(accepts(["literal", ["a", "b"]], "b")).toBe(true);
		expect(accepts(["literal", ["a", "b"]], "c")).toBe(false);
	});

	it("should validate map schemas", () => {
		expect.assertions(3);

		const schema = ["map", ["string"], ["number"]];

		expect(accepts(schema, { a: 1, b: 2 })).toBe(true);
		expect(accepts(schema, { a: "nope" })).toBe(false);
		expect(accepts(schema, { 1: 2 })).toBe(false);
	});

	it("should validate object schemas", () => {
		expect.assertions(3);

		const schema = [
			"object",
			[
				["name", ["string"]],
				["age", ["number"]],
			],
		];

		expect(accepts(schema, { age: 7, name: "Ada" })).toBe(true);
		expect(accepts(schema, { name: "Ada" })).toBe(false);
		expect(accepts(schema, { age: "seven", name: "Ada" })).toBe(false);
	});

	it("should validate optional schemas", () => {
		expect.assertions(3);

		const schema = ["optional", ["number"]];

		expect(accepts(schema, undefined)).toBe(true);
		expect(accepts(schema, 10)).toBe(true);
		expect(accepts(schema, "ten")).toBe(false);
	});

	it("should validate set schemas", () => {
		expect.assertions(3);

		const schema = ["set", ["string"]];

		expect(accepts(schema, { alpha: true, beta: true })).toBe(true);
		expect(accepts(schema, { alpha: 1 })).toBe(false);
		expect(accepts(schema, { 1: true })).toBe(false);
	});

	it("should validate tuple schemas", () => {
		expect.assertions(2);

		/*
		 * The runtime tuple builder reads `element[1]` from each entry of `elements`; supply the
		 * pair-shaped entries the implementation expects so the generated exhaustive struct has
		 * numeric keys 1 and 2.
		 */
		const schema = [
			"tuple",
			[
				["ignored", ["string"]],
				["ignored", ["number"]],
			],
		];

		expect(accepts(schema, ["first", 2])).toBe(true);
		expect(accepts(schema, ["first", "second"])).toBe(false);
	});

	it("should validate union schemas", () => {
		expect.assertions(3);

		const schema = ["union", [["string"], ["number"]]];

		expect(accepts(schema, "value")).toBe(true);
		expect(accepts(schema, 12)).toBe(true);
		expect(accepts(schema, true)).toBe(false);
	});

	it("should wrap a validator to assert instead of returning a Boba object", () => {
		expect.assertions(2);

		const validator = createDataStoreValidator<number, false>(false, ["number"] as never);

		expect(() => validator(5)).never.toThrow();
		expect(() => validator("five")).toThrow();
	});

	it("should halt on an unknown schema type", () => {
		expect.assertions(2);

		const [ok, message] = pcall(() => createDataStoreValidator(true, ["unknown"] as never));

		expect(ok).toBe(false);
		expect(tostring(message)).toContain("Cannot serialize unknown schema type");
	});
});
