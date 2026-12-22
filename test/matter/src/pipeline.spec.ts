import { createPipeline } from "@lisachandra/matter";
import type { PipelineExtension, SystemTemplate } from "@lisachandra/matter";
import { describe, expect, it } from "@rbxts/jest-globals";
import type { SystemStruct } from "@rbxts/matter";

function system(name: string): SystemStruct<Array<unknown>> {
	return { system: () => name } as never as SystemStruct<Array<unknown>>;
}

function template(
	name: string,
	systems: Array<{
		key: string;
		runtime?: "client" | "server" | "shared";
		system: SystemStruct<Array<unknown>>;
	}>,
	dependencies?: Array<string>,
): SystemTemplate {
	return { dependencies, kind: "template", name, systems };
}

describe("createPipeline", () => {
	it("should order templates by dependencies and resolve runtime filters", () => {
		expect.assertions(6);

		const shared = system("shared");
		const client = system("client");
		const server = system("server");
		const implicit = system("implicit");

		const pipeline = createPipeline()
			.use(
				template(
					"dependent",
					[
						{ key: "shared", runtime: "shared", system: shared },
						{ key: "client", runtime: "client", system: client },
						{ key: "server", runtime: "server", system: server },
						{ key: "implicit", system: implicit },
					],
					["base"],
				),
			)
			.use(template("base", [{ key: "base", runtime: "shared", system: system("base") }]));

		const result = pipeline.build();

		expect(result.size()).toBe(4);
		expect(result[0] === shared).toBe(false);
		expect(result).toContain(shared);
		expect(result).toContain(client);
		expect(result).never.toContain(server);
		expect(result).toContain(implicit);
	});

	it("should append extension systems and return systems from both sources", () => {
		expect.assertions(3);

		const base = system("base");
		const extension = system("extension");
		const extensionDef: PipelineExtension = {
			kind: "extension",
			name: "extra",
			systems: [{ key: "ext", system: extension }],
		};

		const pipeline = createPipeline()
			.use(template("base", [{ key: "base", system: base }]))
			.use(extensionDef);

		const built = pipeline.build();

		expect(built.size()).toBe(2);
		expect(built[0]).toBe(base);
		expect(built[1]).toBe(extension);
	});

	it("should apply overrides to matching keys and reject an unmatched override", () => {
		expect.assertions(3);

		const original = system("original");
		const replacement = system("replacement");
		const pipeline = createPipeline()
			.use(template("base", [{ key: "target", system: original }]))
			.override("target", replacement);

		expect(pipeline.build()).toEqual([replacement]);

		const unmatched = createPipeline().override("missing", replacement);
		const [ok, message] = pcall(() => unmatched.build());

		expect(ok).toBe(false);
		expect(tostring(message)).toContain("does not match any registered system");
	});

	it("should halt on duplicate templates, duplicate keys, missing dependencies and cycles", () => {
		expect.assertions(4);

		const [duplicateTemplateOk, duplicateTemplateMessage] = pcall(() => {
			createPipeline()
				.use(template("same", [{ key: "a", system: system("a") }]))
				.use(template("same", [{ key: "b", system: system("b") }]))
				.build();
		});

		expect(duplicateTemplateOk ? "" : tostring(duplicateTemplateMessage)).toContain(
			"already registered",
		);

		const [duplicateKeyOk, duplicateKeyMessage] = pcall(() => {
			createPipeline()
				.use(
					template("keys", [
						{ key: "same", system: system("a") },
						{ key: "same", system: system("b") },
					]),
				)
				.build();
		});

		expect(duplicateKeyOk ? "" : tostring(duplicateKeyMessage)).toContain(
			"Duplicate system key",
		);

		const missingDependency = createPipeline().use(
			template("needs", [{ key: "a", system: system("a") }], ["absent"]),
		);

		expect(() => missingDependency.build()).toThrow("Missing template dependency");

		const cyclic = createPipeline()
			.use(template("a", [{ key: "a", system: system("a") }], ["b"]))
			.use(template("b", [{ key: "b", system: system("b") }], ["a"]));

		expect(() => cyclic.build()).toThrow("Cyclic template dependency");
	});
});
