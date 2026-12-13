/*
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 * See THIRD_PARTY_NOTICES.md for upstream components and retained notices.
 */

import assert from "node:assert/strict";
import test from "node:test";
import {
  RiskChallengeRequiredError,
  SessionManager,
  VerificationRequiredError,
} from "../src/auth/SessionManager";
import { storeRiskChallenge } from "../src/auth/StoredSession";
import { DeviceManager } from "../src/core/DeviceManager";
import type {
  CloudCredentials,
  CloudSession,
  CloudSessionFactory,
  RobotCommand,
  RobotDescriptor,
  RobotTransport,
} from "../src/domain/types";
import { EventBus } from "../src/events/EventBus";
import { RoomManager } from "../src/rooms/RoomManager";

const logger = { debug() {}, info() {}, warn() {}, error() {} };

class FakeTransport implements RobotTransport {
  connected = false;
  mapRequests = 0;
  commands: RobotCommand[] = [];
  connect(): Promise<void> {
    this.connected = true;
    return Promise.resolve();
  }
  disconnect(): Promise<void> {
    this.connected = false;
    return Promise.resolve();
  }
  requestMap(): void {
    this.mapRequests += 1;
  }
  execute(command: RobotCommand): void {
    this.commands.push(command);
  }
  deviceImageUrl(): string {
    return "https://api-app.example/device-image";
  }
}

class FakeSession implements CloudSession {
  transports = new Map<string, FakeTransport>();
  async login(
    _account?: string,
    _password?: string,
    _code?: string,
    _credentials?: CloudCredentials,
    _riskChallenge?: {
      riskTicket: string;
      verifyId: string;
    },
  ): Promise<void> {}
  async refreshAuthentication(
    _account: string,
    _password: string,
  ): Promise<void> {}
  listRobots(): Promise<RobotDescriptor[]> {
    return Promise.resolve([]);
  }
  createTransport(robot: RobotDescriptor): RobotTransport {
    const transport = new FakeTransport();
    this.transports.set(robot.id, transport);
    return transport;
  }
  async close(): Promise<void> {}
}

void test("verification code bypasses an expired cached token", async () => {
  let cached: unknown = "unseen";
  let renewed = false;
  const session = new FakeSession();
  session.login = (_account, _password, _code, credentials): Promise<void> => {
    cached = credentials;
    return Promise.resolve();
  };
  session.refreshAuthentication = (): Promise<void> => {
    renewed = true;
    return Promise.resolve();
  };
  const manager = new SessionManager({ create: () => session }, logger);
  const config = {
    username: "person@example.org",
    password: "secret",
    country: "de",
    continent: "eu",
    deviceId: "A1B2C3D4",
    authUserId: "old-user",
    authToken: "expired",
    verificationCode: "123456",
  };
  await manager.login(config);
  assert.equal(cached, undefined);
  await manager.refreshAuthentication(config);
  assert.equal(renewed, true);
});

const robot = (id: string): RobotDescriptor => ({
  id,
  name: id,
  model: "test",
  deviceClass: "test",
  raw: {},
});

void test("DeviceManager adds, retains and removes robots independently", async () => {
  const cloud = new FakeSession();
  const events = new EventBus();
  const manager = new DeviceManager(cloud, events);
  assert.deepEqual(await manager.reconcile([robot("sky"), robot("luna")]), {
    added: ["sky", "luna"],
    removed: [],
    retained: [],
  });
  assert.equal(manager.size, 2);
  assert.equal(cloud.transports.get("sky")?.connected, true);
  assert.equal(cloud.transports.get("luna")?.mapRequests, 1);

  assert.deepEqual(await manager.reconcile([robot("luna")]), {
    added: [],
    removed: ["sky"],
    retained: ["luna"],
  });
  assert.equal(manager.size, 1);
  assert.equal(cloud.transports.get("sky")?.connected, false);
  assert.equal(cloud.transports.get("luna")?.mapRequests, 2);
});

void test("DeviceManager sends room-cleaning and control commands to the selected robot", async () => {
  const cloud = new FakeSession();
  const manager = new DeviceManager(cloud, new EventBus());
  await manager.reconcile([robot("sky"), robot("luna")]);
  manager.execute("sky", {
    type: "cleanRooms",
    roomIds: ["1", "4"],
    repetitions: 2,
  });
  manager.execute("sky", {
    type: "cleanCustomArea",
    coordinates: "10,20,80,90",
    repetitions: 1,
  });
  manager.execute("sky", { type: "pause" });
  manager.execute("sky", {
    type: "setSetting",
    setting: "cleanSpeed",
    value: 3,
  });
  assert.deepEqual(cloud.transports.get("sky")?.commands, [
    { type: "cleanRooms", roomIds: ["1", "4"], repetitions: 2 },
    { type: "cleanCustomArea", coordinates: "10,20,80,90", repetitions: 1 },
    { type: "pause" },
    { type: "setSetting", setting: "cleanSpeed", value: 3 },
  ]);
  assert.deepEqual(cloud.transports.get("luna")?.commands, []);
});

void test("DeviceManager publishes the Ecovacs device image URL after connecting", async () => {
  const cloud = new FakeSession();
  const events = new EventBus();
  let image: { robotId: string; url: string } | undefined;
  events.on("robot:deviceImage", (value) => {
    image = value;
  });
  const manager = new DeviceManager(cloud, events);
  await manager.reconcile([robot("sky")]);
  assert.deepEqual(image, {
    robotId: "sky",
    url: "https://api-app.example/device-image",
  });
});

void test("RoomManager preserves custom names and manages groups", () => {
  const manager = new RoomManager(new EventBus());
  manager.sync("luna", [
    {
      id: "2",
      ecovacsName: "C",
      polygon: [
        { x: 0, y: 0 },
        { x: 2, y: 2 },
      ],
    },
    {
      id: "3",
      ecovacsName: "D",
      polygon: [
        { x: 2, y: 2 },
        { x: 4, y: 4 },
      ],
    },
  ]);
  manager.rename("luna", "2", "Kinderzimmer links");
  const group = manager.merge("luna", ["2", "3"], "Kinderzimmer");
  assert.equal(group.id, "2,3");
  assert.deepEqual(
    manager.getRooms("luna").map((room) => room.groupId),
    ["2,3", "2,3"],
  );

  manager.sync("luna", [
    { id: "2", ecovacsName: "C neu", polygon: [{ x: 0, y: 0 }] },
    { id: "3", ecovacsName: "D neu", polygon: [{ x: 4, y: 4 }] },
  ]);
  assert.equal(manager.getRooms("luna")[0].displayName, "Kinderzimmer");
});

void test("RoomManager keeps identical room IDs on different floor scopes independent", () => {
  const manager = new RoomManager(new EventBus());
  manager.sync("robot:ground", [
    { id: "1", ecovacsName: "Küche", polygon: [] },
  ]);
  manager.sync("robot:upper", [
    { id: "1", ecovacsName: "Schlafzimmer", polygon: [] },
  ]);
  manager.rename("robot:ground", "1", "Küche unten");
  assert.equal(manager.getRooms("robot:ground")[0]?.displayName, "Küche unten");
  assert.equal(manager.getRooms("robot:upper")[0]?.displayName, "Schlafzimmer");
});

void test("SessionManager forwards enabled map diagnostics", async () => {
  for (const enabled of [undefined, false, true]) {
    const cloud = new FakeSession();
    const factory: CloudSessionFactory = {
      create: (options) => {
        assert.equal(
          options.mapDiagnosticsEnabled,
          enabled === true ? true : undefined,
        );
        return cloud;
      },
    };
    const manager = new SessionManager(factory, logger);

    await manager.login({
      username: "user@example.org",
      password: "secret",
      country: "de",
      continent: "eu",
      deviceId: "stable",
      ...(enabled === undefined ? {} : { mapDiagnosticsEnabled: enabled }),
    });

    assert.equal(manager.current, cloud);
    await manager.close();
  }
});

void test("SessionManager coalesces concurrent login attempts", async () => {
  let logins = 0;
  const cloud = new FakeSession();
  cloud.login = async () => {
    logins += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const factory: CloudSessionFactory = { create: () => cloud };
  const manager = new SessionManager(factory, logger);
  const config = {
    username: "user@example.org",
    password: "secret",
    country: "de",
    continent: "eu",
    deviceId: "stable",
  };
  await Promise.all([
    manager.login(config),
    manager.login(config),
    manager.login(config),
  ]);
  assert.equal(logins, 1);
});

void test("SessionManager exposes Ecovacs 1013 as a verification error", async () => {
  const cloud = new FakeSession();
  cloud.login = (): Promise<void> => {
    const error = new Error("API failure 1013");
    return Promise.reject(error);
  };
  const manager = new SessionManager({ create: () => cloud }, logger);
  await assert.rejects(
    manager.login({
      username: "u",
      password: "p",
      country: "de",
      continent: "eu",
      deviceId: "stable",
    }),
    VerificationRequiredError,
  );
});

void test("SessionManager forwards API-v2 risk challenge", async () => {
  let receivedCode: string | undefined;
  let receivedCached: unknown = "not called";
  let receivedRisk: unknown = "not called";

  const session = new FakeSession();

  session.login = (
    _account,
    _password,
    code,
    cached,
    riskChallenge,
  ): Promise<void> => {
    receivedCode = code;
    receivedCached = cached;
    receivedRisk = riskChallenge;
    return Promise.resolve();
  };

  const manager = new SessionManager({ create: () => session }, logger);

  await manager.login({
    username: "user@example.org",
    password: "test-password",
    country: "de",
    continent: "eu",
    deviceId: "A1B2C3D4",
    verificationCode: " 123456 ",
    riskTicket: " test-risk-ticket ",
    verifyId: " test-verify-id ",
    authUserId: "expired-user",
    authToken: "expired-token",
  });

  assert.equal(receivedCode, "123456");
  assert.equal(receivedCached, undefined);
  assert.deepEqual(receivedRisk, {
    riskTicket: "test-risk-ticket",
    verifyId: "test-verify-id",
  });
});

void test("risk challenge does not expose sensitive data in errors", () => {
  const riskTicket = "sensitive-risk-ticket-123";
  const verifyId = "sensitive-verify-id-456";

  const error = new RiskChallengeRequiredError(riskTicket, verifyId);

  assert.equal(error.riskTicket, riskTicket);
  assert.equal(error.verifyId, verifyId);
  assert.ok(error instanceof VerificationRequiredError);

  for (const publicText of [error.message, error.stack ?? "", String(error)]) {
    assert.ok(!publicText.includes(riskTicket));
    assert.ok(!publicText.includes(verifyId));
  }
});

void test("SessionManager preserves API-v2 risk challenge errors", async () => {
  const challenge = new RiskChallengeRequiredError(
    "secret-risk-ticket",
    "secret-verify-id",
  );

  const session = new FakeSession();
  session.login = (): Promise<void> => Promise.reject(challenge);

  const manager = new SessionManager({ create: () => session }, logger);

  await assert.rejects(
    manager.login({
      username: "user@example.org",
      password: "test-password",
      country: "de",
      continent: "eu",
      deviceId: "A1B2C3D4",
    }),
    (error: unknown) => {
      assert.equal(error, challenge);
      assert.ok(error instanceof RiskChallengeRequiredError);
      assert.equal(error.riskTicket, "secret-risk-ticket");
      assert.equal(error.verifyId, "secret-verify-id");
      assert.ok(!error.message.includes(error.riskTicket));
      assert.ok(!error.message.includes(error.verifyId));
      return true;
    },
  );
});

void test("SessionManager forwards incomplete risk challenges", async () => {
  const cases = [
    { riskTicket: "test-ticket", verifyId: "" },
    { riskTicket: "", verifyId: "test-verify-id" },
  ];

  for (const riskChallenge of cases) {
    let receivedRisk: unknown;

    const session = new FakeSession();

    session.login = (
      _account,
      _password,
      _code,
      _cached,
      risk,
    ): Promise<void> => {
      receivedRisk = risk;
      return Promise.resolve();
    };

    const manager = new SessionManager({ create: () => session }, logger);

    await manager.login({
      username: "user@example.org",
      password: "test-password",
      country: "de",
      continent: "eu",
      deviceId: "A1B2C3D4",
      verificationCode: "123456",
      ...riskChallenge,
    });

    assert.deepEqual(receivedRisk, riskChallenge);
  }
});

void test("SessionManager ignores cached tokens during pending risk verification", async () => {
  let receivedCached: unknown = "not called";
  let receivedRisk: unknown = "not called";

  const session = new FakeSession();

  session.login = (_account, _password, _code, cached, risk): Promise<void> => {
    receivedCached = cached;
    receivedRisk = risk;
    return Promise.resolve();
  };

  const manager = new SessionManager({ create: () => session }, logger);

  await manager.login({
    username: "user@example.org",
    password: "test-password",
    country: "de",
    continent: "eu",
    deviceId: "A1B2C3D4",
    authUserId: "expired-user",
    authToken: "expired-token",
    riskTicket: "pending-risk-ticket",
    verifyId: "pending-verify-id",
  });

  assert.equal(receivedCached, undefined);
  assert.deepEqual(receivedRisk, {
    riskTicket: "pending-risk-ticket",
    verifyId: "pending-verify-id",
  });
});

void test("stored risk challenge survives restart and bypasses expired token", async () => {
  const encrypt = (value: string): string =>
    Buffer.from(value, "utf8").toString("base64");

  const decrypt = (value: string): string =>
    Buffer.from(value, "base64").toString("utf8");

  const stored = storeRiskChallenge(
    {
      authUserId: "expired-user",
      authToken: "expired-token",
      verificationCode: "",
    },
    "pending-risk-ticket",
    "pending-verify-id",
    encrypt,
  );

  const reloaded = JSON.parse(JSON.stringify(stored)) as Record<string, string>;

  assert.notEqual(reloaded.riskTicket, "pending-risk-ticket");
  assert.notEqual(reloaded.verifyId, "pending-verify-id");

  let receivedCached: unknown = "not called";
  let receivedRisk: unknown = "not called";

  const session = new FakeSession();

  session.login = (_account, _password, _code, cached, risk): Promise<void> => {
    receivedCached = cached;
    receivedRisk = risk;
    return Promise.resolve();
  };

  const manager = new SessionManager({ create: () => session }, logger);

  await manager.login({
    username: "user@example.org",
    password: "test-password",
    country: "de",
    continent: "eu",
    deviceId: "A1B2C3D4",
    authUserId: reloaded.authUserId,
    authToken: reloaded.authToken,
    verificationCode: "",
    riskTicket: decrypt(reloaded.riskTicket),
    verifyId: decrypt(reloaded.verifyId),
  });

  assert.equal(receivedCached, undefined);
  assert.deepEqual(receivedRisk, {
    riskTicket: "pending-risk-ticket",
    verifyId: "pending-verify-id",
  });
});
