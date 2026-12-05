/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { RiskChallengeRequiredError } from "../src/auth/SessionManager";

void test("adapter persists HIGH_RISK during authentication renewal", async () => {
  const states: Array<[string, unknown]> = [];
  const messages: string[] = [];
  const writes: Array<{ id: string; object: Record<string, unknown> }> = [];

  class MockAdapter {
    namespace = "ecovacs-deebot2.0";
    config = {
      username: "test@example.org",
      password: "dummy-password",
      deviceId: "test-device",
      authUserId: "expired-user",
      authToken: "expired-token",
      verificationCode: "",
      riskTicket: "",
      verifyId: "",
    };
    log = {
      debug: (message: string): void => {
        messages.push(message);
      },
      info: (message: string): void => {
        messages.push(message);
      },
      warn: (message: string): void => {
        messages.push(message);
      },
      error: (message: string): void => {
        messages.push(message);
      },
    };

    on(): void {}

    setStateAsync(id: string, value: unknown): Promise<void> {
      states.push([id, value]);
      return Promise.resolve();
    }

    getForeignObjectAsync(): Promise<Record<string, unknown>> {
      return Promise.resolve({ type: "instance", native: { ...this.config } });
    }

    setForeignObjectAsync(
      id: string,
      object: Record<string, unknown>,
    ): Promise<void> {
      writes.push({ id, object });
      return Promise.resolve();
    }

    encrypt(value: string): string {
      return `ENCRYPTED:${value}`;
    }
  }

  const modulePath = path.resolve(__dirname, "../src/main.js");
  const source = readFileSync(modulePath, "utf8");
  assert.ok(source.includes("persistRiskChallenge"));

  const loader = Module as typeof Module & {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = loader._load;
  let factory: (options: object) => MockAdapter;

  try {
    loader._load = function (
      request: string,
      parent: unknown,
      isMain: boolean,
    ): unknown {
      if (request === "@iobroker/adapter-core") {
        return { Adapter: MockAdapter };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    delete require.cache[require.resolve(modulePath)];
    // Controlled CommonJS import with the ioBroker controller mocked.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    factory = require(modulePath) as (options: object) => MockAdapter;
  } finally {
    loader._load = originalLoad;
  }

  const adapter = factory({});
  const internals = adapter as MockAdapter & {
    devices: unknown;
    session: unknown;
    refreshDevices: () => Promise<boolean>;
  };

  let renewals = 0;
  internals.devices = {
    reconcile: (): Promise<never> =>
      Promise.reject(new Error("Unexpected reconcile")),
  };
  internals.session = {
    getDevices: (): Promise<never> =>
      Promise.reject(new Error("Failure code 1004 (auth error)")),
    refreshAuthentication: (): Promise<never> => {
      renewals++;
      return Promise.reject(
        new RiskChallengeRequiredError("test-risk-ticket", "test-verify-id"),
      );
    },
  };

  assert.equal(await internals.refreshDevices(), false);
  assert.equal(renewals, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, "system.adapter.ecovacs-deebot2.0");

  const native = writes[0].object.native as Record<string, unknown>;
  assert.equal(native.riskTicket, "ENCRYPTED:test-risk-ticket");
  assert.equal(native.verifyId, "ENCRYPTED:test-verify-id");
  assert.equal(native.verificationCode, "");
  assert.equal(native.authToken, "expired-token");

  assert.ok(
    states.some(
      ([id, value]) => id === "auth.status" && value === "verificationRequired",
    ),
  );

  const logs = messages.join("\\n");
  assert.ok(!logs.includes("test-risk-ticket"));
  assert.ok(!logs.includes("test-verify-id"));

  assert.equal(await internals.refreshDevices(), false);
  assert.equal(renewals, 1);
});

void test("adapter resets verification before starting cloud authentication", async () => {
  const states: Array<[string, unknown]> = [];
  const writes: Array<{ id: string; object: Record<string, unknown> }> = [];
  const messages: string[] = [];

  class MockAdapter {
    namespace = "ecovacs-deebot2.0";
    config = {
      username: "test@example.org",
      password: "encrypted-password",
      country: "de",
      continent: "eu",
      deviceId: "stable-device",
      pollIntervalSeconds: 60,
      roomNames: [{ roomId: "living-room", name: "Wohnzimmer" }],
      authUserId: "old-user",
      authToken: "old-token",
      verificationCode: "old-code",
      riskTicket: "old-risk-ticket",
      verifyId: "old-verify-id",
      restartVerification: true,
    };
    log = {
      debug: (message: string): void => {
        messages.push(message);
      },
      info: (message: string): void => {
        messages.push(message);
      },
      warn: (message: string): void => {
        messages.push(message);
      },
      error: (message: string): void => {
        messages.push(message);
      },
    };

    on(): void {}

    extendObjectAsync(): Promise<void> {
      return Promise.resolve();
    }

    setStateAsync(id: string, value: unknown): Promise<void> {
      states.push([id, value]);
      return Promise.resolve();
    }

    getForeignObjectAsync(): Promise<Record<string, unknown>> {
      return Promise.resolve({
        type: "instance",
        native: { ...this.config },
      });
    }

    setForeignObjectAsync(
      id: string,
      object: Record<string, unknown>,
    ): Promise<void> {
      writes.push({ id, object });
      return Promise.resolve();
    }
  }

  const modulePath = path.resolve(__dirname, "../src/main.js");
  const loader = Module as typeof Module & {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = loader._load;
  let factory: (options: object) => MockAdapter;

  try {
    loader._load = function (
      request: string,
      parent: unknown,
      isMain: boolean,
    ): unknown {
      if (request === "@iobroker/adapter-core") {
        return { Adapter: MockAdapter };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    delete require.cache[require.resolve(modulePath)];
    // Controlled CommonJS import with the ioBroker controller mocked.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    factory = require(modulePath) as (options: object) => MockAdapter;
  } finally {
    loader._load = originalLoad;
  }

  const adapter = factory({});
  const internals = adapter as MockAdapter & {
    session: {
      login: () => Promise<void>;
    };
    onReady: () => Promise<void>;
  };

  let loginCalls = 0;
  internals.session = {
    login: (): Promise<void> => {
      loginCalls++;
      return Promise.resolve();
    },
  };

  await internals.onReady();

  assert.equal(loginCalls, 0);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, "system.adapter.ecovacs-deebot2.0");

  const native = writes[0].object.native as Record<string, unknown>;

  for (const key of [
    "authUserId",
    "authToken",
    "verificationCode",
    "riskTicket",
    "verifyId",
  ]) {
    assert.equal(native[key], "");
  }

  assert.equal(native.restartVerification, false);
  assert.equal(native.username, "test@example.org");
  assert.equal(native.password, "encrypted-password");
  assert.equal(native.deviceId, "stable-device");
  assert.equal(native.pollIntervalSeconds, 60);
  assert.deepEqual(native.roomNames, [
    { roomId: "living-room", name: "Wohnzimmer" },
  ]);

  assert.equal(adapter.config.restartVerification, false);
  assert.equal(adapter.config.authToken, "");
  assert.equal(adapter.config.riskTicket, "");
  assert.equal(adapter.config.verifyId, "");

  assert.ok(
    states.some(([id, value]) => id === "auth.status" && value === "loggedOut"),
  );

  const logs = messages.join("\\n");
  assert.ok(!logs.includes("old-token"));
  assert.ok(!logs.includes("old-risk-ticket"));
  assert.ok(!logs.includes("old-verify-id"));
});
