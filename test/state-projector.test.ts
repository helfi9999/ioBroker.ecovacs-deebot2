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


for (const [model, stationFlow, dryingFlow] of [
  ["02qwum", false, false],
  ["ilt3k8", false, false],
  ["02qwum", true, false],
  ["9eamof", true, false],
  ["ilt3k8", true, true],
  ["ilt3k8", true, false],
] as const) {
  const midCycleFlow = model === "ilt3k8" && stationFlow && !dryingFlow;
  void test(
    midCycleFlow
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

      // Simulate arrival at the charging station.
      await position(0, 0);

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
