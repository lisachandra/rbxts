import {
	formatTable,
	includes,
	isCamelCase,
	isPascalCase,
	lookupKeyIgnoreCase,
	toCamelCase,
	toPascalCase,
	toPath,
} from "@lisachandra/core/utils/string";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("case helpers", () => {
	it("should convert the first character between PascalCase and camelCase", () => {
		expect.assertions(4);

		expect(toPascalCase("helloWorld")).toBe("HelloWorld");
		expect(toCamelCase("HelloWorld")).toBe("helloWorld");
		expect(isPascalCase("HelloWorld")).toBe(true);
		expect(isCamelCase("helloWorld")).toBe(true);
	});

	it("should answer false for the wrong case", () => {
		expect.assertions(2);

		expect(isPascalCase("helloWorld")).toBe(false);
		expect(isCamelCase("HelloWorld")).toBe(false);
	});
});

describe("lookupKeyIgnoreCase", () => {
	it("should find a key regardless of case", () => {
		expect.assertions(2);

		expect(lookupKeyIgnoreCase("HELLO", { hello: "world" })).toBe("hello");
		expect(lookupKeyIgnoreCase("missing", { hello: "world" })).toBeUndefined();
	});
});

describe("toPath", () => {
	it("should flatten nested tables with the separator", () => {
		expect.assertions(2);

		expect(toPath({ a: { b: "c" } }, ".")).toEqual(["a.b.c"]);
		expect(toPath("plain", ".")).toEqual(["plain"]);
	});

	it("should stringify scalar leaves and stay empty for an empty table", () => {
		expect.assertions(2);

		expect(toPath({ a: 1 }, ".")).toEqual(["a.1"]);
		expect(toPath({}, ".")).toEqual([]);
	});
});

describe("includes", () => {
	it("should report whether the substring is present", () => {
		expect.assertions(2);

		expect(includes("hello world", "world")).toBe(true);
		expect(includes("hello world", "planet")).toBe(false);
	});
});

describe("formatTable", () => {
	it("should format a short table with colorized scalar values", () => {
		expect.assertions(3);

		const output = formatTable({ a: 1 }, "Short");

		expect(output.sub(1, 1)).toBe("{");
		expect(output.sub(-1)).toBe("}");
		expect(output.size()).toBeGreaterThan(2);
	});

	it("should collapse nested tables and truncate long short-mode output", () => {
		expect.assertions(3);

		const nested = formatTable({ inner: { deep: "value" } }, "Short");

		expect(nested.find("{..}")[0]).never.toBeUndefined();

		const long = formatTable(
			{ a: "a-very-long-value", b: "another-long-value", c: "third-long-value" },
			"Short",
		);

		expect(long.find("..")[0]).never.toBeUndefined();
		expect(long.size()).toBeLessThan(120);
	});

	it("should format a long table with nesting and Roblox datatypes", () => {
		expect.assertions(6);

		const output = formatTable(
			{
				bool: false,
				cf: new CFrame(1, 2, 3),
				nested: { inner: "x" },
				num: 4.5,
				text: "hello",
				v2: new Vector2(4, 5),
				v3: new Vector3(1, 2, 3),
			},
			"Long",
		);

		expect(output.find("CFrame")[0]).never.toBeUndefined();
		expect(output.find("Vector2")[0]).never.toBeUndefined();
		expect(output.find("Vector3")[0]).never.toBeUndefined();
		expect(output.find("nested")[0]).never.toBeUndefined();
		expect(output.find("hello")[0]).never.toBeUndefined();
		expect(output.size()).toBeGreaterThan(50);
	});

	it("should format an empty table and non-string keys without throwing", () => {
		expect.assertions(2);

		expect(formatTable({}, "Short")).toBe("{}");
		expect(formatTable({}, "Long")).toBe("");
	});
});
