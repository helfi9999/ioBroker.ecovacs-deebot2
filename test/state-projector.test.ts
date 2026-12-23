/*
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 * See THIRD_PARTY_NOTICES.md for upstream components and retained notices.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { EventBus } from "../src/events/EventBus";
import {
  resolveEcovacsModelName,
  VacBotTransport,
} from "../src/ecovacs/EcovacsCloudSession";
import {
  StateProjector,
  toDeviceObjectId,
} from "../src/ioBroker/StateProjector";
import { testTimerService } from "./TimerService";

void test("robot creation creates the devices parent channel first", async () => {
  const created: Array<{
    id: string;
    type: string;
    common?: {
      type?: string;
      role?: string;
      read?: boolean;
      write?: boolean;
    };
  }> = [];

  const adapter = {
    namespace: "ecovacs-deebot2.0",
    config: {},
    getForeignObjectsAsync: () => Promise.resolve({}),
    getObjectAsync: () => Promise.resolve(null),
    getStateAsync: () => Promise.resolve(null),
    setStateAsync: () => Promise.resolve(),
    extendObjectAsync: (
      id: string,
      object: {
        type: string;
        common?: {
          type?: string;
          role?: string;
          read?: boolean;
          write?: boolean;
        };
      },
    ) => {
      created.push({ id, type: object.type, common: object.common });
      return Promise.resolve();
    },
  };

  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    createRobot(robot: unknown): Promise<void>;
  };

  internal.robotObjectIds.set("robot-test", "TestRobot");

  await internal.createRobot({
    id: "robot-test",
    name: "TestRobot",
    model: "test",
    modelCode: "test",
    deviceClass: "test",
    raw: {},
  });

  const parentIndex = created.findIndex((entry) => entry.id === "devices");
  const deviceIndex = created.findIndex(
    (entry) => entry.id === "devices.TestRobot",
  );

  assert.ok(parentIndex >= 0, "devices channel must exist");
  assert.ok(deviceIndex > parentIndex, "device must follow parent channel");
  assert.equal(created[parentIndex].type, "folder");
  assert.equal(created[deviceIndex].type, "device");

  const connection = created.find(
    (entry) => entry.id === "devices.TestRobot.info.connection",
  );

  assert.ok(connection, "robot connection state must exist");
  assert.equal(connection.type, "state");
  assert.equal(connection.common?.type, "boolean");
  assert.equal(connection.common?.role, "indicator.reachable");
  assert.equal(connection.common?.read, true);
  assert.equal(connection.common?.write, false);

  const unreachable = created.find(
    (entry) => entry.id === "devices.TestRobot.info.unreachable",
  );

  assert.ok(unreachable, "unreachable state must exist");
  assert.equal(unreachable.type, "state");
  assert.equal(unreachable.common?.type, "boolean");
  assert.equal(unreachable.common?.role, "indicator.maintenance.unreach");
  assert.equal(unreachable.common?.read, true);
  assert.equal(unreachable.common?.write, false);
});

void test("floor selection definitions use compatible ioBroker roles", async () => {
  const objects = new Map<
    string,
    {
      common?: { role?: string; read?: boolean; write?: boolean };
    }
  >();

  const adapter = {
    namespace: "ecovacs-deebot2.0",
    config: {},
    getForeignObjectsAsync: () => Promise.resolve({}),
    getObjectAsync: () => Promise.resolve(null),
    extendObjectAsync: (
      id: string,
      obj: { common?: { role?: string; read?: boolean; write?: boolean } },
    ) => {
      objects.set(id, obj);
      return Promise.resolve();
    },
    getStateAsync: () => Promise.resolve(null),
    setStateAsync: async () => {},
  };

  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    createRobot(robot: unknown): Promise<void>;
  };

  internal.robotObjectIds.set("robot-test", "TestRobot");

  // Full initialization needs additional adapter services.
  // Capture the definitions that are reached before those services.
  await internal.createRobot({
    id: "robot-test",
    name: "TestRobot",
    model: "test",
    modelCode: "test",
    deviceClass: "test",
    raw: {},
  });

  const selected = objects.get("devices.TestRobot.map.multiFloor.selectedId");
  assert.ok(selected, "selectedId must be created");
  assert.equal(selected.common?.role, "text");
  assert.equal(selected.common?.read, true);
  assert.equal(selected.common?.write, true);
});

void test("floor selection switch remains readable and writable", async () => {
  const objects = new Map<
    string,
    {
      common?: { role?: string; read?: boolean; write?: boolean };
    }
  >();

  const adapter = {
    extendObjectAsync: (
      id: string,
      obj: { common?: { role?: string; read?: boolean; write?: boolean } },
    ) => {
      objects.set(id, obj);
      return Promise.resolve();
    },
    getObjectAsync: () => Promise.resolve(null),
    getStateAsync: () => Promise.resolve(null),
    setStateAsync: () => Promise.resolve(),
  };

  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    selectedFloorIds: Map<string, string>;
    floorSnapshots: Map<string, Map<string, unknown>>;
    writeFloorSnapshot(
      robotId: string,
      snapshot: unknown,
      floors: Map<string, unknown>,
    ): Promise<void>;
  };

  internal.robotObjectIds.set("robot-test", "TestRobot");

  // The actual floor object is created by writeFloorSnapshot().
  // Its map rendering requires additional context and is tested separately.
  const snapshot = {
    robotId: "robot-test",
    mapId: "ground",
    revision: 1,
    rooms: [],
    robotPosition: null,
    dockPosition: null,
    svg: "",
    updatedAt: new Date().toISOString(),
    isCurrentMap: true,
  };
  const floors = new Map([["ground", snapshot]]);
  internal.floorSnapshots.set("robot-test", floors);

  await internal.writeFloorSnapshot("robot-test", snapshot, floors);

  const selected = objects.get("devices.TestRobot.map.floors.ground.select");
  assert.ok(selected, "floor selection must exist");
  assert.equal(selected.common?.role, "switch");
  assert.equal(selected.common?.read, true);
  assert.equal(selected.common?.write, true);
});

void test("robot names become readable and valid ioBroker object IDs", () => {
  assert.equal(toDeviceObjectId("Sky"), "Sky");
  assert.equal(toDeviceObjectId("Luna"), "Luna");
  assert.equal(toDeviceObjectId("Sauger Küche"), "Sauger_Kuche");
  assert.equal(toDeviceObjectId("  Obergeschoss / Bad  "), "Obergeschoss_Bad");
  assert.equal(toDeviceObjectId("***"), "Robot");
});

void test("installed mops and generic station washing cannot turn vacuuming into mopping", async () => {
  let mode: unknown = 1;
  const adapter = {
    getStateAsync: (): Promise<{ val: unknown }> =>
      Promise.resolve({ val: mode }),
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    moppingActive: Map<string, boolean>;
    sequentialCleaningPhase: Map<string, string>;
    cleaningActivity(id: string): Promise<string>;
    handleRobotStatus(
      id: string,
      status: string,
      source: string,
    ): Promise<void>;
    updateRobotStatus(id: string, status: string): Promise<void>;
  };
  internal.robotObjectIds.set("robot", "Chepetto");
  internal.moppingActive.set("robot", true);
  const reports: string[] = [];
  internal.updateRobotStatus = (_id, status): Promise<void> => {
    reports.push(status);
    return Promise.resolve();
  };
  assert.equal(await internal.cleaningActivity("robot"), "Saugt");
  await internal.handleRobotStatus("robot", "washing", "station");
  assert.deepEqual(reports, []);
  assert.equal(internal.sequentialCleaningPhase.has("robot"), false);
  mode = undefined;
  assert.equal(await internal.cleaningActivity("robot"), "Reinigt");
});

void test("ending a run clears marked rooms and the room command selection", async () => {
  const states = new Map<string, unknown>([
    ["devices.Sky.rooms.3.selected", true],
    ["devices.Sky.control.roomIds", '["3"]'],
  ]);
  const adapter = {
    getStateAsync: (id: string) => Promise.resolve({ val: states.get(id) }),
    setStateAsync: (id: string, value: unknown): Promise<void> => {
      states.set(id, value);
      return Promise.resolve();
    },
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    latestSnapshots: Map<string, unknown>;
    clearSelectedRooms(id: string): Promise<void>;
    writeSnapshot(id: string, snapshot: unknown): Promise<void>;
  };
  internal.robotObjectIds.set("robot", "Sky");
  internal.latestSnapshots.set("robot", { rooms: [{ id: "3" }] });
  internal.writeSnapshot = async () => {};
  await internal.clearSelectedRooms("robot");
  assert.equal(states.get("devices.Sky.rooms.3.selected"), false);
  assert.equal(states.get("devices.Sky.control.roomIds"), "[]");
});

void test("starting a room directly marks it on the map and updates roomIds", async () => {
  const states = new Map<string, unknown>();
  const adapter = {
    namespace: "ecovacs-deebot2.0",
    getStateAsync: (id: string) => Promise.resolve({ val: states.get(id) }),
    setStateAsync: (id: string, value: unknown): Promise<void> => {
      states.set(id, value);
      return Promise.resolve();
    },
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    latestSnapshots: Map<string, unknown>;
    handleStateChange(id: string, state: unknown): Promise<void>;
    writeSnapshot(id: string, snapshot: unknown): Promise<void>;
    executeCommand(
      id: string,
      objectId: string,
      command: unknown,
    ): Promise<boolean>;
  };
  internal.robotObjectIds.set("robot", "Sky");
  internal.latestSnapshots.set("robot", {
    mapId: "ground",
    isCurrentMap: true,
    rooms: [{ id: "3" }, { id: "4" }],
  });
  let redraw = false;
  let command: unknown;
  internal.writeSnapshot = (): Promise<void> => {
    redraw = true;
    return Promise.resolve();
  };
  internal.executeCommand = (_id, _objectId, value): Promise<boolean> => {
    command = value;
    return Promise.resolve(true);
  };
  await internal.handleStateChange(
    "ecovacs-deebot2.0.devices.Sky.rooms.3.clean",
    { val: true, ack: false },
  );
  assert.equal(states.get("devices.Sky.rooms.3.selected"), true);
  assert.equal(states.get("devices.Sky.rooms.4.selected"), false);
  assert.equal(states.get("devices.Sky.control.roomIds"), '["3"]');
  assert.equal(redraw, true);
  assert.deepEqual(command, {
    type: "cleanRooms",
    roomIds: ["3"],
    repetitions: 1,
  });
});

void test("T30 room cleaning sends the modern spot-area command with the selected ID", async () => {
  const commands: Array<[string, ...unknown[]]> = [];
  const robot = {
    on() {},
    run(command: string, ...args: unknown[]) {
      commands.push([command, ...args]);
    },
    is950type: () => true,
    hasSpotAreaCleaningMode: () => true,
  };
  const transport = new VacBotTransport(robot, undefined, testTimerService);
  transport.execute({ type: "cleanRooms", roomIds: ["3"], repetitions: 1 });
  assert.deepEqual(commands[0], ["SpotArea_V2", "3", 1]);
  await transport.disconnect();
});

void test("a malformed legacy XML message cannot crash the adapter", async () => {
  const protocol = {
    handleMessage(_topic: string, payload: unknown) {
      if (payload === "bad") {
        throw new Error("missing root element");
      }
      if (payload === "other") {
        throw new Error("unrelated failure");
      }
    },
  };
  const robot = {
    on() {},
    run() {},
    is950type: () => false,
    ecovacs: protocol,
  };
  const transport = new VacBotTransport(robot, undefined, testTimerService);
  assert.doesNotThrow(() => protocol.handleMessage("topic", ""));
  assert.doesNotThrow(() => protocol.handleMessage("topic", "bad"));
  assert.throws(
    () => protocol.handleMessage("topic", "other"),
    /unrelated failure/,
  );
  await transport.disconnect();
});

void test("a room command starts tracking before the first cleaning report", async () => {
  const states = new Map<string, unknown>();
  const adapter = {
    setStateAsync: (id: string, value: unknown): Promise<void> => {
      states.set(id, value);
      return Promise.resolve();
    },
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    executeCommand(
      id: string,
      objectId: string,
      command: { type: "cleanRooms"; roomIds: string[]; repetitions: 1 },
    ): Promise<boolean>;
    startLocalCleaningRun(id: string, status: string): Promise<void>;
  };
  let started = "";
  internal.startLocalCleaningRun = (_id, status): Promise<void> => {
    started = status;
    return Promise.resolve();
  };
  assert.equal(
    await internal.executeCommand("robot", "Sky", {
      type: "cleanRooms",
      roomIds: ["3"],
      repetitions: 1,
    }),
    true,
  );
  assert.equal(started, "spot_area");
  assert.deepEqual(
    JSON.parse(String(states.get("devices.Sky.control.lastCommand"))),
    { type: "cleanRooms", roomIds: ["3"], repetitions: 1 },
  );
});

void test("a custom area command starts tracking immediately and only once", async () => {
  const states = new Map<string, unknown>();
  const adapter = {
    setStateAsync: (id: string, value: unknown): Promise<void> => {
      states.set(id, value);
      return Promise.resolve();
    },
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    executeCommand(
      id: string,
      objectId: string,
      command: { type: "cleanCustomArea"; coordinates: string; repetitions: 1 },
    ): Promise<boolean>;
    startLocalCleaningRun(id: string, status: string): Promise<void>;
  };
  const starts: string[] = [];
  internal.startLocalCleaningRun = (_id, status): Promise<void> => {
    starts.push(status);
    return Promise.resolve();
  };

  assert.equal(
    await internal.executeCommand("robot", "Luna", {
      type: "cleanCustomArea",
      coordinates: "10,20,80,90",
      repetitions: 1,
    }),
    true,
  );
  assert.deepEqual(starts, ["custom_area"]);
  assert.deepEqual(
    JSON.parse(String(states.get("devices.Luna.control.lastCommand"))),
    { type: "cleanCustomArea", coordinates: "10,20,80,90", repetitions: 1 },
  );
});

void test("the history records each room crossed on the way back to the station", async () => {
  const states = new Map<string, unknown>([
    ["devices.Sky.history.events", "[]"],
    ["devices.Sky.history.maxEntries", 100],
  ]);
  const adapter = {
    getStateAsync: (id: string) => Promise.resolve({ val: states.get(id) }),
    setStateAsync: (id: string, value: unknown): Promise<void> => {
      states.set(id, value);
      return Promise.resolve();
    },
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    robotReady: Map<string, Promise<void>>;
    updateRobotStatus(id: string, status: string): Promise<void>;
  };
  internal.robotObjectIds.set("robot", "Sky");
  internal.robotReady.set("robot", Promise.resolve());
  await internal.updateRobotStatus("robot", "Durchquert Flur");
  await internal.updateRobotStatus("robot", "Durchquert Esszimmer");
  await internal.updateRobotStatus("robot", "Durchquert Wohnzimmer");
  const events = JSON.parse(
    String(states.get("devices.Sky.history.events")),
  ) as Array<{ event: string }>;
  assert.deepEqual(
    events.map((item) => item.event),
    ["Durchquert Flur", "Durchquert Esszimmer", "Durchquert Wohnzimmer"],
  );
});

void test("history records arrival and cleaning within the same room", async () => {
  const states = new Map<string, unknown>([
    ["devices.Sky.history.events", "[]"],
    ["devices.Sky.history.maxEntries", 100],
  ]);
  const adapter = {
    getStateAsync: (id: string) => Promise.resolve({ val: states.get(id) }),
    setStateAsync: (id: string, value: unknown): Promise<void> => {
      states.set(id, value);
      return Promise.resolve();
    },
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    robotReady: Map<string, Promise<void>>;
    readableStatus(id: string, status: string): Promise<string>;
    updateRobotStatus(id: string, status: string): Promise<void>;
  };
  internal.robotObjectIds.set("robot", "Sky");
  internal.robotReady.set("robot", Promise.resolve());
  let arriving = true;
  internal.readableStatus = (): Promise<string> =>
    Promise.resolve(arriving ? "Fährt zu Küche" : "Saugt: Küche");
  await internal.updateRobotStatus("robot", "spot_area");
  arriving = false;
  await internal.updateRobotStatus("robot", "spot_area");
  const events = JSON.parse(
    String(states.get("devices.Sky.history.events")),
  ) as Array<{ event: string }>;
  assert.deepEqual(
    events.map((item) => item.event),
    ["Fährt zu Küche", "Saugt: Küche"],
  );
});

void test("vacuum-first travel cannot report the whole job as finished", async () => {
  const writes: unknown[] = [];
  const adapter = {
    setStateAsync: (...args: unknown[]): Promise<void> => {
      writes.push(args);
      return Promise.resolve();
    },
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    robotReady: Map<string, Promise<void>>;
    cleaningActive: Set<string>;
    sequentialCleaningPhase: Map<string, "vacuum" | "mop">;
    updateRobotStatus(id: string, status: string): Promise<void>;
  };
  internal.robotObjectIds.set("robot", "Sky");
  internal.robotReady.set("robot", Promise.resolve());
  internal.cleaningActive.add("robot");
  internal.sequentialCleaningPhase.set("robot", "vacuum");
  await internal.updateRobotStatus("robot", "idle");
  assert.deepEqual(writes, []);
});

void test("finishing a cleaning run preserves the last driving trail", async () => {
  const points = [
    { x: 100, y: 200 },
    { x: 150, y: 250 },
  ];
  const projector = new StateProjector(
    {
      setStateAsync: (): Promise<void> => Promise.resolve(),
    } as never,
    new EventBus(),
  );
  const internal = projector as unknown as {
    trails: Map<string, Array<{ x: number; y: number }>>;
    cleaningActive: Set<string>;
    latestSnapshots: Map<string, unknown>;
    clearSelectedRooms(id: string): Promise<void>;
    writeSnapshot(id: string, snapshot: unknown): Promise<void>;
    finishTrail(id: string): Promise<void>;
  };
  internal.trails.set("robot", [...points]);
  internal.cleaningActive.add("robot");
  internal.latestSnapshots.set("robot", { mapId: "floor" });
  internal.clearSelectedRooms = (): Promise<void> => Promise.resolve();

  let displayedTrail: Array<{ x: number; y: number }> | undefined;
  internal.writeSnapshot = (id): Promise<void> => {
    displayedTrail = internal.trails.get(id)?.map((point) => ({ ...point }));
    return Promise.resolve();
  };

  await internal.finishTrail("robot");

  assert.equal(internal.cleaningActive.has("robot"), false);
  assert.deepEqual(internal.trails.get("robot"), points);
  assert.deepEqual(displayedTrail, points);
});

void test("room settings use the floor selected for display", () => {
  const projector = new StateProjector({} as never, new EventBus());
  const internal = projector as unknown as {
    latestSnapshots: Map<string, unknown>;
    floorSnapshots: Map<string, Map<string, unknown>>;
    selectedFloorIds: Map<string, string>;
    displayedSnapshot(id: string): { mapId: string } | undefined;
  };
  internal.latestSnapshots.set("robot", { mapId: "ground" });
  internal.floorSnapshots.set(
    "robot",
    new Map([["upper", { mapId: "upper" }]]),
  );
  internal.selectedFloorIds.set("robot", "upper");
  assert.equal(internal.displayedSnapshot("robot")?.mapId, "upper");
  internal.selectedFloorIds.set("robot", "");
  assert.equal(internal.displayedSnapshot("robot")?.mapId, "ground");
});

void test("the displayed floor map keeps the custom area draggable", async () => {
  const writes = new Map<string, unknown>();
  const adapter = {
    namespace: "ecovacs-deebot2.0",
    config: {},
    getStateAsync: (): Promise<null> => Promise.resolve(null),
    setStateAsync: (id: string, value: unknown): Promise<void> => {
      writes.set(id, value);
      return Promise.resolve();
    },
    extendObjectAsync: async () => {},
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    floorSnapshots: Map<string, Map<string, unknown>>;
    customAreas: Map<string, { active: boolean; values: string }>;
    writeSnapshot(
      id: string,
      snapshot: unknown,
      latest: boolean,
    ): Promise<void>;
  };
  internal.robotObjectIds.set("robot", "Sky");
  const snapshot = {
    robotId: "robot",
    mapId: "ground",
    revision: 1,
    isCurrentMap: true,
    rooms: [
      {
        id: "1",
        ecovacsName: "A",
        displayName: "Zimmer",
        groupId: null,
        polygon: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
        ],
        center: { x: 50, y: 50 },
      },
    ],
    robotPosition: null,
    dockPosition: null,
    svg: "",
    updatedAt: new Date().toISOString(),
  };
  internal.floorSnapshots.set("robot", new Map([["ground", snapshot]]));
  internal.customAreas.set("robot", { active: true, values: "10,20,80,90" });
  await internal.writeSnapshot("robot", snapshot, false);
  const html = String(writes.get("devices.Sky.map.floors.ground.html"));
  assert.match(html, /class="custom-area"/);
  assert.match(
    html,
    /data-state-id="ecovacs-deebot2\.0\.devices\.Sky\.customArea\.values"/,
  );
});

void test("restoring a cached map also restores the saved driving trail", async () => {
  const trail = [
    { x: 10, y: 20 },
    { x: 30, y: 40 },
  ];
  const states = new Map<string, unknown>([
    [
      "devices.Luna.map.snapshot",
      JSON.stringify({
        robotId: "robot",
        mapId: "ground",
        revision: 1,
        rooms: [],
        robotPosition: null,
        dockPosition: null,
        svg: "",
        updatedAt: new Date().toISOString(),
      }),
    ],
    ["devices.Luna.map.trail", JSON.stringify(trail)],
  ]);
  const adapter = {
    namespace: "ecovacs-deebot2.0",
    config: {},
    getStateAsync: (id: string): Promise<{ val: unknown }> =>
      Promise.resolve({ val: states.get(id) }),
    setStateAsync: (id: string, value: unknown): Promise<void> => {
      states.set(id, value);
      return Promise.resolve();
    },
    extendObjectAsync: async () => {},
    log: { debug: () => {}, warn: () => {} },
  };
  const projector = new StateProjector(adapter as never, new EventBus());
  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    trails: Map<string, { x: number; y: number }[]>;
    restoreSnapshot(robotId: string, objectId: string): Promise<void>;
    writeSnapshot(robotId: string, snapshot: unknown): Promise<void>;
  };
  internal.robotObjectIds.set("robot", "Luna");
  internal.writeSnapshot = (robotId, _snapshot): Promise<void> => {
    states.set(
      "devices.Luna.map.trail",
      JSON.stringify(internal.trails.get(robotId) ?? []),
    );
    return Promise.resolve();
  };

  await internal.restoreSnapshot("robot", "Luna");

  assert.deepEqual(internal.trails.get("robot"), trail);
  assert.deepEqual(
    JSON.parse(String(states.get("devices.Luna.map.trail"))),
    trail,
  );
});

void test("invalid saved driving trails do not break map restoration", async () => {
  for (const invalidTrail of ["{invalid-json", '[{"x":"bad","y":20}]']) {
    const states = new Map<string, unknown>([
      [
        "devices.Luna.map.snapshot",
        JSON.stringify({
          robotId: "robot",
          mapId: "ground",
          revision: 1,
          rooms: [],
          robotPosition: null,
          dockPosition: null,
          svg: "",
          updatedAt: new Date().toISOString(),
        }),
      ],
      ["devices.Luna.map.trail", invalidTrail],
    ]);
    const adapter = {
      getStateAsync: (id: string): Promise<{ val: unknown }> =>
        Promise.resolve({ val: states.get(id) }),
      log: { debug: () => {}, warn: () => {} },
    };
    const projector = new StateProjector(adapter as never, new EventBus());
    const internal = projector as unknown as {
      trails: Map<string, { x: number; y: number }[]>;
      restoreSnapshot(robotId: string, objectId: string): Promise<void>;
      writeSnapshot(robotId: string, snapshot: unknown): Promise<void>;
    };
    let mapRestored = false;
    internal.writeSnapshot = (): Promise<void> => {
      mapRestored = true;
      return Promise.resolve();
    };

    await internal.restoreSnapshot("robot", "Luna");

    assert.equal(mapRestored, true);
    assert.equal(internal.trails.has("robot"), false);
  }
});

void test("Ecovacs device classes resolve to readable model names", () => {
  assert.equal(resolveEcovacsModelName("ls1ok3", "DN5G"), "DEEBOT 900 Series");
  assert.equal(
    resolveEcovacsModelName("z4lvk7", "T30_MAX_INT_BLACK"),
    "DEEBOT T30 OMNI",
  );
  assert.equal(
    resolveEcovacsModelName("not-listed", "MODEL-CODE"),
    "MODEL-CODE",
  );
});

void test("charging remains authoritative over periodic idle reports", () => {
  const projector = new StateProjector({} as never, new EventBus());
  const effective = (
    projector as unknown as {
      effectiveRuntimeStatus(
        runtime: { clean: string; charge: string },
        source: "clean",
        cleaning: boolean,
      ): string;
    }
  ).effectiveRuntimeStatus(
    { clean: "idle", charge: "charging" },
    "clean",
    false,
  );
  assert.equal(effective, "charging");
});

void test("a real active cleaning session may still finish", () => {
  const projector = new StateProjector({} as never, new EventBus());
  const effective = (
    projector as unknown as {
      effectiveRuntimeStatus(
        runtime: { clean: string; charge: string },
        source: "clean",
        cleaning: boolean,
      ): string;
    }
  ).effectiveRuntimeStatus(
    { clean: "finished", charge: "charging" },
    "clean",
    true,
  );
  assert.equal(effective, "finished");
});

void test("an active station drying event overrides charging", () => {
  const projector = new StateProjector({} as never, new EventBus());
  const effective = (
    projector as unknown as {
      effectiveRuntimeStatus(
        runtime: { clean: string; charge: string; station: string },
        source: "station",
        cleaning: boolean,
      ): string;
    }
  ).effectiveRuntimeStatus(
    { clean: "idle", charge: "charging", station: "drying" },
    "station",
    false,
  );
  assert.equal(effective, "drying");
});

void test("station drying remains authoritative when charging is polled again", () => {
  const projector = new StateProjector({} as never, new EventBus());
  const effective = (
    projector as unknown as {
      effectiveRuntimeStatus(
        runtime: { clean: string; charge: string; station: string },
        source: "charge",
        cleaning: boolean,
      ): string;
    }
  ).effectiveRuntimeStatus(
    { clean: "idle", charge: "charging", station: "drying" },
    "charge",
    false,
  );
  assert.equal(effective, "drying");
});

void test("room traversal and auto-empty reports have stable internal classes", () => {
  const projector = new StateProjector({} as never, new EventBus());
  const classify = (
    projector as unknown as { classifyStatus(status: string): string }
  ).classifyStatus.bind(projector);
  assert.equal(classify("Durchquert Flur"), "traversing");
  assert.equal(classify("Fährt zu Badezimmer"), "navigating");
  assert.equal(classify("auto_empty"), "emptying");
  assert.equal(classify("Saugt: Badezimmer"), "cleaning");
});

void test("upstream fire-and-forget MQTT disconnect rejection is handled and closes the socket", async () => {
  const warnings: string[] = [];
  const receiver: unknown[] = [];
  const forced: boolean[] = [];
  const protocol = {
    client: {
      end(force?: boolean) {
        forced.push(force === true);
      },
    },
    disconnect(): Promise<never> {
      receiver.push(this);
      // The upstream library can reject with false; this test must reproduce it.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject(false);
    },
  };
  const robot = { on() {}, run() {}, ecovacs: protocol };
  const transport = new VacBotTransport(
    robot,
    (message) => warnings.push(message),
    testTimerService,
  );
  // Reproduce upstream's internal call: the caller does not await or catch it.
  void protocol.disconnect();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(receiver, [protocol]);
  assert.deepEqual(forced, [true]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /unsubscribe failed.*false/);
  await transport.disconnect();
});

void test("protocol disconnect preserves successful results and reports non-boolean failures", async () => {
  const warnings: string[] = [];
  let fail = false;
  let closes = 0;
  const protocol = {
    client: {
      end() {
        closes++;
      },
    },
    disconnect(): Promise<boolean> {
      if (fail) {
        return Promise.reject(new Error("socket closed"));
      }
      return Promise.resolve(true);
    },
  };
  const transport = new VacBotTransport(
    { on() {}, run() {}, ecovacs: protocol },
    (message) => warnings.push(message),
    testTimerService,
  );
  assert.equal(await protocol.disconnect(), true);
  assert.equal(closes, 0);
  assert.equal(warnings.length, 0);
  fail = true;
  await protocol.disconnect();
  assert.equal(closes, 1);
  assert.match(warnings[0], /socket closed/);
  await transport.disconnect();
});

void test("safe object cleanup protects user custom settings", async () => {
  const cases = [
    {
      name: "unconfigured object",
      parentCustom: undefined,
      childCustom: undefined,
      recursive: false,
      shouldDelete: true,
    },
    {
      name: "customized object",
      parentCustom: { history: { enabled: true } },
      childCustom: undefined,
      recursive: false,
      shouldDelete: false,
    },
    {
      name: "empty custom configuration",
      parentCustom: {},
      childCustom: undefined,
      recursive: false,
      shouldDelete: false,
    },
    {
      name: "unconfigured object tree",
      parentCustom: undefined,
      childCustom: undefined,
      recursive: true,
      shouldDelete: true,
    },
    {
      name: "customized child",
      parentCustom: undefined,
      childCustom: { sql: { enabled: true } },
      recursive: true,
      shouldDelete: false,
    },
  ];

  for (const scenario of cases) {
    const deleted: Array<{ id: string; recursive: boolean }> = [];
    const root = "devices.TestRobot.report";

    const adapter = {
      namespace: "ecovacs-deebot2.0",
      getObjectAsync: () =>
        Promise.resolve({
          common: { custom: scenario.parentCustom },
        }),
      getForeignObjectsAsync: () =>
        Promise.resolve({
          [`ecovacs-deebot2.0.${root}.entry`]: {
            common: { custom: scenario.childCustom },
          },
        }),
      delObjectAsync: (id: string, options?: { recursive?: boolean }) => {
        deleted.push({ id, recursive: options?.recursive === true });
        return Promise.resolve();
      },
      log: { warn: () => {} },
    };

    const projector = new StateProjector(adapter as never, new EventBus());

    const cleanup = projector as unknown as {
      deleteObjectIfUncustomized(
        id: string,
        recursive?: boolean,
      ): Promise<boolean>;
    };

    const result = await cleanup.deleteObjectIfUncustomized(
      root,
      scenario.recursive,
    );

    assert.equal(result, scenario.shouldDelete, scenario.name);
    assert.deepEqual(
      deleted,
      scenario.shouldDelete
        ? [{ id: root, recursive: scenario.recursive }]
        : [],
      scenario.name,
    );
  }
});

void test("safe object cleanup does not delete when inspection fails", async () => {
  let deleted = false;

  const adapter = {
    namespace: "ecovacs-deebot2.0",
    getObjectAsync: () =>
      Promise.reject(new Error("Object database unavailable")),
    delObjectAsync: () => {
      deleted = true;
      return Promise.resolve();
    },
    log: { warn: () => {} },
  };

  const projector = new StateProjector(adapter as never, new EventBus());

  const cleanup = projector as unknown as {
    deleteObjectIfUncustomized(
      id: string,
      recursive?: boolean,
    ): Promise<boolean>;
  };

  const result = await cleanup.deleteObjectIfUncustomized(
    "devices.TestRobot.report",
  );

  assert.equal(result, false);
  assert.equal(deleted, false);
});

void test("object names provide all eleven translations", () => {
  const projector = Object.create(StateProjector.prototype) as {
    localizedName: (german: string) => ioBroker.StringOrTranslated;
  };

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

  for (const german of ["Verbindung", "Räume", "Saugstärke"]) {
    const name = projector.localizedName(german);

    assert.equal(typeof name, "object");

    const translations = name as Record<string, string>;

    for (const language of languages) {
      assert.ok(
        typeof translations[language] === "string" &&
          translations[language].length > 0,
        `Missing ${language} translation for ${german}`,
      );
    }
  }

  assert.deepEqual(projector.localizedName("Unbekannte Bezeichnung"), {
    en: "Unbekannte Bezeichnung",
    de: "Unbekannte Bezeichnung",
  });
});

void test("connection changes update reachable and unreachable states", async () => {
  const written: Array<{
    id: string;
    value: boolean;
    ack: boolean;
  }> = [];

  const adapter = {
    setStateAsync: (id: string, value: boolean, ack: boolean) => {
      written.push({ id, value, ack });
      return Promise.resolve();
    },
  };

  const projector = new StateProjector(adapter as never, new EventBus());

  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    robotReady: Map<string, Promise<void>>;
    setConnection(robotId: string, connected: boolean): Promise<void>;
  };

  internal.robotObjectIds.set("robot-test", "TestRobot");
  internal.robotReady.set("robot-test", Promise.resolve());

  await internal.setConnection("robot-test", true);

  assert.deepEqual(written.splice(0), [
    {
      id: "devices.TestRobot.info.connection",
      value: true,
      ack: true,
    },
    {
      id: "devices.TestRobot.info.unreachable",
      value: false,
      ack: true,
    },
  ]);

  await internal.setConnection("robot-test", false);

  assert.deepEqual(written.splice(0), [
    {
      id: "devices.TestRobot.info.connection",
      value: false,
      ack: true,
    },
    {
      id: "devices.TestRobot.info.unreachable",
      value: true,
      ack: true,
    },
  ]);
});

void test("MQTT guard avoids closing an already disconnecting socket", async () => {
  const warnings: string[] = [];
  let closeCount = 0;

  const protocol = {
    client: {
      disconnecting: true,
      end: () => {
        closeCount++;
      },
    },
    // Reproduce the upstream MQTT library's rejection with false.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    disconnect: () => Promise.reject(false),
  };

  const robot = { on() {}, run() {}, ecovacs: protocol };

  new VacBotTransport(
    robot,
    (message) => warnings.push(message),
    testTimerService,
  );

  await protocol.disconnect();

  assert.equal(closeCount, 0);
  assert.match(warnings.join(" "), /unsubscribe failed.*false/);
});


void test("V2 geometry is projected to ioBroker map states", async () => {
  const writes = new Map<
    string,
    { value: unknown; ack: boolean }
  >();

  const adapter = {
    namespace: "ecovacs-deebot2.0",
    config: {},
    getStateAsync: (): Promise<null> => Promise.resolve(null),
    setStateAsync: (
      id: string,
      value: unknown,
      ack: boolean,
    ): Promise<void> => {
      writes.set(id, { value, ack });
      return Promise.resolve();
    },
    extendObjectAsync: async () => {},
  };

  const projector = new StateProjector(
    adapter as never,
    new EventBus(),
  );

  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    floorSnapshots: Map<string, Map<string, unknown>>;
    writeSnapshot(
      id: string,
      snapshot: unknown,
      latest: boolean,
    ): Promise<void>;
  };

  internal.robotObjectIds.set("robot", "TestRobot");

  const snapshot = {
    robotId: "robot",
    mapId: "ground",
    revision: 1,
    isCurrentMap: true,
    rooms: [],
    outlines: [[
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 200 },
    ]],
    blockLines: [[
      { x: 50, y: 50 },
      { x: 100, y: 100 },
    ]],
    robotPosition: { x: 150, y: 100 },
    dockPosition: { x: 20, y: 20 },
    svg: "",
    updatedAt: new Date().toISOString(),
  };

  internal.floorSnapshots.set(
    "robot",
    new Map([["ground", snapshot]]),
  );

  await internal.writeSnapshot("robot", snapshot, false);

  const base = "devices.TestRobot.map";

  for (const suffix of [
    "svg",
    "html",
    "floors.ground.svg",
    "floors.ground.html",
  ]) {
    const state = writes.get(`${base}.${suffix}`);

    assert.ok(state, `Missing map state: ${suffix}`);
    assert.equal(state.ack, true);
    assert.match(String(state.value), /class="map-outline"/);
    assert.match(String(state.value), /class="map-block-line"/);
    assert.ok(!String(state.value).includes("NaN"));
  }

  const stored = JSON.parse(
    String(writes.get(`${base}.snapshot`)?.value),
  );

  assert.deepEqual(stored.outlines, snapshot.outlines);
  assert.deepEqual(stored.blockLines, snapshot.blockLines);

  assert.deepEqual(
    JSON.parse(String(writes.get(`${base}.robotPosition`)?.value)),
    snapshot.robotPosition,
  );

  assert.deepEqual(
    JSON.parse(String(writes.get(`${base}.dockPosition`)?.value)),
    snapshot.dockPosition,
  );
});


import { createRequire } from "node:module";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { MapManager } from "../src/map/MapManager";

const mapIntegrationRequire = createRequire(
  join(__dirname, "../../vendor/ecovacs-deebot/package.json"),
);

const integrationZlib = require("node:zlib");

for (const model of ["02qwum", "ilt3k8"]) {
  for (const geometryFirst of [true, false]) {
    void test(
      `V2 compressed geometry reaches ioBroker states: ${model}/${geometryFirst}`,
      {
        skip: typeof integrationZlib.zstdCompressSync !== "function",
      },
      async () => {
        const Protocol = mapIntegrationRequire(
          "./library/950type/ecovacsMQTT_JSON",
        );

        const VacBot = mapIntegrationRequire(
          "./library/950type_v2/vacBot",
        );

        const vendorBot = Object.create(VacBot.prototype);
        vendorBot.deviceClass = model;

        const bot = Object.assign(new EventEmitter(), {
          run: () => {},
          mapDataObjectQueue: [],
        });

        const transport = new VacBotTransport(
          bot,
          undefined,
          testTimerService,
        );

        const protocol = Object.create(Protocol.prototype);
        protocol.vacBot = vendorBot;

        protocol.emitMessage = (
          event: string,
          value: unknown,
        ) => {
          bot.emit(event, value);
        };

        const manager = new MapManager(new EventBus());

        transport.onMapUpdate(update => {
          for (
            const input of manager.normalizeEcovacs("robot", update)
          ) {
            manager.update(input);
          }
        });

        const writes = new Map<
          string,
          { value: unknown; ack: boolean }
        >();

        const adapter = {
          namespace: "ecovacs-deebot2.0",
          config: {},
          getStateAsync: async () => null,
          setStateAsync: async (
            id: string,
            value: unknown,
            ack: boolean,
          ) => {
            writes.set(id, { value, ack });
          },
          extendObjectAsync: async () => {},
        };

        const projector = new StateProjector(
          adapter as never,
          new EventBus(),
        );

        const internal = projector as unknown as {
          robotObjectIds: Map<string, string>;
          floorSnapshots: Map<string, Map<string, unknown>>;
          writeSnapshot(
            id: string,
            snapshot: unknown,
            latest: boolean,
          ): Promise<void>;
        };

        internal.robotObjectIds.set("robot", "TestRobot");

        const inventory = [
          {
            mapID: "123",
            mapSpotAreas: [{
              mapSpotAreaID: "17",
              mapSpotAreaName: "IntegrationRoom",
            }],
          },
          {
            mapID: "456",
            mapSpotAreas: [{
              mapSpotAreaID: "17",
              mapSpotAreaName: "OtherFloor",
            }],
          },
        ];

        const layers = [
          ["1", "1;0,0;400,0;400,200;0,200"],
          ["2", "17;0,0;400,0;400,200;0,200"],
          ["6", "1;50,50;100,50;100,100"],
        ];

        const info = integrationZlib.zstdCompressSync(
          Buffer.from(JSON.stringify(layers)),
        ).toString("base64");

        const receiveGeometry = async () => {
          await protocol.handleMessagePayload("MapInfo_V2", {
            mid: "123",
            using: 1,
            outlineVer: "1",
            info,
          });
        };

        bot.emit("CurrentMapMID", "123");

        if (geometryFirst) {
          await receiveGeometry();
          bot.emit("MapDataObject", inventory);
        } else {
          bot.emit("MapDataObject", inventory);
          await receiveGeometry();
        }

        bot.emit("Position", { x: 150, y: 100 });
        bot.emit("ChargingPosition", { x: 20, y: 20 });

        const snapshot = manager.get("robot", "123");
        const otherFloor = manager.get("robot", "456");

        assert.ok(snapshot);
        assert.ok(otherFloor);

        assert.equal(snapshot.rooms.length, 1);
        assert.equal(snapshot.rooms[0].polygon.length, 4);
        assert.equal(snapshot.outlines?.length, 1);
        assert.equal(snapshot.blockLines?.length, 1);

        assert.equal(otherFloor.rooms[0].polygon.length, 0);
        assert.equal(otherFloor.outlines?.length ?? 0, 0);

        assert.deepEqual(snapshot.robotPosition, {
          x: 150, y: 100,
        });

        assert.deepEqual(snapshot.dockPosition, {
          x: 20, y: 20,
        });

        internal.floorSnapshots.set(
          "robot",
          new Map<string, unknown>([
            ["123", snapshot],
            ["456", otherFloor],
          ]),
        );

        await internal.writeSnapshot("robot", snapshot, false);

        const base = "devices.TestRobot.map";

        for (const suffix of [
          "svg",
          "html",
          "floors.123.svg",
          "floors.123.html",
        ]) {
          const state = writes.get(`${base}.${suffix}`);

          assert.ok(state, `Missing map state: ${suffix}`);
          assert.equal(state.ack, true);

          const rendered = String(state.value);

          assert.match(rendered, /class="map-outline"/);
          assert.match(rendered, /class="map-block-line"/);
          assert.match(rendered, /data-room-id="17"/);
          assert.match(rendered, /IntegrationRoom/);
          assert.ok(!rendered.includes("NaN"));
          assert.ok(!rendered.includes("OtherFloor"));
        }

        const stored = JSON.parse(
          String(writes.get(`${base}.snapshot`)?.value),
        );

        assert.deepEqual(stored.outlines, snapshot.outlines);
        assert.deepEqual(stored.blockLines, snapshot.blockLines);
        assert.deepEqual(stored.rooms, snapshot.rooms);
      },
    );
  }
}


void test("Concurrent map projections wait for floor creation", async () => {
  const projector = new StateProjector(
    { namespace: "ecovacs-deebot2.0", config: {} } as never,
    new EventBus(),
  );

  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    setMapSnapshot(id: string, snapshot: unknown): Promise<void>;
    writeFloorSnapshot(): Promise<void>;
    mapProjectionQueues: Map<string, Promise<void>>;
  };

  internal.robotObjectIds.set("robot", "TestRobot");

  let release!: () => void;
  let entered!: () => void;

  const gate = new Promise<void>(resolve => {
    release = resolve;
  });

  const started = new Promise<void>(resolve => {
    entered = resolve;
  });

  let writes = 0;

  internal.writeFloorSnapshot = async () => {
    writes++;
    entered();
    await gate;
  };

  const snapshot = {
    robotId: "robot",
    mapId: "123",
    mapName: "Test floor",
    isCurrentMap: false,
    rooms: [],
  };

  const first = internal.setMapSnapshot("robot", { ...snapshot });
  await started;

  let secondFinished = false;

  const second = internal
    .setMapSnapshot("robot", { ...snapshot })
    .then(() => {
      secondFinished = true;
    });

  await new Promise<void>(resolve => setImmediate(resolve));

  try {
    assert.equal(writes, 1);
    assert.equal(secondFinished, false);
  } finally {
    release();
    await Promise.all([first, second]);
  }

  assert.equal(writes, 1);
  assert.equal(secondFinished, true);
  assert.equal(internal.mapProjectionQueues.size, 0);
});

void test("Failed floor creation can be retried", async () => {
  const projector = new StateProjector(
    { namespace: "ecovacs-deebot2.0", config: {} } as never,
    new EventBus(),
  );

  const internal = projector as unknown as {
    robotObjectIds: Map<string, string>;
    setMapSnapshot(id: string, snapshot: unknown): Promise<void>;
    writeFloorSnapshot(): Promise<void>;
    mapProjectionQueues: Map<string, Promise<void>>;
  };

  internal.robotObjectIds.set("robot", "TestRobot");

  let attempts = 0;

  internal.writeFloorSnapshot = async () => {
    attempts++;

    if (attempts === 1) {
      throw new Error("Simulated floor creation failure");
    }
  };

  const snapshot = {
    robotId: "robot",
    mapId: "123",
    mapName: "Test floor",
    isCurrentMap: false,
    rooms: [],
  };

  await assert.rejects(
    internal.setMapSnapshot("robot", { ...snapshot }),
    /Simulated floor creation failure/,
  );

  await internal.setMapSnapshot("robot", { ...snapshot });
  await internal.setMapSnapshot("robot", { ...snapshot });

  assert.equal(attempts, 2);
  assert.equal(internal.mapProjectionQueues.size, 0);
});


void test("Cleaning status aliases remain consistent", () => {
  const projector = new StateProjector(
    {} as never,
    new EventBus(),
  );

  const internal = projector as unknown as {
    classifyStatus(status: string): string;
  };

  for (const status of [
    "auto",
    "spot_area",
    "freeClean",
    "qcClean",
    "sweep",
    "sweeping",
    "mop",
    "mopping",
    "entrust",
  ]) {
    assert.equal(
      internal.classifyStatus(status),
      "cleaning",
      status,
    );
  }
});

void test("Cleaning status aliases preserve terminal states", () => {
  const projector = new StateProjector(
    {} as never,
    new EventBus(),
  );

  const internal = projector as unknown as {
    classifyStatus(status: string): string;
  };

  for (const [status, expected] of [
    ["charging", "charging"],
    ["returning", "returning"],
    ["idle", "idle"],
    ["paused", "paused"],
    ["washing", "washing"],
    ["drying", "drying"],
    ["autoEmpty", "emptying"],
    ["unknown", "unknown"],
  ]) {
    assert.equal(
      internal.classifyStatus(status),
      expected,
      status,
    );
  }
});

void test("Cleaning aliases activate position polling", () => {
  const transport = Object.create(
    VacBotTransport.prototype,
  ) as {
    emitStatus(value: unknown, source: string): void;
    startPositionPolling(): void;
    schedulePositionPollingStop(): void;
    statusListeners: Array<
      (status: string, source: string) => void
    >;
  };

  let starts = 0;
  let stops = 0;
  const reports: string[] = [];

  transport.startPositionPolling = () => {
    starts++;
  };

  transport.schedulePositionPollingStop = () => {
    stops++;
  };

  transport.statusListeners = [
    status => reports.push(status),
  ];

  const active = [
    "sweep",
    "sweeping",
    "mop",
    "mopping",
    "entrust",
    "auto",
    "freeClean",
  ];

  for (const status of active) {
    transport.emitStatus(status, "clean");
  }

  assert.equal(starts, active.length);
  assert.deepEqual(reports, active);
  assert.equal(stops, 0);

  transport.emitStatus("idle", "clean");
  transport.emitStatus("charging", "charge");

  assert.equal(starts, active.length);
  assert.equal(stops, 2);
});


for (const active of [true, false]) {
  void test(
    `Driving trail never connects different floors: active=${active}`,
    async () => {
      const projector = new StateProjector(
        {} as never,
        new EventBus(),
      );

      const internal = projector as unknown as {
        robotObjectIds: Map<string, string>;
        latestSnapshots: Map<string, unknown>;
        cleaningActive: Set<string>;
        trails: Map<string, { x: number; y: number }[]>;
        setMapSnapshot(id: string, snapshot: unknown): Promise<void>;
        writeFloorSnapshot(): Promise<void>;
        writeSnapshot(): Promise<void>;
      };

      internal.robotObjectIds.set("robot", "TestRobot");

      internal.writeFloorSnapshot = async () => {};
      internal.writeSnapshot = async () => {};

      const snapshot = {
        robotId: "robot",
        mapId: "ground",
        rooms: [],
        isCurrentMap: true,
        robotPosition: { x: 100, y: 200 },
      };

      internal.latestSnapshots.set("robot", snapshot);
      internal.trails.set("robot", [
        { x: 10, y: 20 },
        { x: 30, y: 40 },
      ]);

      if (active) {
        internal.cleaningActive.add("robot");
      }

      await internal.setMapSnapshot("robot", {
        ...snapshot,
        mapId: "upper",
        robotPosition: { x: 500, y: 600 },
      });

      assert.deepEqual(
        internal.trails.get("robot") ?? [],
        active ? [{ x: 500, y: 600 }] : [],
      );

      if (active) {
        await internal.setMapSnapshot("robot", {
          ...snapshot,
          mapId: "upper",
          robotPosition: { x: 550, y: 650 },
        });

        assert.deepEqual(internal.trails.get("robot"), [
          { x: 500, y: 600 },
          { x: 550, y: 650 },
        ]);
      }
    },
  );
}

void test("Viewing another floor hides the current driving trail", () => {
  const projector = new StateProjector(
    {} as never,
    new EventBus(),
  );

  const internal = projector as unknown as {
    latestSnapshots: Map<string, unknown>;
    trails: Map<string, { x: number; y: number }[]>;
    trailForMap(
      id: string,
      mapId: string,
    ): { x: number; y: number }[] | undefined;
  };

  const points = [
    { x: 10, y: 20 },
    { x: 30, y: 40 },
  ];

  internal.latestSnapshots.set("robot", { mapId: "ground" });
  internal.trails.set("robot", points);

  assert.deepEqual(
    internal.trailForMap("robot", "ground"),
    points,
  );

  assert.equal(
    internal.trailForMap("robot", "upper"),
    undefined,
  );

  assert.deepEqual(internal.trails.get("robot"), points);
});


void test("Status diagnostics report categories without private data", () => {
  const messages: string[] = [];

  const projector = new StateProjector(
    {
      config: { mapDiagnosticsEnabled: true },
      log: {
        info: (message: string) => messages.push(message),
      },
    } as never,
    new EventBus(),
  );

  const internal = projector as unknown as {
    cleaningActive: Set<string>;
    terminalStatuses: Set<string>;
    trails: Map<string, { x: number; y: number }[]>;
    logStatusDiagnostic(
      id: string,
      event: string,
      classification: string,
    ): void;
  };

  const id = "private-robot-identifier";

  internal.cleaningActive.add(id);
  internal.terminalStatuses.add(id);

  internal.trails.set(id, [
    { x: 12345, y: 67890 },
    { x: 54321, y: 98765 },
  ]);

  internal.logStatusDiagnostic(
    id,
    "StatusDockBlocked",
    "cleaning",
  );

  assert.equal(messages.length, 1);
  assert.match(messages[0], /event=StatusDockBlocked/);
  assert.match(messages[0], /category=cleaning/);
  assert.match(messages[0], /active=true/);
  assert.match(messages[0], /terminal=true/);
  assert.match(messages[0], /trailPoints=2/);

  assert.ok(!messages[0].includes(id));
  assert.ok(!messages[0].includes("12345"));
  assert.ok(!messages[0].includes("67890"));

  internal.logStatusDiagnostic(
    id,
    "StatusInputDiagnostic",
    "private-unrecognized-value",
  );

  assert.match(messages[1], /category=other/);
  assert.ok(!messages[1].includes("private-unrecognized-value"));
});

void test("Status diagnostics remain disabled by default", () => {
  const messages: string[] = [];
  const previous = process.env.ECOVACS_MAP_DIAGNOSTICS;

  delete process.env.ECOVACS_MAP_DIAGNOSTICS;

  try {
    const projector = new StateProjector(
      {
        config: { mapDiagnosticsEnabled: false },
        log: {
          info: (message: string) => messages.push(message),
        },
      } as never,
      new EventBus(),
    );

    const internal = projector as unknown as {
      logStatusDiagnostic(
        id: string,
        event: string,
        classification: string,
      ): void;
    };

    internal.logStatusDiagnostic(
      "robot",
      "StatusInputDiagnostic",
      "cleaning",
    );

    assert.deepEqual(messages, []);
  } finally {
    if (previous === undefined) {
      delete process.env.ECOVACS_MAP_DIAGNOSTICS;
    } else {
      process.env.ECOVACS_MAP_DIAGNOSTICS = previous;
    }
  }
});


for (const [model, stationFlow, dryingFlow, stalePosition] of [
  ["02qwum", false, false, false],
  ["ilt3k8", false, false, false],
  ["02qwum", true, false, false],
  ["9eamof", true, false, false],
  ["ilt3k8", true, true, false],
  ["ilt3k8", true, false, false],
  ["02qwum", true, true, true],
  ["9eamof", true, true, true],
  ["ilt3k8", true, true, true],
] as const) {
  const midCycleFlow = model === "ilt3k8" && stationFlow && !dryingFlow;
  void test(
    stalePosition
      ? `WorkState stale position completion: ${model}`
      : midCycleFlow
      ? `WorkState X9 intermediate station cycle: ${model}`
      : dryingFlow
      ? `WorkState X9 drying lifecycle: ${model}`
      : stationFlow
      ? `WorkState station lifecycle: ${model}`
      : `WorkState sustains the driving trail: ${model}`,
    async (testContext) => {
      const Protocol = mapIntegrationRequire(
        "./library/950type/ecovacsMQTT_JSON",
      );

      const Bot = mapIntegrationRequire(
        "./library/950type_v2/vacBot",
      );

      const vendorBot = Object.create(Bot.prototype);
      vendorBot.deviceClass = model;

      const bot = Object.assign(new EventEmitter(), {
        deviceClass: model,
        is950type: () => true,
        run: () => {},
        mapDataObjectQueue: [],
      });

      const transport = new VacBotTransport(
        bot,
        undefined,
        testTimerService,
      );

      testContext.after(async () => {
        await transport.disconnect();
      });


      const protocol = Object.create(Protocol.prototype);
      protocol.vacBot = vendorBot;

      protocol.emitMessage = (
        event: string,
        value: unknown,
      ) => {
        bot.emit(event, value);
      };

      const writes = new Map<string, unknown>();
      const reports: string[] = [];
      const cleanStatuses: unknown[] = [];
      const finishTimers: unknown[] = [];

      const adapter = {
        namespace: "ecovacs-deebot2.0",
        config: {},
        getStateAsync: async (id: string) =>
          (dryingFlow || midCycleFlow) &&
          id.endsWith(".control.cleaning.cleaningMode")
            ? { val: 0 }
            : null,
        setInterval: () => 1,
        clearInterval: () => {},
        getObjectAsync: async (id: string) =>
          id === "devices.TestRobot"
            ? { native: { deviceClass: model } }
            : null,
        getForeignObjectsAsync: async () => ({}),
        extendObjectAsync: async () => {},
        setStateAsync: async (
          id: string,
          value: unknown,
        ) => {
          writes.set(id, value);
        },
        setTimeout: (callback: unknown) => {
          finishTimers.push(callback);
          return finishTimers.length;
        },
        clearTimeout: () => {},
      };

      const projector = new StateProjector(
        adapter as never,
        new EventBus(),
      );

      const internal = projector as unknown as {
        robotObjectIds: Map<string, string>;
        cleaningActive: Set<string>;
        autoEmptyActive: Set<string>;
        runtimeStatuses: Map<string, { station?: string }>;
        airDryingStartedAt: Map<string, number>;
        airDryingTimers: Map<string, unknown>;
        writeAirDryingTimes(id: string): Promise<void>;
        setRobotTelemetry(
          id: string,
          path: string,
          value: boolean | number,
        ): Promise<void>;
        lastCleaningSignalAt: Map<string, number>;
        cleaningStartedAt: Map<string, number>;
        trailFinishTimers: Map<string, unknown>;
        trails: Map<string, {
          x: number;
          y: number;
        }[]>;
        handleRobotStatus(
          id: string,
          status: string,
          source: string,
        ): Promise<void>;
        setMapSnapshot(
          id: string,
          snapshot: unknown,
        ): Promise<void>;
        updateRobotStatus(
          id: string,
          status: string,
        ): Promise<void>;
        writeFloorSnapshot(): Promise<void>;
        updateMapStatus(): Promise<void>;
      };

      internal.robotObjectIds.set("robot", "TestRobot");

      internal.updateRobotStatus = async (_id, status) => {
        reports.push(status);
      };

      internal.writeFloorSnapshot = async () => {};
      internal.updateMapStatus = async () => {};

      let pending = Promise.resolve();

      transport.onStatusUpdate((status, source) => {
        pending = pending.then(() =>
          internal.handleRobotStatus(
            "robot",
            status,
            source,
          ),
        );
      });

      transport.onTelemetryUpdate((path, value) => {
        if (path === "cleanStatus") {
          cleanStatuses.push(value);
        }
        if (
          stationFlow &&
          path === "station.autoEmpty.stationActive" &&
          typeof value === "boolean"
        ) {
          pending = pending.then(() =>
            internal.setRobotTelemetry("robot", path, value),
          );
        }
        if (dryingFlow && (
          (path === "extended.airDryingActive" && typeof value === "boolean") ||
          (path === "extended.airDryingDuration" && typeof value === "number")
        )) {
          pending = pending.then(() =>
            internal.setRobotTelemetry("robot", path, value),
          );
        }
      });

      const manager = new MapManager(new EventBus());

      transport.onMapUpdate(update => {
        for (
          const input of manager.normalizeEcovacs("robot", update)
        ) {
          manager.update(input);
        }
      });

      bot.emit("CurrentMapMID", "123");

      bot.emit("MapDataObject", [{
        mapID: "123",
        mapSpotAreas: [],
      }]);

      bot.emit("ChargingPosition", { x: 0, y: 0 });

      const position = async (x: number, y: number) => {
        bot.emit("Position", { x, y });

        const snapshot = manager.get("robot", "123");

        assert.ok(snapshot);

        await internal.setMapSnapshot(
          "robot",
          snapshot,
        );
      };

      const workState = async (paused: number) => {
        await protocol.handleMessagePayload(
          "onWorkState",
          {
            paused,
            robotState: {
              state: "cleaning",
              cleanState: { type: "freeClean" },
            },
            stationState: { state: "idle" },
          },
        );

        await pending;
      };

      if (dryingFlow) {
        bot.emit("DryingDuration", 120);
        await pending;
      }

      await position(100, 100);
      await workState(0);

      assert.equal(
        internal.cleaningActive.has("robot"),
        true,
      );

      // Reproduce a long-running cleaning session.
      internal.cleaningStartedAt.set(
        "robot",
        Date.now() - 180_000,
      );

      for (let index = 1; index <= 8; index++) {
        internal.lastCleaningSignalAt.set(
          "robot",
          Date.now() - 65_000,
        );

        bot.emit("CleanReport", "idle");
        bot.emit("ChargeState", "charging");

        await pending;

        assert.equal(
          internal.cleaningActive.has("robot"),
          true,
        );

        assert.equal(
          internal.trailFinishTimers.size,
          0,
        );

        await position(
          100 + index * 10,
          100 + index * 5,
        );
      }

      const beforePause =
        internal.trails.get("robot")?.length ?? 0;

      assert.equal(beforePause, 9);
      assert.equal(finishTimers.length, 0);

      assert.ok(
        reports.every(status => status === "cleaning"),
      );

      await workState(1);

      assert.equal(reports.at(-1), "paused");

      assert.equal(
        internal.trails.get("robot")?.length,
        beforePause,
      );

      await workState(0);

      assert.equal(reports.at(-1), "cleaning");

      await position(200, 150);

      assert.equal(
        internal.trails.get("robot")?.length,
        beforePause + 1,
      );

      const base = "devices.TestRobot.map";

      const storedTrail = JSON.parse(
        String(writes.get(base + ".trail")),
      );

      assert.equal(storedTrail.length, 10);

      assert.deepEqual(storedTrail.at(-1), {
        x: 200,
        y: 150,
      });

      for (const suffix of ["svg", "html"]) {
        const rendered = String(
          writes.get(base + "." + suffix),
        );

        assert.match(
          rendered,
          /class="cleaning-trail"/,
        );

        assert.ok(!rendered.includes("NaN"));
      }

      assert.deepEqual(cleanStatuses, [
        "cleaning",
        "paused",
        "cleaning",
      ]);

      if (midCycleFlow) {
        await position(0, 0);
        const points = internal.trails.get("robot")?.length ?? 0;

        const station = async (state: string) => {
          await protocol.handleMessagePayload("onWorkState", {
            paused: 0,
            robotState: { state: "cleaning" },
            stationState: { state },
          });
          await pending;
        };

        await station("emptying");
        assert.ok(internal.autoEmptyActive.has("robot"));
        assert.equal(reports.at(-1), "emptying");

        await station("emptying");
        assert.equal(reports.at(-1), "emptying");

        await station("washing");
        assert.equal(reports.at(-1), "washing");
        assert.ok(internal.cleaningActive.has("robot"));

        await station("idle");
        assert.ok(internal.cleaningActive.has("robot"));
        assert.notEqual(
          internal.runtimeStatuses.get("robot")?.station,
          "washing",
        );

        await position(200, 150);
        assert.ok((internal.trails.get("robot")?.length ?? 0) > points);
        return;
      }

      // Complete the cleaning session.
      await protocol.handleMessagePayload(
        "onWorkState",
        {
          paused: 0,
          robotState: {
            state: stationFlow ? "idle" : "returning",
          },
          stationState: {
            state: stationFlow ? "gocharging" : "idle",
          },
        },
      );

      await pending;
      assert.equal(reports.at(-1), "returning");

      await protocol.handleMessagePayload(
        "onWorkState",
        {
          paused: 0,
          robotState: { state: "charging" },
          stationState: { state: "idle" },
        },
      );

      await pending;

      // A charging report away from the dock must not
      // terminate the current cleaning session.
      assert.equal(reports.at(-1), "returning");
      assert.equal(
        internal.cleaningActive.has("robot"),
        true,
      );
      assert.equal(internal.trailFinishTimers.size, 0);

      // Simulate a delayed position update at the dock.
      if (!stalePosition) {
        await position(0, 0);
      }

      if (stationFlow) {
        await protocol.handleMessagePayload("onWorkState", {
          paused: 0,
          robotState: { state: "idle" },
          stationState: { state: "emptying" },
        });

        await pending;
        assert.equal(reports.at(-1), "emptying");
        assert.ok(internal.autoEmptyActive.has("robot"));

        if (dryingFlow) {
          const station = async (state: string, robotState = "idle") => {
            await protocol.handleMessagePayload("onWorkState", {
              paused: 0,
              robotState: { state: robotState },
              stationState: { state },
            });
            await pending;
          };

          await station("washing");
          assert.equal(reports.at(-1), "washing");

          await station("drying");
          assert.equal(reports.at(-1), "drying");

          if (stalePosition) {
            assert.equal(
              internal.cleaningActive.has("robot"),
              false,
              "Final drying must finish the cleaning session",
            );

            assert.equal(internal.trailFinishTimers.size, 0);

            const completedTrail = [
              ...(internal.trails.get("robot") ?? []),
            ];

            assert.ok(completedTrail.length >= 10);

            await position(250, 180);

            assert.deepEqual(
              internal.trails.get("robot"),
              completedTrail,
              "Completed trail must not grow",
            );

            // The position finally catches up.
            await position(0, 0);

            assert.deepEqual(
              internal.trails.get("robot"),
              completedTrail,
            );
          }

          const base = "devices.TestRobot.info.extended.";
          assert.equal(writes.get(base + "airDryingActive"), true);
          assert.equal(writes.get(base + "airDryingRemainingTime"), 120);
          assert.equal(internal.airDryingTimers.size, 1);

          internal.airDryingStartedAt.set("robot", Date.now() - 600_000);
          await internal.writeAirDryingTimes("robot");

          assert.equal(writes.get(base + "airDryingActiveTime"), 10);
          assert.equal(writes.get(base + "airDryingRemainingTime"), 110);

          await station("drying", "charging");
          assert.equal(reports.at(-1), "drying");

          await station("idle");
          assert.equal(writes.get(base + "airDryingActive"), false);
          assert.equal(writes.get(base + "airDryingRemainingTime"), 0);
          assert.equal(internal.airDryingTimers.size, 0);

          bot.emit("ChargeState", "charging");
          await pending;
          assert.equal(reports.at(-1), "charging");
          return;
        }

        const afterEmptying = reports.length;

        await protocol.handleMessagePayload("onWorkState", {
          paused: 0,
          robotState: { state: "idle" },
          stationState: { state: "idle" },
        });

        await pending;
        assert.ok(!internal.autoEmptyActive.has("robot"));
        assert.ok(!(reports.slice(afterEmptying) as string[]).includes("returning"));
      }

      if (stationFlow) {
        bot.emit("ChargeState", "charging");
      } else {
        await protocol.handleMessagePayload(
          "onWorkState",
          {
            paused: 0,
            robotState: { state: "charging" },
            stationState: { state: "idle" },
          },
        );
      }

      await pending;

      // Preserve the existing delayed completion logic.
      assert.equal(
        internal.cleaningActive.has("robot"),
        true,
      );

      const timerId = internal.trailFinishTimers.get("robot");

      assert.equal(typeof timerId, "number");

      const finishCallback =
        finishTimers[Number(timerId) - 1];

      assert.ok(typeof finishCallback === "function");

      // Simulate expiration without waiting 45 seconds.
      finishCallback();

      await new Promise<void>(
        resolve => setImmediate(resolve),
      );

      assert.equal(reports.at(-1), "charging");

      assert.equal(
        internal.cleaningActive.has("robot"),
        false,
      );

      assert.equal(internal.trailFinishTimers.size, 0);

      const trailAfterCharge = [
        ...(internal.trails.get("robot") ?? []),
      ];

      assert.ok(trailAfterCharge.length >= 10);

      await position(5, 5);

      assert.deepEqual(
        internal.trails.get("robot"),
        trailAfterCharge,
      );

    },
  );
}


for (const model of ["02qwum", "9eamof", "ilt3k8"]) {
  for (const activity of ["washing", "drying"]) {
    void test(
      `WorkState bypasses stale dock position: ${model}/${activity}`,
      async (testContext) => {
        const bot = Object.assign(new EventEmitter(), {
          deviceClass: model,
          is950type: () => true,
          run: () => {},
          mapDataObjectQueue: [],
        });

        const transport = new VacBotTransport(
          bot,
          undefined,
          testTimerService,
        );

        testContext.after(async () => {
          await transport.disconnect();
        });

        const adapter = {
          namespace: "ecovacs-deebot2.0",
          config: {},
          log: {
            info: () => {},
            warn: () => {},
            debug: () => {},
          },
          getStateAsync: async (id: string) =>
            id.endsWith(".cleaningMode") ? { val: 0 } : null,
          getObjectAsync: async () => ({
            native: { deviceClass: model },
          }),
          extendObjectAsync: async () => {},
          setStateAsync: async () => {},
          setTimeout: () => 1,
          clearTimeout: () => {},
        };

        const projector = new StateProjector(
          adapter as never,
          new EventBus(),
        );

        const internal = projector as unknown as {
          robotObjectIds: Map<string, string>;
          cleaningActive: Set<string>;
          cleaningStartedAt: Map<string, number>;
          returningActive: Set<string>;
          runtimeStatuses: Map<string, Record<string, string>>;
          latestSnapshots: Map<string, unknown>;
          isRobotAtDock(id: string): boolean;
          announceDockRoomTraversal(id: string): Promise<void>;
          updateRobotStatus(
            id: string,
            status: string,
          ): Promise<void>;
          handleRobotStatus(
            id: string,
            status: string,
            source: string,
          ): Promise<void>;
        };

        const id = "robot";
        const reports: string[] = [];
        const sources: string[] = [];

        internal.robotObjectIds.set(id, "TestRobot");
        internal.cleaningActive.add(id);
        internal.cleaningStartedAt.set(
          id,
          Date.now() - 180_000,
        );
        internal.returningActive.add(id);
        internal.runtimeStatuses.set(id, {
          clean: "returning",
        });

        internal.latestSnapshots.set(id, {
          robotPosition: { x: 500, y: 500 },
          dockPosition: { x: 0, y: 0 },
          rooms: [],
        });

        internal.isRobotAtDock = () => false;
        internal.announceDockRoomTraversal = async () => {};
        internal.updateRobotStatus = async (_id, status) => {
          reports.push(status);
        };

        // Legacy station reports must remain protected.
        await internal.handleRobotStatus(
          id,
          activity,
          "station",
        );

        assert.equal(reports.length, 0);

        let pending = Promise.resolve();

        transport.onStatusUpdate((status, source) => {
          sources.push(source);
          pending = pending.then(() =>
            internal.handleRobotStatus(id, status, source),
          );
        });

        // Simulate an explicit native station report
        // while the map still contains an old position.
        bot.emit("WorkState", {
          status: "idle",
          stationStatus: activity,
        });

        await pending;

        assert.ok(sources.includes("workStation"));
        assert.equal(reports.at(-1), activity);

        const runtime = internal.runtimeStatuses.get(id);

        assert.equal(runtime?.station, activity);
        assert.equal(
          Object.prototype.hasOwnProperty.call(
            runtime,
            "workStation",
          ),
          false,
        );
      },
    );
  }
}

for (const model of ["02qwum", "9eamof", "ilt3k8"]) {
  for (const activity of ["drying"]) {
    void test(
      `WorkState intermediate drying protection: ${model}`,
      async (testContext) => {
        const bot = Object.assign(new EventEmitter(), {
          deviceClass: model,
          is950type: () => true,
          run: () => {},
          mapDataObjectQueue: [],
        });

        const transport = new VacBotTransport(
          bot,
          undefined,
          testTimerService,
        );

        testContext.after(async () => {
          await transport.disconnect();
        });

        const adapter = {
          namespace: "ecovacs-deebot2.0",
          config: {},
          log: {
            info: () => {},
            warn: () => {},
            debug: () => {},
          },
          getStateAsync: async (id: string) =>
            id.endsWith(".cleaningMode") ? { val: 0 } : null,
          getObjectAsync: async () => ({
            native: { deviceClass: model },
          }),
          extendObjectAsync: async () => {},
          setStateAsync: async () => {},
          setTimeout: () => 1,
          clearTimeout: () => {},
        };

        const projector = new StateProjector(
          adapter as never,
          new EventBus(),
        );

        const internal = projector as unknown as {
          robotObjectIds: Map<string, string>;
          cleaningActive: Set<string>;
          cleaningStartedAt: Map<string, number>;
          returningActive: Set<string>;
          runtimeStatuses: Map<string, Record<string, string>>;
          latestSnapshots: Map<string, unknown>;
          isRobotAtDock(id: string): boolean;
          announceDockRoomTraversal(id: string): Promise<void>;
          updateRobotStatus(
            id: string,
            status: string,
          ): Promise<void>;
          handleRobotStatus(
            id: string,
            status: string,
            source: string,
          ): Promise<void>;
        };

        const id = "robot";
        const reports: string[] = [];
        const sources: string[] = [];

        internal.robotObjectIds.set(id, "TestRobot");
        internal.cleaningActive.add(id);
        internal.cleaningStartedAt.set(
          id,
          Date.now() - 180_000,
        );
        internal.runtimeStatuses.set(id, {
          clean: "cleaning",
        });

        internal.latestSnapshots.set(id, {
          robotPosition: { x: 500, y: 500 },
          dockPosition: { x: 0, y: 0 },
          rooms: [],
        });

        internal.isRobotAtDock = () => false;
        internal.announceDockRoomTraversal = async () => {};
        internal.updateRobotStatus = async (_id, status) => {
          reports.push(status);
        };

        // Legacy station reports must remain protected.
        await internal.handleRobotStatus(
          id,
          activity,
          "station",
        );

        assert.equal(reports.length, 0);

        let pending = Promise.resolve();

        transport.onStatusUpdate((status, source) => {
          sources.push(source);
          pending = pending.then(() =>
            internal.handleRobotStatus(id, status, source),
          );
        });

        // A station cycle without a preceding return
        // must not terminate the active cleaning session.
        bot.emit("WorkState", {
          status: "idle",
          stationStatus: "washing",
        });
        await pending;

        assert.equal(reports.at(-1), "washing");
        assert.ok(internal.cleaningActive.has(id));
        bot.emit("WorkState", {
          status: "idle",
          stationStatus: activity,
        });

        await pending;

        assert.ok(sources.includes("workStation"));
        assert.equal(reports.at(-1), activity);

        const runtime = internal.runtimeStatuses.get(id);

        assert.equal(runtime?.station, activity);

        assert.equal(
          internal.cleaningActive.has(id),
          true,
          "Intermediate drying must preserve cleaning",
        );

        assert.equal(
          internal.returningActive.has(id),
          false,
        );
        assert.equal(
          Object.prototype.hasOwnProperty.call(
            runtime,
            "workStation",
          ),
          false,
        );
      },
    );
  }
}


for (const model of ["02qwum", "9eamof", "ilt3k8"]) {
  void test(
    `WorkState water error lifecycle: ${model}`,
    async (testContext) => {
      const bot = Object.assign(new EventEmitter(), {
        deviceClass: model,
        is950type: () => true,
        hasMoppingSystem: () => true,
        run: () => {},
        mapDataObjectQueue: [],
      });

      const transport = new VacBotTransport(
        bot,
        undefined,
        testTimerService,
      );

      testContext.after(async () => {
        await transport.disconnect();
      });

      const values = new Map<string, unknown>();

      transport.onTelemetryUpdate((path, value) => {
        values.set(path, value);
      });

      const cases = [
        [301, "Frischwassertank leer", true, false],
        [302, "Abwassertank voll", false, true],
        [303, "Frischwassertank fehlt", false, false],
        [304, "Abwassertank fehlt", false, false],
        [305, "Schmutzwassertank voll", false, true],
        [317, "Störung beim Nachfüllen des Frischwassertanks", false, false],
        [318, "Schmutzwassertank voll", false, true],
        [319, "Reinigungsmittel wird knapp", false, false],
      ] as const;

      for (const [code, message, fresh, waste] of cases) {
        values.clear();

        bot.emit("Error", message);
        bot.emit("ErrorCode", String(code));

        assert.equal(
          values.get("extended.errorCode"),
          code,
        );

        assert.equal(
          values.get("extended.waterStatus"),
          message,
        );

        assert.equal(
          values.get("extended.errorMessage"),
          message,
        );

        assert.equal(
          values.get("consumables.freshWaterEmpty"),
          fresh,
        );

        assert.equal(
          values.get("consumables.wasteWaterFull"),
          waste,
        );

        bot.emit("Error", "");
        bot.emit("ErrorCode", "0");

        assert.equal(values.get("extended.errorCode"), 0);
        assert.equal(values.get("extended.errorMessage"), "");
        assert.equal(values.get("extended.waterStatus"), "ok");

        assert.equal(
          values.get("consumables.freshWaterEmpty"),
          false,
        );

        assert.equal(
          values.get("consumables.wasteWaterFull"),
          false,
        );
      }

      bot.emit("Error", "FreshWaterBox empty");
      bot.emit("ErrorCode", "301");

      assert.equal(
        values.get("consumables.freshWaterEmpty"),
        true,
      );

      bot.emit("ErrorCode", "100");

      assert.equal(values.get("extended.errorCode"), 0);
      assert.equal(values.get("extended.errorMessage"), "");
      assert.equal(values.get("extended.waterStatus"), "ok");

      assert.equal(
        values.get("consumables.freshWaterEmpty"),
        false,
      );
    },
  );
}


function createTrailAppearanceFixture() {
  const states = new Map<string, {
    val: unknown;
    ack: boolean;
  }>();

  const objects = new Map<string, unknown>();

  const adapter = {
    namespace: "ecovacs-deebot2.0",
    config: {},
    extendObjectAsync: async (
      id: string,
      object: unknown,
    ) => {
      objects.set(id, object);
    },
    getStateAsync: async (id: string) =>
      states.get(id) ?? null,
    setStateAsync: async (
      id: string,
      val: unknown,
      ack: boolean,
    ) => {
      states.set(id, { val, ack });
    },
  };

  function createProjector() {
    return new StateProjector(
      adapter as never,
      new EventBus(),
    ) as unknown as {
      appearances: Map<string, {
        trailColor: string;
        trailWidth: number;
        trailOpacity: number;
        trailVisible: boolean;
      }>;
      createAppearanceObjects(
        robot: unknown,
        objectId: string,
      ): Promise<void>;
      handleAppearanceChange(
        robotId: string,
        objectId: string,
        property: string,
        value: unknown,
      ): Promise<void>;
    };
  }

  return { states, objects, createProjector };
}

void test("Trail settings create default datapoints", async () => {
  const { states, objects, createProjector } =
    createTrailAppearanceFixture();

  const projector = createProjector();

  await projector.createAppearanceObjects(
    { id: "robot", raw: {} },
    "Robot",
  );

  const base = "devices.Robot.appearance.";

  for (const [key, value] of [
    ["trailColor", "#ff3b30"],
    ["trailWidth", 1.5],
    ["trailOpacity", 65],
    ["trailVisible", true],
  ] as const) {
    assert.ok(objects.has(base + key));
    assert.deepEqual(states.get(base + key), {
      val: value,
      ack: true,
    });
  }
});

void test("Trail settings survive adapter restart", async () => {
  const { createProjector } = createTrailAppearanceFixture();

  const first = createProjector();
  const robot = { id: "robot", raw: {} };

  await first.createAppearanceObjects(robot, "Robot");

  for (const [key, value] of [
    ["trailColor", "#0088ff"],
    ["trailWidth", 3.5],
    ["trailOpacity", 90],
    ["trailVisible", false],
  ] as const) {
    await first.handleAppearanceChange(
      "robot", "Robot", key, value,
    );
  }

  const restarted = createProjector();

  await restarted.createAppearanceObjects(robot, "Robot");

  const settings = restarted.appearances.get("robot");

  assert.equal(settings?.trailColor, "#0088ff");
  assert.equal(settings?.trailWidth, 3.5);
  assert.equal(settings?.trailOpacity, 90);
  assert.equal(settings?.trailVisible, false);
});

void test("Trail settings isolate multiple robots", async () => {
  const { createProjector } = createTrailAppearanceFixture();

  const projector = createProjector();

  await projector.createAppearanceObjects(
    { id: "first", raw: {} }, "First",
  );

  await projector.createAppearanceObjects(
    { id: "second", raw: {} }, "Second",
  );

  await projector.handleAppearanceChange(
    "first", "First", "trailColor", "#00ff00",
  );

  await projector.handleAppearanceChange(
    "first", "First", "trailVisible", false,
  );

  const first = projector.appearances.get("first");
  const second = projector.appearances.get("second");

  assert.equal(first?.trailColor, "#00ff00");
  assert.equal(first?.trailVisible, false);
  assert.equal(second?.trailColor, "#ff3b30");
  assert.equal(second?.trailVisible, true);
});

void test("Trail settings validate invalid inputs", async () => {
  const { states, createProjector } =
    createTrailAppearanceFixture();

  const projector = createProjector();

  await projector.createAppearanceObjects(
    { id: "robot", raw: {} }, "Robot",
  );

  for (const [key, input, expected] of [
    ["trailColor", "invalid", "#ff3b30"],
    ["trailWidth", -20, 0.5],
    ["trailWidth", 500, 10],
    ["trailOpacity", 200, 100],
    ["trailOpacity", -10, 0],
    ["trailWidth", NaN, 1.5],
    ["trailOpacity", Infinity, 65],
    ["trailVisible", "invalid", true],
  ] as const) {
    await projector.handleAppearanceChange(
      "robot", "Robot", key, input,
    );

    assert.deepEqual(
      states.get("devices.Robot.appearance." + key),
      { val: expected, ack: true },
    );
  }
});

void test("Trail settings preserve existing robot appearance", async () => {
  const { states, createProjector } =
    createTrailAppearanceFixture();

  const projector = createProjector();

  await projector.createAppearanceObjects(
    { id: "robot", raw: {} }, "Robot",
  );

  await projector.handleAppearanceChange(
    "robot", "Robot", "robotSize", 3.2,
  );

  await projector.handleAppearanceChange(
    "robot", "Robot", "robotImageURL",
    "https://example.com/robot.png",
  );

  await projector.handleAppearanceChange(
    "robot", "Robot", "trailColor", "#ffffff",
  );

  const base = "devices.Robot.appearance.";

  assert.equal(states.get(base + "robotSize")?.val, 3.2);

  assert.equal(
    states.get(base + "robotImageURL")?.val,
    "https://example.com/robot.png",
  );

  assert.equal(states.get(base + "trailColor")?.val, "#ffffff");
});


function createRoomColorFixture() {
  const states = new Map<string, {
    val: unknown;
    ack: boolean;
  }>();

  const renders: string[] = [];

  const adapter = {
    namespace: "ecovacs-deebot2.0",
    config: {},
    log: {
      warn: () => {},
      info: () => {},
      debug: () => {},
    },
    getStateAsync: async (id: string) =>
      states.get(id) ?? null,
    setStateAsync: async (
      id: string,
      val: unknown,
      ack: boolean,
    ) => {
      states.set(id, { val, ack });
    },
    getObjectAsync: async () => null,
    extendObjectAsync: async () => {},
  };

  function createProjector() {
    const internal = new StateProjector(
      adapter as never,
      new EventBus(),
    ) as unknown as {
      robotObjectIds: Map<string, string>;
      latestSnapshots: Map<string, unknown>;
      floorSnapshots: Map<string, Map<string, unknown>>;
      selectedFloorIds: Map<string, string>;
      roomColorWrites: Map<string, Promise<void>>;
      handleRoomColorChange(
        robotId: string,
        objectId: string,
        mapId: string,
        roomId: string,
        property: "color" | "borderColor",
        value: unknown,
      ): Promise<void>;
      readFloorRoomColors(
        base: string,
      ): Promise<Map<string, {
        color: string;
        borderColor: string;
      }>>;
      writeSnapshot(
        robotId: string,
        snapshot: { mapId: string },
        trackAsLatest?: boolean,
      ): Promise<void>;
    };

    internal.robotObjectIds.set("robot", "Robot");

    const first = {
      mapId: "1001",
      isCurrentMap: true,
      rooms: [{ id: "5" }, { id: "6" }],
    };

    const second = {
      mapId: "1002",
      isCurrentMap: false,
      rooms: [{ id: "5" }, { id: "6" }],
    };

    internal.latestSnapshots.set("robot", first);

    internal.floorSnapshots.set(
      "robot",
      new Map([
        ["1001", first],
        ["1002", second],
      ]),
    );

    internal.writeSnapshot = async (_id, snapshot) => {
      renders.push(snapshot.mapId);
    };

    return internal;
  }

  return { states, renders, createProjector };
}

void test("Room colors store individual fill and border", async () => {
  const { states, createProjector } = createRoomColorFixture();
  const p = createProjector();

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "color", "#123456",
  );

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "borderColor", "#abcdef",
  );

  const colors = await p.readFloorRoomColors(
    "devices.Robot.map.floors.1001",
  );

  assert.deepEqual(colors.get("5"), {
    color: "#123456",
    borderColor: "#abcdef",
  });

  assert.deepEqual(states.get("devices.Robot.rooms.5.color"), {
    val: "#123456",
    ack: true,
  });
});

void test("Room colors isolate identical IDs across floors", async () => {
  const { createProjector } = createRoomColorFixture();
  const p = createProjector();

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "color", "#00ff00",
  );

  p.selectedFloorIds.set("robot", "1002");

  await p.handleRoomColorChange(
    "robot", "Robot", "1002", "5", "color", "#0000ff",
  );

  const first = await p.readFloorRoomColors(
    "devices.Robot.map.floors.1001",
  );

  const second = await p.readFloorRoomColors(
    "devices.Robot.map.floors.1002",
  );

  assert.equal(first.get("5")?.color, "#00ff00");
  assert.equal(second.get("5")?.color, "#0000ff");
});

void test("Room colors survive adapter restart", async () => {
  const { createProjector } = createRoomColorFixture();

  const first = createProjector();

  await first.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "color", "#aabbcc",
  );

  const restarted = createProjector();

  const colors = await restarted.readFloorRoomColors(
    "devices.Robot.map.floors.1001",
  );

  assert.equal(colors.get("5")?.color, "#aabbcc");
});

void test("Room colors reject invalid input", async () => {
  const { states, createProjector } = createRoomColorFixture();
  const p = createProjector();

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "color", "#112233",
  );

  for (const invalid of ["red", "#xxx", "#123", 123, null]) {
    await p.handleRoomColorChange(
      "robot", "Robot", "1001", "5", "color", invalid,
    );

    assert.deepEqual(states.get("devices.Robot.rooms.5.color"), {
      val: "#112233",
      ack: true,
    });
  }
});

void test("Room colors reset independently", async () => {
  const { createProjector } = createRoomColorFixture();
  const p = createProjector();

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "color", "#112233",
  );

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "borderColor", "#445566",
  );

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "color", "",
  );

  const base = "devices.Robot.map.floors.1001";
  const partial = await p.readFloorRoomColors(base);

  assert.equal(partial.get("5")?.color, "");
  assert.equal(partial.get("5")?.borderColor, "#445566");

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "borderColor", "",
  );

  const reset = await p.readFloorRoomColors(base);
  assert.equal(reset.has("5"), false);
});

void test("Room colors preserve concurrent writes", async () => {
  const { createProjector } = createRoomColorFixture();
  const p = createProjector();

  await Promise.all([
    p.handleRoomColorChange(
      "robot", "Robot", "1001", "5", "color", "#111111",
    ),
    p.handleRoomColorChange(
      "robot", "Robot", "1001", "5", "borderColor", "#222222",
    ),
    p.handleRoomColorChange(
      "robot", "Robot", "1001", "6", "color", "#333333",
    ),
  ]);

  const colors = await p.readFloorRoomColors(
    "devices.Robot.map.floors.1001",
  );

  assert.equal(colors.get("5")?.color, "#111111");
  assert.equal(colors.get("5")?.borderColor, "#222222");
  assert.equal(colors.get("6")?.color, "#333333");
  assert.equal(p.roomColorWrites.size, 0);
});

void test("Room colors ignore corrupted stored JSON", async () => {
  const { states, createProjector } = createRoomColorFixture();
  const p = createProjector();

  states.set("devices.Robot.map.floors.1001.roomColors", {
    val: "{invalid-json",
    ack: true,
  });

  const colors = await p.readFloorRoomColors(
    "devices.Robot.map.floors.1001",
  );

  assert.equal(colors.size, 0);
});

void test("Room colors refresh only displayed floor", async () => {
  const { renders, createProjector } = createRoomColorFixture();
  const p = createProjector();

  p.selectedFloorIds.set("robot", "1002");

  await p.handleRoomColorChange(
    "robot", "Robot", "1001", "5", "color", "#111111",
  );

  assert.equal(renders.length, 0);

  await p.handleRoomColorChange(
    "robot", "Robot", "1002", "5", "color", "#222222",
  );

  assert.deepEqual(renders, ["1002"]);
});


function createColorRenderTest() {
  const states = new Map<string, {
    val: unknown;
    ack: boolean;
  }>();

  const adapter = {
    namespace: "ecovacs-deebot2.0",
    config: {},
    log: { warn: () => {}, debug: () => {}, info: () => {} },
    getStateAsync: async (id: string) => states.get(id) ?? null,
    getObjectAsync: async () => null,
    getForeignObjectsAsync: async () => ({}),
    extendObjectAsync: async () => {},
    setStateAsync: async (
      id: string, val: unknown, ack: boolean,
    ) => {
      states.set(id, { val, ack });
    },
  };

  const p = new StateProjector(
    adapter as never, new EventBus(),
  ) as unknown as {
    robotObjectIds: Map<string, string>;
    latestSnapshots: Map<string, unknown>;
    floorSnapshots: Map<string, Map<string, unknown>>;
    trails: Map<string, { x: number; y: number }[]>;
    updateMapStatus(): Promise<void>;
    handleRoomColorChange(
      robotId: string, objectId: string, mapId: string,
      roomId: string, key: string, value: string,
    ): Promise<void>;
    selectDisplayedFloor(
      robotId: string, objectId: string, mapId: string,
    ): Promise<void>;
  };

  p.robotObjectIds.set("robot", "Robot");
  p.updateMapStatus = async () => {};

  const floor = (mapId: string) => ({
    robotId: "robot",
    mapId,
    isCurrentMap: mapId === "1001",
    revision: 1,
    rooms: [{
      id: "5",
      ecovacsName: "Kitchen",
      displayName: "Kitchen",
      polygon: [
        { x: 0, y: 0 }, { x: 300, y: 0 },
        { x: 300, y: 200 }, { x: 0, y: 200 },
      ],
      center: { x: 150, y: 100 },
      groupId: null,
    }],
    robotPosition: { x: 100, y: 100 },
    dockPosition: { x: 0, y: 0 },
    svg: "",
    updatedAt: new Date().toISOString(),
  });

  const first = floor("1001");

  p.latestSnapshots.set("robot", first);
  p.floorSnapshots.set("robot", new Map([
    ["1001", first],
    ["1002", floor("1002")],
  ]));

  const read = (key: string) =>
    String(states.get("devices.Robot.map." + key)?.val ?? "");

  const change = (key: string, value: string, mapId = "1001") =>
    p.handleRoomColorChange(
      "robot", "Robot", mapId, "5", key, value,
    );

  const select = (mapId: string) =>
    p.selectDisplayedFloor("robot", "Robot", mapId);

  return { p, states, read, change, select };
}

void test("Room rendering custom fill", async () => {
  const { change, read } = createColorRenderTest();

  await change("color", "#123456");

  for (const key of ["svg", "html", "floors.1001.svg", "floors.1001.html"]) {
    assert.match(read(key), /fill="#123456"/);
    assert.match(read(key), /Kitchen/);
  }
});

void test("Room rendering custom border", async () => {
  const { change, read } = createColorRenderTest();

  await change("borderColor", "#abcdef");

  for (const key of ["svg", "html", "floors.1001.svg", "floors.1001.html"]) {
    assert.match(read(key), /stroke="#abcdef"/);
  }
});

void test("Room rendering immediate refresh", async () => {
  const { change, read } = createColorRenderTest();

  await change("color", "#112233");
  assert.match(read("svg"), /fill="#112233"/);

  await change("color", "#445566");
  assert.match(read("svg"), /fill="#445566"/);
  assert.match(read("html"), /fill="#445566"/);
  assert.ok(!read("svg").includes('fill="#112233"'));
});

void test("Room rendering automatic color reset", async () => {
  const { change, read } = createColorRenderTest();

  await change("color", "#112233");
  await change("borderColor", "#abcdef");
  await change("color", "");
  await change("borderColor", "");

  assert.match(read("svg"), /fill="#3f5944"/);
  assert.match(read("svg"), /stroke="#35b44a"/);

  const rooms = JSON.parse(read("rooms"));
  assert.equal("color" in rooms[0], false);
  assert.equal("borderColor" in rooms[0], false);
});

void test("Room rendering floor switch", async () => {
  const { change, read, select, states } = createColorRenderTest();

  await change("color", "#00ff00");
  await select("1002");
  await change("color", "#0000ff", "1002");

  assert.match(read("svg"), /fill="#0000ff"/);

  await select("1001");

  assert.match(read("svg"), /fill="#00ff00"/);
  assert.match(read("html"), /fill="#00ff00"/);
  assert.equal(
    states.get("devices.Robot.rooms.5.color")?.val,
    "#00ff00",
  );

  await select("1002");

  assert.match(read("svg"), /fill="#0000ff"/);
  assert.match(read("floors.1001.svg"), /fill="#00ff00"/);
  assert.match(read("floors.1002.svg"), /fill="#0000ff"/);
});

void test("Room rendering preserves cleaning trail", async () => {
  const { p, change, read } = createColorRenderTest();

  const points = [
    { x: 10, y: 20 },
    { x: 50, y: 80 },
    { x: 100, y: 100 },
  ];

  p.trails.set("robot", points);

  await change("color", "#123456");
  await change("borderColor", "#abcdef");

  assert.match(read("svg"), /class="cleaning-trail"/);
  assert.match(read("html"), /class="cleaning-trail"/);
  assert.deepEqual(JSON.parse(read("trail")), points);
  assert.equal(p.trails.get("robot")?.length, 3);
  assert.match(read("svg"), /fill="#123456"/);
  assert.match(read("svg"), /stroke="#abcdef"/);
});


function createRoomAppearanceTest() {
  const fixture = createColorRenderTest();

  const internal = fixture.p as unknown as {
    handleAppearanceChange(
      robotId: string,
      objectId: string,
      property: string,
      value: unknown,
    ): Promise<void>;
  };

  const appearance = (property: string, value: unknown) =>
    internal.handleAppearanceChange(
      "robot", "Robot", property, value,
    );

  const roomPath = (key = "svg") =>
    fixture.read(key).match(
      /<path data-room-id="5"[^>]*>/,
    )?.[0] ?? "";

  return { ...fixture, appearance, roomPath };
}

void test("Room appearance default values", async () => {
  const { states, createProjector } =
    createTrailAppearanceFixture();

  const p = createProjector();

  await p.createAppearanceObjects(
    { id: "robot", raw: {} }, "Robot",
  );

  const base = "devices.Robot.appearance.";

  assert.deepEqual(states.get(base + "roomOpacity"), {
    val: 100,
    ack: true,
  });

  assert.deepEqual(states.get(base + "roomBorderWidth"), {
    val: 1.5,
    ack: true,
  });
});

void test("Room appearance custom opacity", async () => {
  const { appearance, roomPath } = createRoomAppearanceTest();

  await appearance("roomOpacity", 65);

  assert.match(roomPath(), /fill-opacity="0\.65"/);
  assert.match(roomPath("html"), /fill-opacity="0\.65"/);
});

void test("Room appearance fully transparent rooms", async () => {
  const { appearance, roomPath } = createRoomAppearanceTest();

  await appearance("roomOpacity", 0);

  assert.match(roomPath(), /fill-opacity="0"/);
  assert.match(roomPath(), /stroke-width="1\.5"/);
});

void test("Room appearance full opacity restores defaults", async () => {
  const { appearance, roomPath } = createRoomAppearanceTest();

  await appearance("roomOpacity", 50);
  assert.match(roomPath(), /fill-opacity="0\.5"/);

  await appearance("roomOpacity", 100);

  assert.ok(roomPath().length > 0);
  assert.ok(!roomPath().includes("fill-opacity="));
});

void test("Room appearance custom border width", async () => {
  const { appearance, roomPath } = createRoomAppearanceTest();

  await appearance("roomBorderWidth", 3.5);

  assert.match(roomPath(), /stroke-width="3\.5"/);
  assert.match(roomPath("html"), /stroke-width="3\.5"/);
});

void test("Room appearance hidden borders", async () => {
  const { appearance, roomPath } = createRoomAppearanceTest();

  await appearance("roomBorderWidth", 0);

  assert.match(roomPath(), /stroke-width="0"/);
  assert.match(roomPath(), /fill="#3f5944"/);
});

void test("Room appearance validates numeric limits", async () => {
  const { appearance, states } = createRoomAppearanceTest();

  const base = "devices.Robot.appearance.";

  for (const [key, input, expected] of [
    ["roomOpacity", -10, 0],
    ["roomOpacity", 150, 100],
    ["roomOpacity", NaN, 100],
    ["roomBorderWidth", -2, 0],
    ["roomBorderWidth", 25, 10],
    ["roomBorderWidth", Infinity, 1.5],
  ] as const) {
    await appearance(key, input);

    assert.deepEqual(states.get(base + key), {
      val: expected,
      ack: true,
    });
  }
});

void test("Room appearance preserves individual colors", async () => {
  const { appearance, change, roomPath } =
    createRoomAppearanceTest();

  await change("color", "#123456");
  await change("borderColor", "#abcdef");

  await appearance("roomOpacity", 70);
  await appearance("roomBorderWidth", 2.5);

  assert.match(roomPath(), /fill="#123456"/);
  assert.match(roomPath(), /stroke="#abcdef"/);
  assert.match(roomPath(), /fill-opacity="0\.7"/);
  assert.match(roomPath(), /stroke-width="2\.5"/);
});

void test("Room appearance preserves cleaning trail", async () => {
  const { p, appearance, read } = createRoomAppearanceTest();

  const points = [
    { x: 10, y: 20 },
    { x: 50, y: 80 },
    { x: 100, y: 100 },
  ];

  p.trails.set("robot", points);

  await appearance("roomOpacity", 25);
  await appearance("roomBorderWidth", 4);

  assert.match(read("svg"), /class="cleaning-trail"/);
  assert.match(read("html"), /class="cleaning-trail"/);

  assert.deepEqual(JSON.parse(read("trail")), points);
});

void test("Room appearance survives adapter restart", async () => {
  const { createProjector } = createTrailAppearanceFixture();

  const first = createProjector();
  const robot = { id: "robot", raw: {} };

  await first.createAppearanceObjects(robot, "Robot");

  await first.handleAppearanceChange(
    "robot", "Robot", "roomOpacity", 65,
  );

  await first.handleAppearanceChange(
    "robot", "Robot", "roomBorderWidth", 0,
  );

  const restarted = createProjector();

  await restarted.createAppearanceObjects(robot, "Robot");

  const settings = restarted.appearances.get("robot") as
    unknown as {
      roomOpacity: number;
      roomBorderWidth: number;
    };

  assert.equal(settings.roomOpacity, 65);
  assert.equal(settings.roomBorderWidth, 0);
});


void test("Room labels default settings", async () => {
  const { states, createProjector } =
    createTrailAppearanceFixture();

  const p = createProjector();

  await p.createAppearanceObjects(
    { id: "robot", raw: {} }, "Robot",
  );

  const base = "devices.Robot.appearance.";

  for (const [key, value] of [
    ["roomLabelColor", ""],
    ["roomLabelSize", 100],
    ["roomLabelsVisible", true],
    ["roomLabelOutlineColor", "#000000"],
    ["roomLabelOutlineWidth", 0],
  ] as const) {
    assert.deepEqual(states.get(base + key), {
      val: value,
      ack: true,
    });
  }
});

void test("Room labels custom font color", async () => {
  const { appearance, read } = createRoomAppearanceTest();

  await appearance("roomLabelColor", "#abcdef");

  for (const key of ["svg", "html"]) {
    assert.match(read(key), /<text[^>]*fill="#abcdef"/);
  }
});

void test("Room labels restore inherited color", async () => {
  const { appearance, read } = createRoomAppearanceTest();

  await appearance("roomLabelColor", "#123456");
  await appearance("roomLabelColor", "");

  assert.match(read("svg"), /<text[^>]*fill="currentColor"/);
});

void test("Room labels custom font size", async () => {
  const { appearance, read } = createRoomAppearanceTest();

  await appearance("roomLabelSize", 100);

  const before = Number(
    read("svg").match(/font-size="([\d.]+)em"/)?.[1],
  );

  await appearance("roomLabelSize", 150);

  const after = Number(
    read("svg").match(/font-size="([\d.]+)em"/)?.[1],
  );

  assert.ok(Number.isFinite(before));
  assert.ok(Number.isFinite(after));
  assert.ok(Math.abs(after - before * 1.5) < 0.01);
});

void test("Room labels visibility toggle", async () => {
  const { appearance, read } = createRoomAppearanceTest();

  await appearance("roomLabelsVisible", false);

  assert.ok(!read("svg").includes("<text"));
  assert.ok(!read("html").includes("<text"));

  assert.match(read("svg"), /data-room-id="5"/);

  await appearance("roomLabelsVisible", true);

  assert.match(read("svg"), /<text/);
  assert.match(read("html"), />Kitchen<\/text>/);
});

void test("Room labels custom outline", async () => {
  const { appearance, read } = createRoomAppearanceTest();

  await appearance("roomLabelOutlineColor", "#112233");
  await appearance("roomLabelOutlineWidth", 2.5);

  for (const key of ["svg", "html"]) {
    const label = read(key).match(/<text[^>]*>/)?.[0] ?? "";

    assert.match(label, /stroke="#112233"/);
    assert.match(label, /stroke-width="2\.5"/);
    assert.match(label, /paint-order="stroke fill"/);
  }
});

void test("Room labels disable outline", async () => {
  const { appearance, read } = createRoomAppearanceTest();

  await appearance("roomLabelOutlineWidth", 3);
  await appearance("roomLabelOutlineWidth", 0);

  const label = read("svg").match(/<text[^>]*>/)?.[0] ?? "";

  assert.ok(label.length > 0);
  assert.ok(!label.includes("stroke-width="));
  assert.ok(!label.includes("paint-order="));
});

void test("Room labels validate invalid settings", async () => {
  const { appearance, states } = createRoomAppearanceTest();

  const base = "devices.Robot.appearance.";

  for (const [key, input, expected] of [
    ["roomLabelColor", "invalid", ""],
    ["roomLabelOutlineColor", "invalid", "#000000"],
    ["roomLabelSize", 10, 50],
    ["roomLabelSize", 500, 200],
    ["roomLabelSize", NaN, 100],
    ["roomLabelOutlineWidth", -2, 0],
    ["roomLabelOutlineWidth", 50, 5],
    ["roomLabelOutlineWidth", Infinity, 0],
  ] as const) {
    await appearance(key, input);

    assert.deepEqual(states.get(base + key), {
      val: expected,
      ack: true,
    });
  }
});

void test("Room labels remain horizontal after rotation", async () => {
  const { p, appearance, read } = createRoomAppearanceTest();

  const internal = p as unknown as {
    rotations: Map<string, number>;
  };

  for (const rotation of [0, 90, 180, 270]) {
    internal.rotations.set("robot", rotation);

    await appearance("roomLabelColor", "#ffffff");

    const label = read("svg").match(/<text[^>]*>/)?.[0] ?? "";

    assert.ok(label.includes(`rotate(${-rotation} `));
    assert.match(label, /fill="#ffffff"/);
  }
});

void test("Room labels survive adapter restart", async () => {
  const { createProjector } = createTrailAppearanceFixture();

  const first = createProjector();
  const robot = { id: "robot", raw: {} };

  await first.createAppearanceObjects(robot, "Robot");

  const settings = [
    ["roomLabelColor", "#abcdef"],
    ["roomLabelSize", 130],
    ["roomLabelsVisible", false],
    ["roomLabelOutlineColor", "#112233"],
    ["roomLabelOutlineWidth", 2.5],
  ] as const;

  for (const [key, value] of settings) {
    await first.handleAppearanceChange(
      "robot", "Robot", key, value,
    );
  }

  const restarted = createProjector();

  await restarted.createAppearanceObjects(robot, "Robot");

  const restored = restarted.appearances.get("robot") as
    unknown as Record<string, unknown>;

  for (const [key, value] of settings) {
    assert.equal(restored[key], value);
  }
});

void test("Map lines stored per robot and restored", async () => {
  const { states, createProjector } = createTrailAppearanceFixture();
  const first = createProjector();
  const robot = { id: "robot", raw: {} };
  await first.createAppearanceObjects(robot, "Robot");
  for (const [key, def, val] of [
    ["outlineColor", "#64748b", "#123456"],
    ["outlineWidth", 2, 0],
    ["blockLineColor", "#ef4444", "#abcdef"],
    ["blockLineWidth", 2, 3.5],
  ] as const) {
    const path = "devices.Robot.appearance." + key;
    assert.equal(states.get(path)?.val, def);
    await first.handleAppearanceChange("robot", "Robot", key, val);
    assert.deepEqual(states.get(path), { val, ack: true });
  }
  const next = createProjector();
  await next.createAppearanceObjects(robot, "Robot");
  await next.createAppearanceObjects({ id: "other", raw: {} }, "Other");
  const saved = next.appearances.get("robot") as unknown as Record<string, unknown>;
  assert.equal(saved.outlineColor, "#123456");
  assert.equal(saved.outlineWidth, 0);
  assert.equal(saved.blockLineColor, "#abcdef");
  assert.equal(saved.blockLineWidth, 3.5);
  assert.equal(states.get("devices.Other.appearance.outlineWidth")?.val, 2);
});

void test("Map lines update both floors without changing selected map", async () => {
  const { p, appearance, read } = createRoomAppearanceTest();

  const floors = p.floorSnapshots.get("robot");
  assert.ok(floors);

  const first = floors.get("1001");
  const second = floors.get("1002");

  assert.ok(first);
  assert.ok(second);
  const points = [[{ x: 0, y: 0 }, { x: 120, y: 80 }]];
  for (const floor of [first, second]) {
    Object.assign(floor, { outlines: points, blockLines: points });
  }
  await appearance("outlineColor", "#112233");
  await appearance("blockLineWidth", 4.5);
  for (const key of ["svg", "html", "floors.1001.svg", "floors.1002.html"]) {
    assert.match(read(key), /class="map-outline"[^>]*stroke="#112233"/);
    assert.match(read(key), /class="map-block-line"[^>]*stroke-width="4\.5"/);
  }
  await appearance("outlineWidth", 0);
  assert.ok(!read("svg").includes('class="map-outline"'));
  assert.ok(!read("floors.1002.svg").includes('class="map-outline"'));
  assert.match(read("svg"), /class="map-block-line"/);
  assert.equal(read("id"), "1001");
  assert.deepEqual(JSON.parse(read("snapshot")).outlines, points);
});

function beta7Follow() {
  const { p, read, select } = createColorRenderTest();
  const api = p as unknown as {
    handleStateChange(id: string, state: { val: boolean; ack: boolean }): Promise<void>;
    setMapSnapshot(id: string, snapshot: unknown): Promise<void>;
    cleaningActive: Set<string>;
    returningActive: Set<string>;
    runtimeStatuses: Map<string, { clean: string; station: string }>;
    addTrailPoint(id: string, point: { x: number; y: number }): void;
  };
  const follow = (val: boolean, ack = false) => api.handleStateChange(
    "ecovacs-deebot2.0.devices.Robot.map.multiFloor.autoFollow", { val, ack },
  );
  return { p, api, read, select, follow };
}

void test("Beta7 follow restores the current map immediately", async () => {
  const { read, select, follow } = beta7Follow();
  await select("1002");
  assert.equal(read("multiFloor.autoFollow"), "false");
  assert.equal(read("id"), "1002");
  await follow(true);
  assert.equal(read("multiFloor.selectedId"), "");
  assert.equal(read("multiFloor.autoFollow"), "true");
  assert.equal(read("id"), "1001");
  assert.equal(read("floors.1002.select"), "false");
});

void test("Beta7 follow pins the displayed floor and ignores ACK", async () => {
  const { read, follow } = beta7Follow();
  await follow(false);
  await follow(true, true);
  assert.equal(read("multiFloor.selectedId"), "1001");
  assert.equal(read("multiFloor.autoFollow"), "false");
});

void test("Beta7 follow switches in both directions and keeps manual selection", async () => {
  const { p, api, read, follow } = beta7Follow();
  const floors = p.floorSnapshots.get("robot")!;
  const send = async (id: string, active: boolean) => {
    await api.setMapSnapshot("robot", {
      ...(floors.get(id) as object), isCurrentMap: active,
    });
  };
  await follow(true);
  await send("1002", true);
  assert.equal(read("multiFloor.activeId"), "1002");
  await send("1001", false);
  assert.equal(read("id"), "1002");
  await follow(false);
  await send("1002", false);
  await send("1001", true);
  assert.equal(read("id"), "1002");
  assert.equal(read("multiFloor.activeId"), "1001");
  await follow(true);
  assert.equal(read("id"), "1001");
});

void test("Beta7 station jitter pauses trail without deleting it", () => {
  const { p, api } = beta7Follow();
  api.returningActive.add("robot");
  api.runtimeStatuses.set("robot", { clean: "returning", station: "washing" });
  p.trails.set("robot", [{ x: 1, y: 1 }]);
  api.addTrailPoint("robot", { x: 4, y: 8 });
  assert.equal(p.trails.get("robot")?.length, 1);
  api.runtimeStatuses.set("robot", { clean: "cleaning", station: "idle" });
  api.addTrailPoint("robot", { x: 8, y: 9 });
  assert.equal(p.trails.get("robot")?.length, 2);
});

function beta7Transport() {
  const calls: string[] = [];
  const values = new Map<string, unknown>();
  const bot = Object.assign(new EventEmitter(), {
    deviceClass: "9eamof", is950type: () => true,
    hasMoppingSystem: () => true, mapDataObjectQueue: [],
    run: (command: string) => { calls.push(command); },
  });
  const stops = new Map<number, () => void>();
  const intervals = new Set<number>();
  let seq = 0;
  const timers = {
    setTimeout(fn: () => void) { stops.set(++seq, fn); return seq; },
    clearTimeout(id: number) { stops.delete(id); },
    setInterval() { intervals.add(++seq); return seq; },
    clearInterval(id: number) { intervals.delete(id); },
  };
  const t = new VacBotTransport(bot, undefined, timers as never);
  t.onTelemetryUpdate((k, v) => { values.set(k, v); });
  const work = (status: string) => bot.emit("WorkState", { status });
  return { bot, calls, values, stops, intervals, t, work };
}

void test("Beta7 repeated idle does not postpone polling shutdown", () => {
  const { work, stops, intervals } = beta7Transport();
  work("cleaning");
  assert.equal(intervals.size, 2);
  work("idle");
  const first = [...stops.values()][0];
  assert.ok(first);
  work("idle");
  work("charging");
  assert.equal([...stops.values()][0], first);
  first();
  assert.equal(intervals.size, 0);
});

void test("Beta7 resumed cleaning cancels the pending stop", () => {
  const { work, stops, intervals } = beta7Transport();
  work("cleaning");
  work("idle");
  work("cleaning");
  assert.equal(stops.size, 0);
  assert.equal(intervals.size, 2);
});

void test("Beta7 error polling avoids synthetic success and ignores malformed clears", () => {
  const { t, bot, calls, values } = beta7Transport();
  t.requestTelemetry();
  assert.ok(calls.includes("GetError"));
  assert.ok(!values.has("extended.errorCode"));
  bot.emit("ErrorCode", "318");
  for (const bad of [null, "", false, [], " ", "0x0"]) bot.emit("ErrorCode", bad);
  assert.equal(values.get("consumables.wasteWaterFull"), true);
  bot.emit("ErrorCode", 0);
  assert.equal(values.get("consumables.wasteWaterFull"), false);
});

void test("Beta7 runtime errors are polled at most once per minute", () => {
  const { t, calls, work } = beta7Transport();
  const api = t as unknown as { requestRuntimeStates(): void; lastRuntimeErrorRequest: number };
  work("cleaning");
  api.requestRuntimeStates();
  assert.equal(calls.filter(c => c === "GetError").length, 1);
  api.lastRuntimeErrorRequest -= 61000;
  api.requestRuntimeStates();
  assert.equal(calls.filter(c => c === "GetError").length, 2);
});

void test("Beta7 cleaning type uses fresh detailed mode and honors native stats", () => {
  const { work, bot, values } = beta7Transport();
  work("cleaning");
  bot.emit("CleanReport", "spot_area");
  bot.emit("CurrentStats", { cleanType: "", cleanedSeconds: 640 });
  assert.equal(values.get("statistics.current.cleanType"), "spot_area");
  assert.equal(values.get("statistics.current.cleanedSeconds"), 640);
  bot.emit("CurrentStats", { cleanType: "auto" });
  assert.equal(values.get("statistics.current.cleanType"), "auto");
});

void test("Beta7 old cleaning mode is discarded after return", () => {
  const { work, bot, values } = beta7Transport();
  work("cleaning");
  bot.emit("CleanReport", "custom_area");
  work("returning");
  work("cleaning");
  bot.emit("CurrentStats", { cleanType: "" });
  assert.equal(values.get("statistics.current.cleanType"), "");
});

function queueProbe() {
  const p = new StateProjector({ config: {} } as never, new EventBus()) as unknown as {
    projectMapSnapshot(robot: string, snapshot: {revision: number}): Promise<void>;
    setMapSnapshot(robot: string, snapshot: unknown): Promise<void>;
    waitingMapTail: Map<string, unknown>;
    mapProjectionQueues: Map<string, unknown>;
  };
  const writes: number[] = [];
  p.projectMapSnapshot = async (_, snapshot) => { writes.push(snapshot.revision); };
  const send = (revision: number, x = 1, mapId = "1", robot = "sky") =>
    p.setMapSnapshot(robot, { revision, updatedAt: String(revision), mapId,
      robotPosition: { x, y: 1 }, rooms: [] });
  return { p, writes, send };
}

void test("Queue probe merges only adjacent identical waiting frames", async () => {
  const { p, writes, send } = queueProbe();
  await Promise.all([send(1), send(2), send(3, 2), send(4), send(5)]);
  assert.deepEqual(writes, [2, 3, 5]);
  assert.equal(p.waitingMapTail.size, 0);
  assert.equal(p.mapProjectionQueues.size, 0);
});

void test("Queue probe isolates floors and robots", async () => {
  const { writes, send } = queueProbe();
  await Promise.all([send(1), send(2, 1, "2"), send(3, 1, "2", "luna"), send(4)]);
  assert.deepEqual(writes.sort(), [1, 2, 3, 4]);
});

void test("Queue probe retains fresh updates after a failed write", async () => {
  const { p, send } = queueProbe();
  let count = 0;
  p.projectMapSnapshot = async () => { if (!count++) throw new Error("offline"); };
  const results = await Promise.allSettled([send(1), send(2), send(3, 2)]);
  assert.deepEqual(results.map(r => r.status), ["rejected", "rejected", "fulfilled"]);
  assert.equal(p.waitingMapTail.size, 0);
  assert.equal(p.mapProjectionQueues.size, 0);
});

for (const [code, expected] of [
  [301, "FreshWaterBox empty"],
  [302, "Abwassertank voll"],
  [304, "Abwassertank fehlt"],
  [318, "Schmutzwassertank voll"],
  [500, "Ecovacs-Fehler 500"],
  [100, ""],
] as const) {
  void test("Paired error descriptions " + code, async (t) => {
    const bot = Object.assign(new EventEmitter(), {
      deviceClass: "9eamof", is950type: () => true, hasMoppingSystem: () => true,
      run: () => {}, mapDataObjectQueue: [],
    });
    const transport = new VacBotTransport(bot, undefined, testTimerService);
    t.after(async () => { await transport.disconnect(); });
    const values = new Map<string, unknown>();
    transport.onTelemetryUpdate((k,v) => { values.set(k,v); });
    bot.emit("Error", "FreshWaterBox empty");
    bot.emit("ErrorCode", "301");
    bot.emit("ErrorCode", String(code));
    assert.equal(values.get("extended.errorMessage"), expected);
    assert.equal(values.get("consumables.freshWaterEmpty"), code === 301);
    assert.equal(values.get("consumables.wasteWaterFull"), code === 302 || code === 318);
    bot.emit("Error", "New description");
    bot.emit("ErrorCode", "303");
    assert.equal(values.get("extended.errorMessage"), "New description");
  });
}
