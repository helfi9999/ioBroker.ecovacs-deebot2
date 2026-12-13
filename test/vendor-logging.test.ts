/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { join } from "node:path";

const ecovacsRequire = createRequire(
  join(__dirname, "../../vendor/ecovacs-deebot/package.json"),
);

const debugFunctions = [
  "envLog",
  "envLogCommand",
  "envLogError",
  "envLogFwBuryPoint",
  "envLogHeader",
  "envLogInfo",
  "envLogMqtt",
  "envLogNotice",
  "envLogPayload",
  "envLogRaw",
  "envLogResult",
  "envLogSuccess",
  "envLogWarn",
];

void test("legacy vendor logging interfaces remain available", () => {
  const tools = ecovacsRequire("./library/tools");

  for (const name of [
    ...debugFunctions,
    "logError",
    "logEvent",
    "logInfo",
    "logWarn",
  ]) {
    assert.equal(typeof tools[name], "function", name);
  }
});

void test("legacy vendor debug logging remains silent in development mode", (t) => {
  const tools = ecovacsRequire("./library/tools");
  const previous = process.env.NODE_ENV;

  const log = t.mock.method(console, "log", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const error = t.mock.method(console, "error", () => {});

  try {
    for (const mode of ["development", "dev", "production"]) {
      process.env.NODE_ENV = mode;

      for (const name of debugFunctions) {
        tools[name]("synthetic-test-message", {
          payload: "synthetic-test-data",
        });
      }
    }

    assert.equal(log.mock.callCount(), 0);
    assert.equal(warn.mock.callCount(), 0);
    assert.equal(error.mock.callCount(), 0);
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
});

void test("MQTT JSON processes robot messages without logging raw payloads", async (t) => {
  const Protocol = ecovacsRequire("./library/950type/ecovacsMQTT_JSON");
  const protocol = Object.create(Protocol.prototype);

  const payload = { enabled: 1 };
  const events: Array<[string, unknown]> = [];
  let received: unknown;

  protocol.vacBot = {
    advancedMode: true,
    handleAdvancedMode: (value: unknown) => {
      received = value;
    },
  };

  protocol.emit = (event: string, value: unknown) => {
    events.push([event, value]);
    return true;
  };

  protocol.emitMessage = (event: string, value: unknown) => {
    events.push([event, value]);
  };

  const log = t.mock.method(console, "log", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const error = t.mock.method(console, "error", () => {});

  await protocol.handleMessagePayload("AdvancedMode", payload);

  assert.deepEqual(received, payload);
  assert.ok(
    events.some(([event, value]) => event === "AdvancedMode" && value === true),
  );

  assert.equal(log.mock.callCount(), 0);
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(error.mock.callCount(), 0);
});

void test("regular vendor logging remains available without colored output", (t) => {
  const tools = ecovacsRequire("./library/tools");

  const log = t.mock.method(console, "log", () => {});

  tools.logInfo("test-info");
  tools.logWarn("test-warning");
  tools.logError("test-error");
  tools.logEvent("test-event", { value: 42 });

  assert.deepEqual(
    log.mock.calls.map((call) => call.arguments),
    [
      ["info", "test-info"],
      ["warn", "test-warning"],
      ["error", "test-error"],
      ["event", "test-event", { value: 42 }],
    ],
  );

  tools.logInfo("");
  tools.logWarn("");
  tools.logError("");

  assert.equal(log.mock.callCount(), 4);
});
