import {
	configureLogger,
	LogEventSFTOutputSink,
	loggerConfig,
	logOutput,
} from "@lisachandra/core/logger";
import { afterAll, describe, expect, it } from "@rbxts/jest-globals";
import { LogLevel } from "@rbxts/log";

const originalConfig = {
	isProduction: loggerConfig.isProduction,
	logLevel: loggerConfig.logLevel,
};

function emit(level: LogLevel): void {
	logOutput.clear();
	const sink = new LogEventSFTOutputSink();
	sink.Emit({
		Level: level,
		SourceContext: "config",
		Template: "hello",
		Timestamp: "2024-01-01T00:00:00Z",
	} as never);
}

describe("configureLogger", () => {
	afterAll(() => {
		configureLogger(originalConfig);
	});

	it("should force Information level in production", () => {
		expect.assertions(2);

		configureLogger({ isProduction: true });

		expect(loggerConfig.isProduction).toBe(true);
		expect(loggerConfig.defaultVersion).toBe("0.1.0");
	});

	it("should use the configured level outside production and log every level tag", () => {
		expect.assertions(4);

		configureLogger({ isProduction: false, logLevel: LogLevel.Debugging });
		emit(LogLevel.Debugging);

		expect(logOutput[0]![1].find("[DEBUG]")[0]).never.toBeUndefined();

		configureLogger({ logLevel: LogLevel.Verbose });
		emit(LogLevel.Verbose);

		expect(logOutput[0]![1].find("[VERBOSE]")[0]).never.toBeUndefined();
		expect(loggerConfig.logLevel).toBe(LogLevel.Verbose);
		expect(loggerConfig.isProduction).toBe(false);
	});
});
