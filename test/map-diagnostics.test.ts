/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { VacBotTransport } from "../src/ecovacs/EcovacsCloudSession";
import type { TimerService } from "../src/ecovacs/TimerService";

void test("map diagnostics are disabled unless explicitly enabled", () => {
  const previous = process.env.ECOVACS_MAP_DIAGNOSTICS;

  try {
    for (const [configured, environmentEnabled] of [
      [undefined, false],
      [undefined, true],
      [false, false],
      [false, true],
      [true, false],
      [true, true],
    ] as const) {
      const enabled = configured === true || environmentEnabled;
      if (environmentEnabled) {
        process.env.ECOVACS_MAP_DIAGNOSTICS = "1";
      } else {
        delete process.env.ECOVACS_MAP_DIAGNOSTICS;
      }

      const bot = new EventEmitter() as EventEmitter & {
        timerService?: TimerService;
        mapDataObjectQueue: Array<{ type: string }>;
        run: () => void;
      };

      bot.mapDataObjectQueue = [{ type: "GetSpotAreas" }];
      bot.run = () => {};

      const messages: string[] = [];
      const transport = new VacBotTransport(
        bot,
        (message) => messages.push(message),
        {
          setTimeout: () => undefined,
          clearTimeout: () => {},
          setInterval: () => undefined,
          clearInterval: () => {},
        },
        configured,
      );

      const payload = {
        maps: [
          {
            mapName: "PRIVATE_ROOM_NAME",
            mapSpotAreaBoundaries: "PRIVATE_COORDINATES",
          },
        ],
      };

      bot.emit("Maps", payload);
      bot.emit("MapInfo_V2", undefined);

      if (enabled) {
        assert.equal(messages.length, 2);
        assert.match(messages[0], /event=Maps/);
        assert.match(messages[1], /event=MapInfo_V2/);
        assert.match(messages[0], /maps=1/);
        assert.match(messages[0], /pending=1/);
        assert.match(messages[0], /types=GetSpotAreas/);
        assert.doesNotMatch(messages[0], /PRIVATE_ROOM_NAME/);
        assert.doesNotMatch(messages[0], /PRIVATE_COORDINATES/);
      } else {
        assert.deepEqual(messages, []);
      }

      assert.ok(transport);
    }
  } finally {
    if (previous === undefined) {
      delete process.env.ECOVACS_MAP_DIAGNOSTICS;
    } else {
      process.env.ECOVACS_MAP_DIAGNOSTICS = previous;
    }
  }
});

void test("map diagnostics report requests and retries without extra commands", () => {
  const previous = process.env.ECOVACS_MAP_DIAGNOSTICS;
  process.env.ECOVACS_MAP_DIAGNOSTICS = "1";

  try {
    const bot = new EventEmitter() as EventEmitter & {
      mapDataObjectQueue: Array<{ type: string }>;
      run: (command: string, ...args: unknown[]) => void;
    };

    const commands: string[] = [];
    const messages: string[] = [];
    const scheduled: Array<{
      callback: () => void;
      delay: number;
    }> = [];

    bot.mapDataObjectQueue = [{ type: "GetSpotAreas" }];
    bot.run = (command) => commands.push(command);

    const transport = new VacBotTransport(
      bot,
      (message) => messages.push(message),
      {
        setTimeout: (callback, delay) => {
          scheduled.push({ callback, delay });
          return scheduled.length as unknown as ioBroker.Timeout;
        },
        clearTimeout: () => {},
        setInterval: () => undefined,
        clearInterval: () => {},
      },
    );

    transport.requestMap();

    assert.deepEqual(commands, [
      "GetMaps",
      "GetMultiMapState",
      "GetChargerPos",
      "GetPosition",
    ]);
    assert.deepEqual(
      scheduled.map((timer) => timer.delay),
      [15_000, 45_000],
    );

    assert.equal(
      messages.filter((message) => message.includes("event=MapRequest")).length,
      1,
    );

    scheduled[0].callback();

    assert.equal(
      messages.filter((message) => message.includes("event=MapRetry")).length,
      1,
    );
    assert.equal(commands.length, 8);
    assert.ok(
      messages.every((message) => !message.includes("PRIVATE_COORDINATES")),
    );
  } finally {
    if (previous === undefined) {
      delete process.env.ECOVACS_MAP_DIAGNOSTICS;
    } else {
      process.env.ECOVACS_MAP_DIAGNOSTICS = previous;
    }
  }
});

void test("empty MapDataObject must not cancel map retries", () => {
  const previous = process.env.ECOVACS_MAP_DIAGNOSTICS;
  process.env.ECOVACS_MAP_DIAGNOSTICS = "1";

  try {
    const bot = new EventEmitter() as EventEmitter & {
      mapDataObjectQueue: Array<{ type: string }>;
      run: (command: string, ...args: unknown[]) => void;
    };

    const commands: string[] = [];
    const messages: string[] = [];
    const scheduled: Array<{ callback: () => void; delay: number }> = [];
    const cancelled = new Set<number>();

    bot.mapDataObjectQueue = [];
    bot.run = (command) => commands.push(command);

    const transport = new VacBotTransport(
      bot,
      (message) => messages.push(message),
      {
        setTimeout: (callback, delay) => {
          scheduled.push({ callback, delay });
          return scheduled.length as unknown as ioBroker.Timeout;
        },
        clearTimeout: (timer) => {
          cancelled.add(timer as unknown as number);
        },
        setInterval: () => undefined,
        clearInterval: () => {},
      },
    );

    transport.requestMap();
    assert.equal(scheduled.length, 2);

    bot.emit("MapDataObject", []);

    assert.equal(
      cancelled.size,
      0,
      "An empty map response must not cancel scheduled retries",
    );

    scheduled[0].callback();

    assert.equal(
      messages.filter((message) => message.includes("event=MapRetry")).length,
      1,
    );
    assert.equal(commands.length, 8);
  } finally {
    if (previous === undefined) {
      delete process.env.ECOVACS_MAP_DIAGNOSTICS;
    } else {
      process.env.ECOVACS_MAP_DIAGNOSTICS = previous;
    }
  }
});

void test("map diagnostics count valid room polygons without exposing geometry", () => {
  const previous = process.env.ECOVACS_MAP_DIAGNOSTICS;
  process.env.ECOVACS_MAP_DIAGNOSTICS = "1";

  try {
    const bot = new EventEmitter() as EventEmitter & {
      timerService?: TimerService;
      mapDataObjectQueue: Array<{ type: string }>;
      run: () => void;
    };

    bot.mapDataObjectQueue = [];
    bot.run = () => {};

    const messages: string[] = [];

    const transport = new VacBotTransport(
      bot,
      (message) => messages.push(message),
      {
        setTimeout: () => undefined,
        clearTimeout: () => {},
        setInterval: () => undefined,
        clearInterval: () => {},
      },
    );

    bot.emit("MapDataObject", [
      {
        mapID: "PRIVATE_MAP_ID",
        mapSpotAreas: [
          {
            mapSpotAreaName: "PRIVATE_ROOM_NAME",
            mapSpotAreaBoundaries: "10,20;30,20;30,40;10,40",
          },
          {
            mapSpotAreaName: "PRIVATE_SECOND_ROOM",
            mapSpotAreaBoundaries: "invalid",
          },
          {
            mapSpotAreaBoundaries: [
              { x: 1, y: 2 },
              { x: 3, y: 4 },
              { x: 5, y: 6 },
            ],
          },
        ],
      },
    ]);

    assert.equal(messages.length, 1);
    assert.match(messages[0], /event=MapDataObject/);
    assert.match(messages[0], /maps=1/);
    assert.match(messages[0], /rooms=3/);
    assert.match(messages[0], /polygons=2/);
    assert.match(messages[0], /points=7/);
    assert.doesNotMatch(messages[0], /PRIVATE_/);
    assert.doesNotMatch(messages[0], /10,20/);

    assert.ok(transport);
  } finally {
    if (previous === undefined) {
      delete process.env.ECOVACS_MAP_DIAGNOSTICS;
    } else {
      process.env.ECOVACS_MAP_DIAGNOSTICS = previous;
    }
  }
});


function createWaterIntegrationTransport() {
  const commands: unknown[][] = [];

  const bot = Object.assign(new EventEmitter(), {
    run: (command: string, ...args: unknown[]) => {
      commands.push([command, ...args]);
    },
    mapDataObjectQueue: [],
  });

  const transport = new VacBotTransport(
    bot,
    undefined,
    {
      setTimeout: () => undefined,
      clearTimeout: () => {},
      setInterval: () => undefined,
      clearInterval: () => {},
    },
  );

  return { bot, transport, commands };
}

void test("Custom water capability is detected from reports", () => {
  const { bot, transport } = createWaterIntegrationTransport();
  const received: unknown[][] = [];

  transport.onSettingUpdate((setting, value) => {
    received.push([setting, value]);
  });

  assert.equal(transport.capabilities().customWaterAmount, false);

  bot.emit("CustomWaterAmount", 30);

  assert.equal(transport.capabilities().customWaterAmount, true);
  assert.deepEqual(received, [["customWaterAmount", 30]]);

  bot.emit("WaterLevel", 2);

  assert.deepEqual(received, [
    ["customWaterAmount", 30],
    ["waterLevel", 2],
  ]);
});

void test("Custom water integration rejects malformed reports", () => {
  const { bot, transport } = createWaterIntegrationTransport();
  const received: unknown[][] = [];

  transport.onSettingUpdate((setting, value) => {
    received.push([setting, value]);
  });

  for (const value of [
    null, undefined, "", "30", true, NaN, Infinity, -1, 51, 2.5,
  ]) {
    bot.emit("CustomWaterAmount", value);
  }

  assert.equal(transport.capabilities().customWaterAmount, false);
  assert.deepEqual(received, []);

  bot.emit("CustomWaterAmount", 0);
  bot.emit("CustomWaterAmount", 50);

  assert.deepEqual(received, [
    ["customWaterAmount", 0],
    ["customWaterAmount", 50],
  ]);
});

void test("Custom water integration dispatches the correct command", async () => {
  const { bot, transport, commands } = createWaterIntegrationTransport();

  bot.emit("CustomWaterAmount", 30);

  await transport.execute({
    type: "setSetting",
    setting: "customWaterAmount",
    value: 25,
  });

  assert.ok(commands.some(command =>
    command[0] === "SetCustomWaterAmount" && command[1] === 25
  ));

  bot.emit("WaterLevel", 2);
  assert.equal(transport.capabilities().waterLevel, true);

  await transport.execute({
    type: "setSetting",
    setting: "waterLevel",
    value: 2,
  });

  assert.ok(commands.some(command =>
    command[0] === "SetWaterLevel" && command[1] === 2
  ));
});


void test("Invalid classic water reports are ignored", () => {
  const { bot, transport } = createWaterIntegrationTransport();
  const received: unknown[][] = [];

  transport.onSettingUpdate((setting, value) => {
    received.push([setting, value]);
  });

  for (const value of [
    0, "0", null, undefined, "", " ", true, -1, 5, 2.5, NaN,
  ]) {
    bot.emit("WaterLevel", value);
  }

  assert.deepEqual(received, []);

  bot.emit("WaterLevel", 2);
  bot.emit("CustomWaterAmount", 41);

  assert.deepEqual(received, [
    ["waterLevel", 2],
    ["customWaterAmount", 41],
  ]);
});


void test("Partial map data must not cancel map retries", () => {
  const bot = new EventEmitter() as EventEmitter & {
    mapDataObjectQueue: Array<{ type: string }>;
    run: (command: string) => void;
  };

  const commands: string[] = [];
  const scheduled: Array<{
    callback: () => void;
    delay: number;
  }> = [];

  const cancelled = new Set<number>();

  bot.mapDataObjectQueue = [{ type: "GetSpotAreas" }];
  bot.run = (command) => commands.push(command);

  const transport = new VacBotTransport(
    bot,
    () => {},
    {
      setTimeout: (callback, delay) => {
        scheduled.push({ callback, delay });
        return scheduled.length as unknown as ioBroker.Timeout;
      },
      clearTimeout: (timer) => {
        cancelled.add(timer as unknown as number);
      },
      setInterval: () => undefined,
      clearInterval: () => {},
    },
  );

  transport.requestMap();
  assert.equal(scheduled.length, 2);

  bot.emit("MapDataPartial", [{ mapID: "123" }]);

  assert.equal(cancelled.size, 0);

  scheduled[0].callback();

  assert.equal(commands.length, 8);

  bot.mapDataObjectQueue = [];

  bot.emit("MapDataObject", [{
    mapID: "123",
    mapSpotAreas: [],
  }]);

  assert.ok(cancelled.has(2));

  const count = commands.length;
  scheduled[1].callback();
  assert.equal(commands.length, count);
});


const testRoomPolygon = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

function createGeometryIntegrationTransport() {
  const { bot, transport } = createWaterIntegrationTransport();

  const mergedMaps = () =>
    (transport as unknown as {
      mergeV2RoomGeometry(): any[];
    }).mergeV2RoomGeometry();

  const inventory = [
    {
      mapID: "123",
      mapSpotAreas: [{
        mapSpotAreaID: "17",
        mapSpotAreaName: "TestRoom",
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

  const geometry = {
    mapID: "123",
    geometry: {
      rooms: [{
        id: "17",
        points: testRoomPolygon,
      }],
    },
  };

  return { bot, mergedMaps, inventory, geometry };
}

for (const geometryFirst of [true, false]) {
  void test(
    `V2 room geometry merges independently: ${geometryFirst}`,
    () => {
      const {
        bot, mergedMaps, inventory, geometry,
      } = createGeometryIntegrationTransport();

      if (geometryFirst) {
        bot.emit("MapGeometryV2", geometry);
        bot.emit("MapDataObject", inventory);
      } else {
        bot.emit("MapDataObject", inventory);
        bot.emit("MapGeometryV2", geometry);
      }

      const result = mergedMaps();

      assert.deepEqual(
        result[0].mapSpotAreas[0].mapSpotAreaBoundaries,
        testRoomPolygon,
      );

      assert.equal(
        result[0].mapSpotAreas[0].mapSpotAreaName,
        "TestRoom",
      );

      assert.ok(
        !("mapSpotAreaBoundaries" in
          inventory[0].mapSpotAreas[0]),
      );
    },
  );
}

void test("V2 room geometry remains isolated by floor", () => {
  const {
    bot, mergedMaps, inventory, geometry,
  } = createGeometryIntegrationTransport();

  bot.emit("MapDataObject", inventory);
  bot.emit("MapGeometryV2", geometry);

  const result = mergedMaps();

  assert.deepEqual(
    result[0].mapSpotAreas[0].mapSpotAreaBoundaries,
    testRoomPolygon,
  );

  assert.equal(
    result[1].mapSpotAreas[0].mapSpotAreaBoundaries,
    undefined,
  );
});

void test("Unmatched V2 geometry does not create rooms", () => {
  const {
    bot, mergedMaps, inventory,
  } = createGeometryIntegrationTransport();

  bot.emit("MapDataObject", inventory);

  bot.emit("MapGeometryV2", {
    mapID: "123",
    geometry: {
      rooms: [{
        id: "unknown-room",
        points: testRoomPolygon,
      }],
    },
  });

  const result = mergedMaps();

  assert.equal(result[0].mapSpotAreas.length, 1);
  assert.equal(result[0].mapSpotAreas[0].mapSpotAreaID, "17");
  assert.equal(
    result[0].mapSpotAreas[0].mapSpotAreaBoundaries,
    undefined,
  );
});

void test("Invalid V2 geometry preserves previous geometry", () => {
  const {
    bot, mergedMaps, inventory, geometry,
  } = createGeometryIntegrationTransport();

  bot.emit("MapDataObject", inventory);
  bot.emit("MapGeometryV2", geometry);

  bot.emit("MapGeometryV2", {
    mapID: "123",
    geometry: {
      rooms: [{
        id: "17",
        points: [
          { x: null, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
        ],
      }],
    },
  });

  assert.deepEqual(
    mergedMaps()[0].mapSpotAreas[0].mapSpotAreaBoundaries,
    testRoomPolygon,
  );
});

void test("V2 geometry survives partial inventory updates", () => {
  const {
    bot, mergedMaps, inventory, geometry,
  } = createGeometryIntegrationTransport();

  bot.emit("MapGeometryV2", geometry);
  bot.emit("MapDataPartial", [{ mapID: "123" }]);

  assert.equal(mergedMaps()[0].mapSpotAreas, undefined);

  bot.emit("MapDataObject", inventory);

  assert.deepEqual(
    mergedMaps()[0].mapSpotAreas[0].mapSpotAreaBoundaries,
    testRoomPolygon,
  );
});


import { EventBus } from "../src/events/EventBus";
import { MapManager } from "../src/map/MapManager";
import { SvgRenderer } from "../src/map/SvgRenderer";

for (const geometryFirst of [true, false]) {
  void test(
    `V2 room geometry reaches SVG renderer: ${geometryFirst}`,
    () => {
      const { bot, transport } =
        createWaterIntegrationTransport();

      const manager = new MapManager(new EventBus());
      const renderer = new SvgRenderer();

      const rendered = new Map<string, string>();

      transport.onMapUpdate((source) => {
        for (
          const update of
          manager.normalizeEcovacs("v2-test", source)
        ) {
          const map = manager.update(update);

          rendered.set(
            update.mapId,
            renderer.render({
              robotId: "v2-test",
              mapId: update.mapId,
              rooms: map.rooms,
              robotPosition: map.robotPosition,
              dockPosition: map.dockPosition,
            }),
          );
        }
      });

      const inventory = [
        {
          mapID: "123",
          mapSpotAreas: [{
            mapSpotAreaID: "17",
            mapSpotAreaName: "TestRoom",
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

      const geometry = {
        mapID: "123",
        geometry: {
          rooms: [{
            id: "17",
            points: [
              { x: 0, y: 0 },
              { x: 100, y: 0 },
              { x: 100, y: 100 },
              { x: 0, y: 100 },
            ],
          }],
        },
      };

      if (geometryFirst) {
        bot.emit("MapGeometryV2", geometry);
        bot.emit("MapDataObject", inventory);
      } else {
        bot.emit("MapDataObject", inventory);
        bot.emit("MapGeometryV2", geometry);
      }

      const svg = rendered.get("123");
      assert.ok(svg);

      assert.match(svg, /<svg/);
      assert.match(svg, /<path data-room-id="17"/);
      assert.match(svg, /TestRoom/);
      assert.match(svg, /M0 0 L100 0 L100 -100 L0 -100 Z/);
      assert.ok(!svg.includes("NaN"));

      const otherFloor = rendered.get("456");
      assert.ok(otherFloor);

      assert.ok(
        !otherFloor.includes('<path data-room-id="17"'),
      );
    },
  );
}


void test("V2 outlines reach the map manager without rooms", () => {
  const { bot, transport } = createWaterIntegrationTransport();
  const manager = new MapManager(new EventBus());

  transport.onMapUpdate(source => {
    for (const update of manager.normalizeEcovacs("test", source)) {
      manager.update(update);
    }
  });

  bot.emit("MapDataPartial", [{ mapID: "123" }]);

  bot.emit("MapGeometryV2", {
    mapID: "123",
    geometry: {
      rooms: [],
      outlines: [{
        id: "1",
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 200 },
        ],
      }],
    },
  });

  const snapshot = manager.get("test", "123");
  assert.ok(snapshot);
  assert.equal(snapshot.rooms.length, 0);
  assert.equal(snapshot.outlines?.length, 1);
  assert.match(snapshot.svg, /class="map-outline"/);
});

void test("Missing position coordinates never become zero", () => {
  const { bot, transport } = createWaterIntegrationTransport();

  const received: Array<{
    robotPosition: unknown;
    dockPosition: unknown;
  }> = [];

  transport.onMapUpdate(update => received.push(update));

  for (const value of [
    { x: null, y: 100 },
    { x: "", y: 100 },
    { x: true, y: 100 },
    { x: 100 },
    { x: Infinity, y: 0 },
  ]) {
    bot.emit("Position", value);
    bot.emit("ChargingPosition", value);

    assert.equal(received.at(-1)?.robotPosition, null);
    assert.equal(received.at(-1)?.dockPosition, null);
  }

  bot.emit("Position", { x: 0, y: -100 });
  bot.emit("ChargingPosition", { x: "100", y: "0" });

  assert.deepEqual(received.at(-1)?.robotPosition, {
    x: 0, y: -100,
  });

  assert.deepEqual(received.at(-1)?.dockPosition, {
    x: 100, y: 0,
  });
});


void test("Removed V2 floors lose cached geometry", () => {
  const {
    bot, mergedMaps, inventory, geometry,
  } = createGeometryIntegrationTransport();

  bot.emit("MapDataObject", inventory);
  bot.emit("MapGeometryV2", geometry);

  assert.deepEqual(
    mergedMaps()[0].mapSpotAreas[0].mapSpotAreaBoundaries,
    testRoomPolygon,
  );

  bot.emit("MapDataObject", [inventory[1]]);
  bot.emit("MapDataObject", inventory);

  assert.equal(
    mergedMaps()[0].mapSpotAreas[0].mapSpotAreaBoundaries,
    undefined,
  );
});

void test("Partial inventory does not prune V2 geometry", () => {
  const {
    bot, mergedMaps, inventory, geometry,
  } = createGeometryIntegrationTransport();

  bot.emit("MapDataObject", inventory);
  bot.emit("MapGeometryV2", geometry);
  bot.emit("MapDataPartial", [{ mapID: "456" }]);
  bot.emit("MapDataObject", inventory);

  assert.deepEqual(
    mergedMaps()[0].mapSpotAreas[0].mapSpotAreaBoundaries,
    testRoomPolygon,
  );
});

void test("Floor changes clear positions from the previous floor", () => {
  const { bot, transport } = createWaterIntegrationTransport();
  const manager = new MapManager(new EventBus());

  transport.onMapUpdate(source => {
    for (const update of manager.normalizeEcovacs("test", source)) {
      manager.update(update);
    }
  });

  bot.emit("MapDataObject", [
    { mapID: "123", mapSpotAreas: [] },
    { mapID: "456", mapSpotAreas: [] },
  ]);

  bot.emit("CurrentMapMID", "123");
  bot.emit("Position", { x: 100, y: 200 });
  bot.emit("ChargingPosition", { x: 300, y: 400 });

  assert.deepEqual(
    manager.get("test", "123")?.robotPosition,
    { x: 100, y: 200 },
  );

  bot.emit("CurrentMapMID", "123");

  assert.deepEqual(
    manager.get("test", "123")?.robotPosition,
    { x: 100, y: 200 },
  );

  bot.emit("CurrentMapMID", "456");

  assert.equal(
    manager.get("test", "456")?.robotPosition,
    null,
  );

  assert.equal(
    manager.get("test", "456")?.dockPosition,
    null,
  );

  bot.emit("Position", { x: 500, y: 600 });
  bot.emit("ChargingPosition", { x: 700, y: 800 });

  assert.deepEqual(
    manager.get("test", "456")?.robotPosition,
    { x: 500, y: 600 },
  );

  assert.deepEqual(
    manager.get("test", "456")?.dockPosition,
    { x: 700, y: 800 },
  );
});


void test("WorkState is requested only for supported models", () => {
  for (const model of [
    "02qwum", "9eamof", "k8qkc7",
    "ilt3k8", "lwmdoj", "legacy-model",
  ]) {
    const { bot, transport, commands } =
      createWaterIntegrationTransport();

    Object.assign(bot, {
      deviceClass: model,
      is950type: () => true,
    });

    transport.requestTelemetry();

    const internal = transport as unknown as {
      requestRuntimeStates(): void;
    };

    internal.requestRuntimeStates();

    const requested = commands.filter(
      command => command[0] === "GetWorkState",
    );

    assert.equal(
      requested.length,
      model === "legacy-model" ? 0 : 2,
      model,
    );

    assert.ok(commands.some(
      command => command[0] === "GetCleanState_V2",
    ));

    assert.ok(commands.some(
      command => command[0] === "GetChargeState",
    ));
  }
});

void test("WorkState fallback remains active until a valid report", () => {
  const { bot, transport } = createWaterIntegrationTransport();

  Object.assign(bot, { deviceClass: "02qwum" });

  const statuses: unknown[][] = [];

  transport.onStatusUpdate((status, source) =>
    statuses.push([status, source]),
  );

  bot.emit("WorkState", {});
  bot.emit("WorkState", { status: "unknown" });
  bot.emit("CleanReport", "auto");
  bot.emit("ChargeState", "charging");

  assert.deepEqual(statuses, [
    ["auto", "clean"],
    ["charging", "charge"],
  ]);
});

void test("Fresh WorkState suppresses conflicting legacy status reports", () => {
  const { bot, transport } = createWaterIntegrationTransport();

  Object.assign(bot, { deviceClass: "02qwum" });

  const statuses: unknown[][] = [];
  const cleanStatuses: unknown[] = [];

  transport.onStatusUpdate((status, source) =>
    statuses.push([status, source]),
  );

  transport.onTelemetryUpdate((path, value) => {
    if (path === "cleanStatus") {
      cleanStatuses.push(value);
    }
  });

  bot.emit("WorkState", {
    status: "cleaning",
    stationStatus: "idle",
  });

  bot.emit("CleanReport", "idle");
  bot.emit("ChargeState", "charging");
  bot.emit("CleanReport", "idle");

  assert.deepEqual(statuses, [
    ["cleaning", "clean"],
  ]);

  assert.deepEqual(cleanStatuses, ["cleaning"]);
});

void test("WorkState handles pause resume return and charging", () => {
  const { bot, transport } = createWaterIntegrationTransport();

  Object.assign(bot, { deviceClass: "ilt3k8" });

  const statuses: unknown[][] = [];

  transport.onStatusUpdate((status, source) =>
    statuses.push([status, source]),
  );

  for (const status of [
    "cleaning",
    "paused",
    "cleaning",
    "returning",
    "charging",
    "idle",
  ]) {
    bot.emit("WorkState", { status });
    bot.emit("CleanReport", "idle");
  }

  assert.deepEqual(statuses, [
    ["cleaning", "clean"],
    ["paused", "clean"],
    ["cleaning", "clean"],
    ["returning", "clean"],
    ["charging", "charge"],
    ["idle", "clean"],
  ]);
});

void test("Expired WorkState restores legacy status processing", () => {
  const { bot, transport } = createWaterIntegrationTransport();

  Object.assign(bot, { deviceClass: "02qwum" });

  const statuses: unknown[][] = [];

  transport.onStatusUpdate((status, source) =>
    statuses.push([status, source]),
  );

  bot.emit("WorkState", { status: "cleaning" });

  const internal = transport as unknown as {
    lastWorkState: {
      status: string;
      receivedAt: number;
    };
  };

  internal.lastWorkState.receivedAt = Date.now() - 76_000;

  bot.emit("WorkState", { status: "invalid" });
  bot.emit("CleanReport", "idle");
  bot.emit("ChargeState", "charging");

  assert.deepEqual(statuses, [
    ["cleaning", "clean"],
    ["idle", "clean"],
    ["charging", "charge"],
  ]);
});

void test("WorkState priority is isolated per supported robot", () => {
  const first = createWaterIntegrationTransport();
  const second = createWaterIntegrationTransport();
  const legacy = createWaterIntegrationTransport();

  Object.assign(first.bot, { deviceClass: "02qwum" });
  Object.assign(second.bot, { deviceClass: "9eamof" });
  Object.assign(legacy.bot, { deviceClass: "legacy-model" });

  const received: string[][] = [[], [], []];

  [first, second, legacy].forEach((item, index) => {
    item.transport.onStatusUpdate(status =>
      received[index].push(status),
    );
  });

  first.bot.emit("WorkState", { status: "cleaning" });
  legacy.bot.emit("WorkState", { status: "cleaning" });

  for (const item of [first, second, legacy]) {
    item.bot.emit("CleanReport", "idle");
  }

  assert.deepEqual(received, [
    ["cleaning"],
    ["idle"],
    ["idle"],
  ]);
});

for (const model of [
  "02qwum", "9eamof", "k8qkc7", "ilt3k8", "lwmdoj",
]) {
  void test(`WorkState charge telemetry remains consistent: ${model}`, () => {
    const { bot, transport } = createWaterIntegrationTransport();
    Object.assign(bot, { deviceClass: model });

    const chargeStatuses: unknown[] = [];

    transport.onTelemetryUpdate((path, value) => {
      if (path === "chargeStatus") {
        chargeStatuses.push(value);
      }
    });

    bot.emit("ChargeState", "charging");
    assert.deepEqual(chargeStatuses, ["charging"]);

    for (const status of [
      "cleaning", "paused", "cleaning", "returning",
    ]) {
      const count: number = chargeStatuses.length;
      bot.emit("WorkState", { status });
      bot.emit("ChargeState", "charging");

      assert.deepEqual(chargeStatuses.slice(count), ["idle"]);
    }

    bot.emit("WorkState", { status: "charging" });
    bot.emit("ChargeState", "idle");

    assert.equal(chargeStatuses.at(-1), "charging");

    bot.emit("WorkState", { status: "idle" });
    bot.emit("ChargeState", "idle");

    assert.equal(chargeStatuses.at(-1), "idle");
  });
}

void test("Legacy charge telemetry remains unchanged", () => {
  const { bot, transport } = createWaterIntegrationTransport();
  Object.assign(bot, { deviceClass: "legacy-model" });

  const chargeStatuses: unknown[] = [];

  transport.onTelemetryUpdate((path, value) => {
    if (path === "chargeStatus") {
      chargeStatuses.push(value);
    }
  });

  bot.emit("WorkState", { status: "cleaning" });
  bot.emit("ChargeState", "charging");
  bot.emit("ChargeState", "idle");

  assert.deepEqual(chargeStatuses, ["charging", "idle"]);
});

for (const model of [
  "02qwum", "9eamof", "k8qkc7", "ilt3k8", "lwmdoj",
]) {
  void test(`WorkState station gocharging indicates return: ${model}`, () => {
    const { bot, transport } = createWaterIntegrationTransport();
    Object.assign(bot, { deviceClass: model });

    const received: unknown[][] = [];

    transport.onStatusUpdate((status, source) =>
      received.push([status, source]),
    );

    bot.emit("WorkState", {
      status: "idle",
      stationStatus: "gocharging",
    });

    bot.emit("CleanReport", "idle");
    bot.emit("ChargeState", "charging");

    assert.deepEqual(received, [["returning", "clean"]]);
  });
}

for (const model of [
  "02qwum", "9eamof", "k8qkc7", "ilt3k8", "lwmdoj",
]) {
  void test(`WorkState controls auto-empty telemetry: ${model}`, () => {
    const { bot, transport } = createWaterIntegrationTransport();
    Object.assign(bot, { deviceClass: model });

    const active: unknown[] = [];
    const codes: unknown[] = [];

    transport.onTelemetryUpdate((path, value) => {
      if (path === "station.autoEmpty.stationActive") {
        active.push(value);
      }
      if (path === "station.autoEmpty.stationStatus") {
        codes.push(value);
      }
    });

    bot.emit("WorkState", {
      status: "idle", stationStatus: "gocharging",
    });
    bot.emit("WorkState", {
      status: "idle", stationStatus: "emptying",
    });
    bot.emit("AutoEmptyStatus", {
      stationActive: false, stationStatus: 0,
    });
    bot.emit("WorkState", {
      status: "idle", stationStatus: "idle",
    });
    bot.emit("AutoEmptyStatus", {
      stationActive: true, stationStatus: 1,
    });
    bot.emit("WorkState", {
      status: "idle", stationStatus: "unknown",
    });
    bot.emit("AutoEmptyStatus", { stationActive: true });

    assert.deepEqual(active, [false, true, false, true]);
    assert.deepEqual(codes, [0, 1]);
  });
}

for (const model of [
  "02qwum", "9eamof", "k8qkc7", "ilt3k8", "lwmdoj",
]) {
  void test(`WorkState washing and drying telemetry: ${model}`, () => {
    const { bot, transport } = createWaterIntegrationTransport();
    Object.assign(bot, { deviceClass: model });

    const values = new Map<string, unknown>();

    transport.onTelemetryUpdate((path, value) =>
      values.set(path, value),
    );

    const legacyIdle = {
      state: 0,
      type: 0,
      isActive: false,
      isSelfCleaning: false,
      isAirDrying: false,
    };

    bot.emit("WorkState", {
      status: "idle", stationStatus: "washing",
    });
    bot.emit("StationState", legacyIdle);

    assert.equal(values.get("extended.selfCleaningActive"), true);
    assert.equal(values.get("extended.cleaningStationActive"), true);
    assert.equal(
      values.get("extended.cleaningStation.operation"),
      "Selbstreinigung",
    );

    bot.emit("WorkState", {
      status: "idle", stationStatus: "drying",
    });
    bot.emit("StationState", legacyIdle);
    bot.emit("AirDryingState", "idle");

    assert.equal(values.get("extended.selfCleaningActive"), false);
    assert.equal(values.get("extended.airDryingActive"), true);
    assert.equal(values.get("extended.airDryingState"), "drying");
    assert.equal(values.get("extended.cleaningStation.operation"), "Trocknung");

    bot.emit("WorkState", {
      status: "idle", stationStatus: "idle",
    });

    assert.equal(values.get("extended.airDryingActive"), false);
    assert.equal(values.get("extended.cleaningStationActive"), false);
    assert.equal(values.get("extended.cleaningStation.operation"), "Inaktiv");

    // Station activity during an interrupted cleaning job.
    bot.emit("WorkState", {
      status: "cleaning", stationStatus: "washing",
    });

    assert.equal(values.get("cleanStatus"), "cleaning");
    assert.equal(values.get("extended.selfCleaningActive"), true);

    // Keep the original legacy state and type values separate.
    assert.equal(values.get("extended.cleaningStation.type"), 0);
    assert.equal(values.get("extended.cleaningStation.state"), 0);
  });
}

void test("WorkState station fallback remains available", () => {
  const { bot, transport } = createWaterIntegrationTransport();
  Object.assign(bot, { deviceClass: "ilt3k8" });

  const values = new Map<string, unknown>();
  transport.onTelemetryUpdate((path, value) =>
    values.set(path, value),
  );

  bot.emit("WorkState", {
    status: "idle", stationStatus: "drying",
  });

  assert.equal(values.get("extended.airDryingActive"), true);

  const internal = transport as unknown as {
    lastWorkState: { receivedAt: number };
  };

  internal.lastWorkState.receivedAt = Date.now() - 76_000;

  bot.emit("StationState", {
    state: 0, type: 0, isActive: false,
    isSelfCleaning: false, isAirDrying: false,
  });

  assert.equal(values.get("extended.airDryingActive"), false);
});

void test("Legacy station processing remains unchanged", () => {
  const { bot, transport } = createWaterIntegrationTransport();
  Object.assign(bot, { deviceClass: "legacy-model" });

  const values = new Map<string, unknown>();
  transport.onTelemetryUpdate((path, value) =>
    values.set(path, value),
  );

  bot.emit("WorkState", {
    status: "idle", stationStatus: "drying",
  });

  bot.emit("StationState", {
    state: 1, type: 3, isActive: true,
    isSelfCleaning: true, isAirDrying: false,
  });

  assert.equal(values.get("extended.selfCleaningActive"), true);
  assert.equal(values.get("extended.airDryingActive"), false);
  assert.equal(values.get("extended.cleaningStation.operation"), "Selbstreinigung");
});

void test("T30 no-go floor isolation, late delivery and clear",async()=>{
  const bot=Object.assign(new EventEmitter(),{deviceClass:"z4lvk7",is950type:()=>true,mapDataObjectQueue:[],run:()=>{}});
  const transport=new VacBotTransport(bot,undefined,{
    setTimeout:()=>undefined,clearTimeout:()=>{},setInterval:()=>undefined,clearInterval:()=>{},
  },false);
  const manager=new MapManager(new EventBus());
  const rendered=new Map<string,string>();
  transport.onMapUpdate(update=>{
    for(const input of manager.normalizeEcovacs("sky",update)) rendered.set(input.mapId,manager.update(input).svg);
  });
  const zones=[[{x:10,y:20},{x:30,y:20},{x:30,y:50},{x:10,y:50}]];
  bot.emit("T30Zones",{mapID:"88",zones});
  bot.emit("MapDataObject",["77","88"].map(mapID=>({mapID,mapSpotAreas:[]})));
  assert.match(rendered.get("88")??"",/map-no-go-zone/);
  assert.doesNotMatch(rendered.get("77")??"",/map-no-go-zone/);
  bot.emit("T30Zones",{mapID:"77",zones});
  assert.match(rendered.get("77")??"",/map-no-go-zone/);
  bot.emit("T30Zones",{mapID:"77",zones:[]});
  assert.doesNotMatch(rendered.get("77")??"",/map-no-go-zone/);
  assert.match(rendered.get("88")??"",/map-no-go-zone/);
  await transport.disconnect();
});
