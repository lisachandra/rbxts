import {
	flow,
	force,
	getMember,
	inspect,
	is,
	iterate,
	required,
	typeAssert,
	typeAssertIs,
} from "@lisachandra/core/utils/type";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("type helpers", () => {
	it("should return values unchanged for the runtime type utilities", () => {
		expect.assertions(6);

		const record = { a: 1, b: 2 };

		expect(is<number>(record)).toBe(true);
		expect(iterate(record)).toBe(record);
		expect(required(record)).toBe(record);
		expect(getMember(record, "a")).toBe(1);
		expect(force<number>(5)).toBe(5);
		expect(inspect<number>()).toBeUndefined();
	});

	it("should make the assertion helpers no-ops", () => {
		expect.assertions(1);

		expect(() => {
			typeAssert(true);
			typeAssertIs<string>("value");
		}).never.toThrow();
	});

	it("should include the flow symbol only when requested", () => {
		expect.assertions(3);

		const enabled = flow(true);
		const disabled = flow(false);

		expect(enabled).toHaveLength(1);
		expect(disabled).toHaveLength(0);
		expect(typeOf(enabled[0])).toBe("userdata");
	});
});
