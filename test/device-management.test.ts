/*
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 * See THIRD_PARTY_NOTICES.md for upstream components and retained notices.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import type { DeviceInfo, DeviceLoadContext } from "@iobroker/dm-utils";
import type { DeviceManager } from "../src/core/DeviceManager";
import type { RobotCommand } from "../src/domain/types";
import { EcovacsDeviceManagement } from "../src/ioBroker/EcovacsDeviceManagement";
import type { StateProjector } from "../src/ioBroker/StateProjector";

class TestDeviceManagement extends EcovacsDeviceManagement {
  list(): DeviceInfo<string>[] {
    const entries: DeviceInfo<string>[] = [];
    let total = -1;

    const context: DeviceLoadContext<string> = {
      setTotalDevices: (count) => {
        total = count;
      },
      addDevice: (device) => {
        entries.push(device);
      },
    };

    this.loadDevices(context);
    assert.equal(total, entries.length);
    return entries;
  }
}

function createFixture(): {
  management: TestDeviceManagement;
  adapter: EventEmitter;
  objectIds: Map<string, string>;
  executed: Array<{
    robotId: string;
    command: RobotCommand;
  }>;
  setAvailable: (value: boolean) => void;
} {
  const robots = [
    {
      id: "robot-900",
      name: "DEEBOT",
      descriptor: { model: "DEEBOT 900" },
    },
    {
      id: "robot-t30",
      name: "DEEBOT",
      descriptor: { model: "T30 OMNI" },
    },
  ];

  const objectIds = new Map([
    ["robot-900", "DEEBOT"],
    ["robot-t30", "DEEBOT_a1b2c3"],
  ]);

  const executed: Array<{
    robotId: string;
    command: RobotCommand;
  }> = [];

  const adapter = Object.assign(new EventEmitter(), {
    namespace: "ecovacs-deebot2.0",
  });

  const devices = {
    all: () => robots,
    execute: (robotId: string, command: RobotCommand) => {
      if (!robots.some((robot) => robot.id === robotId)) {
        throw new Error("Unknown robot");
      }
      executed.push({ robotId, command });
    },
  };

  const projector = {
    getRobotObjectId: (robotId: string) => objectIds.get(robotId),
  };

  let available = true;

  const management = new TestDeviceManagement(
    adapter as never,
    () => (available ? (devices as unknown as DeviceManager) : null),
    () => projector as unknown as StateProjector,
  );

  return {
    management,
    adapter,
    objectIds,
    executed,
    setAvailable: (value: boolean) => {
      available = value;
    },
  };
}

void test("device manager handles unavailable robot management", () => {
  const fixture = createFixture();
  fixture.setAvailable(false);

  assert.deepEqual(fixture.management.list(), []);
  assert.equal(fixture.adapter.listenerCount("message"), 1);
});

void test("device manager distinguishes robots with identical names", () => {
  const { management } = createFixture();
  const devices = management.list();

  assert.equal(devices.length, 2);
  assert.equal(devices[0].name, devices[1].name);
  assert.notEqual(devices[0].id, devices[1].id);
  assert.equal(devices[0].manufacturer, "Ecovacs");
  assert.equal(devices[0].model, "DEEBOT 900");
  assert.equal(devices[1].model, "T30 OMNI");

  for (const [index, objectId] of ["DEEBOT", "DEEBOT_a1b2c3"].entries()) {
    const base = `ecovacs-deebot2.0.devices.${objectId}.info`;

    assert.deepEqual(devices[index].icon, {
      stateId: `${base}.device.deviceImageURL`,
    });

    assert.deepEqual(devices[index].status, {
      connection: {
        stateId: `${base}.connection`,
        mapping: {
          true: "connected",
          false: "disconnected",
        },
      },
      battery: {
        stateId: `${base}.battery`,
      },
    });
  }
});

void test("device manager skips robots without allocated object IDs", () => {
  const { management, objectIds } = createFixture();

  objectIds.delete("robot-t30");

  const devices = management.list();
  assert.equal(devices.length, 1);
  assert.equal(devices[0].id, "robot-900");
});

void test("device manager forwards all five robot commands", async () => {
  const { management, executed } = createFixture();
  const device = management.list()[1];
  const actions = device.actions ?? [];

  const expected = ["cleanAll", "pause", "resume", "stop", "charge"];

  assert.deepEqual(
    actions.map((action) => action.id),
    expected,
  );

  for (const action of actions) {
    assert.ok("handler" in action && action.handler);
    assert.deepEqual(await action.handler(device.id, {} as never), {
      refresh: "none",
    });
  }

  assert.deepEqual(
    executed,
    expected.map((type) => ({
      robotId: "robot-t30",
      command: { type },
    })),
  );
});

void test("device manager rejects unavailable and unknown robots", () => {
  const fixture = createFixture();
  const action = fixture.management.list()[0].actions?.[0];

  assert.ok(action && "handler" in action && action.handler);
  const handler = action.handler;

  assert.throws(() => handler("unknown", {} as never), /Unknown robot/);

  fixture.setAvailable(false);

  assert.throws(
    () => handler("robot-900", {} as never),
    /Robot management is not available/,
  );

  assert.deepEqual(fixture.executed, []);
});

void test("device manager actions provide all eleven translations", () => {
  const { management } = createFixture();

  const languages = [
    "en",
    "de",
    "ru",
    "pt",
    "nl",
    "fr",
    "it",
    "es",
    "pl",
    "uk",
    "zh-cn",
  ];

  for (const device of management.list()) {
    assert.equal(device.actions?.length, 5);

    for (const action of device.actions ?? []) {
      assert.ok(action.description);
      assert.equal(typeof action.description, "object");

      const translations = action.description as Record<string, string>;

      assert.deepEqual(Object.keys(translations).sort(), [...languages].sort());

      for (const language of languages) {
        assert.ok(translations[language]?.trim());
      }
    }
  }
});
