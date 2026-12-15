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

void test("MQTT MapSet forwards only valid map events", async () => {
  const Protocol = ecovacsRequire("./library/950type/ecovacsMQTT_JSON");

  for (const mapsetEvent of ["error", "skip", "MapSpotAreas"]) {
    const emitted: Array<{ event: string; value: unknown }> = [];
    const mapsetData = { mapID: "test-map" };

    const protocol = Object.create(Protocol.prototype);

    protocol.vacBot = {
      handleMapSet: () => ({
        mapsetEvent,
        mapsetData,
      }),
    };

    protocol.emitMessage = (event: string, value: unknown) => {
      emitted.push({ event, value });
    };

    await protocol.handleMessage(
      "MapSet",
      {
        body: {
          code: 0,
          msg: "ok",
          data: {},
        },
      },
      "response",
    );

    if (mapsetEvent === "error" || mapsetEvent === "skip") {
      assert.deepEqual(emitted, [], `${mapsetEvent} must be ignored`);
    } else {
      assert.deepEqual(emitted, [{ event: "MapSpotAreas", value: mapsetData }]);
    }
  }
});

void test("MQTT Pos accepts valid zero coordinates and rejects invalid values", () => {
  const Protocol = ecovacsRequire("./library/950type/ecovacsMQTT_JSON");

  const cases = [
    { x: 120, y: 240, expected: true },
    { x: 0, y: 120, expected: true },
    { x: 120, y: 0, expected: true },
    { x: "0", y: "120", expected: true },
    { x: null, y: 120, expected: false },
    { x: 120, y: undefined, expected: false },
    { x: "invalid", y: 120, expected: false },
  ];

  for (const { x, y, expected } of cases) {
    const emitted: Array<{ event: string; value: unknown }> = [];
    const protocol = Object.create(Protocol.prototype);

    protocol.vacBot = {
      relocationState: null,
      deebotPosition: {
        x,
        y,
        a: 0,
        isInvalid: false,
        currentSpotAreaID: "unknown",
        currentSpotAreaName: "unknown",
        changeFlag: true,
      },
      chargePosition: { changeFlag: false },
      handlePos: () => {},
    };

    protocol.emitMessage = (event: string, value: unknown) => {
      emitted.push({ event, value });
    };

    protocol.handleMessage(
      "Pos",
      {
        body: {
          code: 0,
          msg: "ok",
          data: {},
        },
      },
      "response",
    );

    const position = emitted.find((entry) => entry.event === "Position");

    assert.equal(
      position !== undefined,
      expected,
      `Unexpected Position event for x=${String(x)}, y=${String(y)}`,
    );
  }
});

void test("MQTT MapInfo_V2 forwards valid map IDs without exposing payload", async () => {
  const Protocol = ecovacsRequire("./library/950type/ecovacsMQTT_JSON");

  for (const mid of ["test-map-v2", "", null]) {
    const emitted: Array<{ event: string; value: unknown }> = [];
    const protocol = Object.create(Protocol.prototype);

    protocol.vacBot = {
      currentMapMID: null,
      handleMapInfoV2: (payload: { mid: unknown }) => {
        protocol.vacBot.currentMapMID = payload.mid;
      },
    };

    protocol.emitMessage = (event: string, value: unknown) => {
      emitted.push({ event, value });
    };

    protocol.handleMessage(
      "MapInfo_V2",
      {
        body: {
          code: 0,
          msg: "ok",
          data: {
            mid,
            name: "PRIVATE_MAP_NAME",
            info: "PRIVATE_MAP_DATA",
          },
        },
      },
      "response",
    );

    await new Promise<void>((resolve) => setImmediate(resolve));

    assert.ok(
      emitted.some((entry) => entry.event === "MapInfo_V2"),
      "V2 map response should be observable",
    );

    const mapIdEvents = emitted.filter(
      (entry) => entry.event === "CurrentMapMID",
    );

    if (mid) {
      assert.deepEqual(mapIdEvents, [{ event: "CurrentMapMID", value: mid }]);
    } else {
      assert.deepEqual(mapIdEvents, []);
    }

    assert.doesNotMatch(
      JSON.stringify(emitted),
      /PRIVATE_MAP_NAME|PRIVATE_MAP_DATA/,
    );
  }
});


void test("T80 OMNI dispatches V2 room requests", () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");

  for (const deviceClass of ["02qwum", "9eamof", "k8qkc7"]) {
    const bot = Object.create(VacBot.prototype);
    const sent: string[] = [];

    bot.deviceClass = deviceClass;
    bot.sendCommand = (command: { name: string }) => {
      sent.push(command.name);
    };

    bot.run("GetSpotAreas", "123456789");

    assert.deepEqual(sent, ["getMapSet_V2"], deviceClass);
  }
});

void test("V2 run reports unsupported commands", () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  bot.deviceClass = "02qwum";
  bot.sendCommand = () => {
    assert.fail("Unsupported command must not be sent");
  };

  assert.equal(bot.run("UnsupportedRegressionCommand"), false);
});

void test("V2 room parser accepts missing optional fields", async () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  await bot.handleMapSet_V2({
    mid: "123456789",
    type: "ar",
    subsets: [["1", "TestRoomA", 1]],
  });

  assert.equal(bot.mapSet_V2.mid, "123456789");
  assert.equal(bot.mapSet_V2.subsets.length, 1);
  assert.equal(bot.mapSet_V2.subsets[0].mssid, "1");
  assert.equal(bot.mapSet_V2.subsets[0].name, "TestRoomA");
});

void test("Invalid V2 room response does not retain stale data", async () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  await bot.handleMapSet_V2({
    mid: "123456789",
    type: "ar",
    subsets: [
      ["1", "TestRoomA", 1, "", 0, 100, 200, "1-1-2"],
    ],
  });

  assert.equal(bot.mapSet_V2.subsets.length, 1);

  await bot.handleMapSet_V2({
    mid: "987654321",
    type: "ar",
  });

  assert.ok(
    bot.mapSet_V2 == null,
    "Invalid response must not retain previous room data",
  );
});


void test("Map lookup accepts numeric and string IDs", () => {
  const map = ecovacsRequire("./library/mapInfo");
  const entry = { mapID: "123456789" };

  assert.equal(map.getMapObject([entry], "123456789"), entry);
  assert.equal(map.getMapObject([entry], 123456789), entry);
  assert.equal(map.getMapObject([{ mapID: 123 }], "123")?.mapID, 123);
  assert.equal(map.getMapObject([entry], "999"), undefined);
  assert.equal(map.getMapObject([entry], null), undefined);
});

void test("Room lookup accepts numeric and string IDs", () => {
  const map = ecovacsRequire("./library/mapInfo");
  const room = { mapSpotAreaID: "1" };
  const maps = [{
    mapID: "123456789",
    mapSpotAreas: [room],
  }];

  assert.equal(map.getSpotAreaObject(maps, "123456789", "1"), room);
  assert.equal(map.getSpotAreaObject(maps, "123456789", 1), room);
  assert.equal(map.getSpotAreaObject(maps, 123456789, 1), room);
  assert.equal(map.getSpotAreaObject(maps, "123456789", "999"), undefined);
});

void test("Room lookup safely handles unknown maps", () => {
  const map = ecovacsRequire("./library/mapInfo");
  const maps = [{
    mapID: "123456789",
    mapSpotAreas: [],
  }];

  assert.equal(map.getSpotAreaObject(maps, "999", "1"), undefined);
  assert.equal(map.getSpotAreaObject([], "999", "1"), undefined);
});


void test("Virtual boundary lookup accepts mixed identifier types", () => {
  const map = ecovacsRequire("./library/mapInfo");
  const boundary = { mapVirtualBoundaryID: "2" };
  const maps = [{
    mapID: "123456789",
    mapVirtualBoundaries: [boundary],
  }];

  assert.equal(
    map.getVirtualBoundaryObject(maps, 123456789, 2),
    boundary,
  );
  assert.equal(
    map.getVirtualBoundaryObject(maps, "999", "2"),
    undefined,
  );
});

void test("Room queue completes with mixed identifier types", async () => {
  const VacBot = ecovacsRequire("./library/vacBot");
  const bot = Object.create(VacBot.prototype);

  bot.mapDataObject = [{
    mapID: "123456789",
    mapSpotAreas: [{ mapSpotAreaID: "1" }],
  }];

  bot.mapDataObjectQueue = [
    {
      type: "GetSpotAreaInfo",
      mapID: "123456789",
      mapSpotAreaID: "1",
    },
    {
      type: "GetSpotAreaInfo",
      mapID: "123456789",
      mapSpotAreaID: "2",
    },
  ];

  bot.handleMapDataReady = () => {};

  await bot.handleMapSpotAreaInfo({
    mapID: 123456789,
    mapSpotAreaID: 1,
    toJSON: () => ({ mapSpotAreaName: "TestRoomA" }),
  });

  assert.equal(bot.mapDataObjectQueue.length, 1);
  assert.equal(bot.mapDataObjectQueue[0].mapSpotAreaID, "2");
  assert.equal(
    bot.mapDataObject[0].mapSpotAreas[0].mapSpotAreaName,
    "TestRoomA",
  );
});

void test("Boundary timeout completes only the matching map", () => {
  const VacBot = ecovacsRequire("./library/vacBot");
  const bot = Object.create(VacBot.prototype);

  bot.mapDataObjectQueue = [
    { type: "GetVirtualBoundaries", mapID: "123456789" },
    { type: "GetVirtualBoundaries", mapID: "987654321" },
  ];

  let readyChecks = 0;
  bot.handleMapDataReady = () => {
    readyChecks++;
  };

  bot.handleZeroVirtualBoundariesForMap(123456789);

  assert.equal(bot.mapDataObjectQueue.length, 1);
  assert.equal(bot.mapDataObjectQueue[0].mapID, "987654321");
  assert.equal(readyChecks, 1);
});


const v2RoomIntegrationCases = [
  {
    name: "matching pending map",
    deviceClass: "02qwum",
    responseMapID: "123456789",
    pendingMapID: "123456789",
    expected: true,
  },
  {
    name: "mixed map identifier types",
    deviceClass: "9eamof",
    responseMapID: 123456789,
    pendingMapID: "123456789",
    expected: true,
  },
  {
    name: "different pending map",
    deviceClass: "k8qkc7",
    responseMapID: "987654321",
    pendingMapID: "123456789",
    expected: false,
  },
  {
    name: "no pending room request",
    deviceClass: "02qwum",
    responseMapID: "123456789",
    pendingMapID: null,
    expected: false,
  },
  {
    name: "unrelated robot model",
    deviceClass: "p1jij8",
    responseMapID: "123456789",
    pendingMapID: "123456789",
    expected: false,
  },
];

for (const entry of v2RoomIntegrationCases) {
  void test(`MQTT T80 V2 room integration: ${entry.name}`, async () => {
    const Protocol = ecovacsRequire(
      "./library/950type/ecovacsMQTT_JSON",
    );
    const VacBot = ecovacsRequire(
      "./library/950type_v2/vacBot",
    );

    const bot = Object.create(VacBot.prototype);
    bot.deviceClass = entry.deviceClass;
    bot.createMapDataObject = true;

    bot.mapDataObject = [{
      mapID: "123456789",
      mapSpotAreas: [],
    }];

    bot.mapDataObjectQueue = entry.pendingMapID === null
      ? []
      : [{
          type: "GetSpotAreas",
          mapID: entry.pendingMapID,
        }];

    const protocol = Object.create(Protocol.prototype);
    protocol.vacBot = bot;

    const emitted: Array<{
      event: string;
      value: any;
    }> = [];

    protocol.emitMessage = (event: string, value: any) => {
      emitted.push({ event, value });
    };

    await protocol.handleMessagePayload("MapSet_V2", {
      mid: entry.responseMapID,
      type: "ar",
      subsets: [
        ["1", "TestRoomA", 1, "", 0, 100, 200, "1-1-2"],
        ["2", "TestRoomB", 2, "", 1, 200, 300, "1-1-2"],
      ],
    });

    assert.equal(
      emitted.filter(item => item.event === "MapSet_V2").length,
      1,
      "V2 diagnostic event must be preserved",
    );

    const roomEvents = emitted.filter(
      item => item.event === "MapSpotAreas",
    );

    assert.equal(
      roomEvents.length,
      entry.expected ? 1 : 0,
    );

    if (entry.expected) {
      const roomList = roomEvents[0].value;

      assert.equal(roomList.mapID, entry.pendingMapID);

      assert.deepEqual(
        roomList.mapSpotAreas.map(
          (room: { mapSpotAreaID: unknown }) =>
            room.mapSpotAreaID,
        ),
        ["1", "2"],
      );
    }
  });
}


const v2RoomValidationCases = [
  {
    name: "valid empty room list",
    type: "ar",
    subsets: [],
    expected: [],
  },
  {
    name: "completely invalid room list",
    type: "ar",
    subsets: [null, [], [null], [""]],
    expected: null,
  },
  {
    name: "missing room list",
    type: "ar",
    subsets: undefined,
    expected: null,
  },
  {
    name: "duplicate room identifiers",
    type: "ar",
    subsets: [
      ["1", "TestRoomA", 1],
      [1, "TestRoomA", 1],
      ["2", "TestRoomB", 2],
    ],
    expected: ["1", "2"],
  },
  {
    name: "unrelated map set type",
    type: "vw",
    subsets: [["1", "TestBoundary", 1]],
    expected: null,
  },
];

for (const entry of v2RoomValidationCases) {
  void test(`MQTT T80 V2 room validation: ${entry.name}`, async () => {
    const Protocol = ecovacsRequire(
      "./library/950type/ecovacsMQTT_JSON",
    );
    const VacBot = ecovacsRequire(
      "./library/950type_v2/vacBot",
    );

    const bot = Object.create(VacBot.prototype);
    bot.deviceClass = "02qwum";
    bot.createMapDataObject = true;

    bot.mapDataObject = [{
      mapID: "123456789",
      mapSpotAreas: [{ mapSpotAreaID: "99" }],
    }];

    bot.mapDataObjectQueue = [{
      type: "GetSpotAreas",
      mapID: "123456789",
    }];

    const protocol = Object.create(Protocol.prototype);
    protocol.vacBot = bot;

    const roomEvents: any[] = [];

    protocol.emitMessage = (event: string, value: any) => {
      if (event === "MapSpotAreas") {
        roomEvents.push(value);
      }
    };

    await protocol.handleMessagePayload("MapSet_V2", {
      mid: "123456789",
      type: entry.type,
      subsets: entry.subsets,
    });

    if (entry.expected === null) {
      assert.equal(roomEvents.length, 0);
    } else {
      assert.equal(roomEvents.length, 1);
      assert.deepEqual(
        roomEvents[0].mapSpotAreas.map(
          (room: { mapSpotAreaID: unknown }) =>
            room.mapSpotAreaID,
        ),
        entry.expected,
      );
    }
  });
}


void test("V2 parser rejects partially invalid room lists", async () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  await bot.handleMapSet_V2({
    mid: "123456789",
    type: "ar",
    subsets: [
      ["1", "TestRoomA", 1],
      null,
      ["2", "TestRoomB", 2],
    ],
  });

  assert.ok(
    bot.mapSet_V2 == null,
    "Partially invalid room lists must not replace existing rooms",
  );
});

void test("V2 parser safely rejects corrupted compressed room lists", async () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  await bot.handleMapSet_V2({
    mid: "123456789",
    type: "ar",
    subsets: [["1", "TestRoomA", 1]],
  });

  assert.ok(bot.mapSet_V2);

  await assert.doesNotReject(async () => {
    await bot.handleMapSet_V2({
      mid: "123456789",
      type: "ar",
      subsets: "invalid-compressed-room-data",
    });
  });

  assert.ok(
    bot.mapSet_V2 == null,
    "Corrupted responses must not retain stale room data",
  );
});

void test("V2 parser rejects invalid room identifier types", async () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  await bot.handleMapSet_V2({
    mid: "123456789",
    type: "ar",
    subsets: [
      [true],
      [{}],
      [[]],
      [NaN],
      [Infinity],
      [1.5],
      [" "],
    ],
  });

  assert.ok(bot.mapSet_V2 == null);
});


void test("MQTT V2 concurrent room responses remain isolated", async () => {
  const Protocol = ecovacsRequire("./library/950type/ecovacsMQTT_JSON");
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");

  const bot = Object.create(VacBot.prototype);
  bot.deviceClass = "02qwum";
  bot.createMapDataObject = true;

  bot.mapDataObject = [
    { mapID: "123", mapSpotAreas: [] },
    { mapID: "456", mapSpotAreas: [] },
  ];

  bot.mapDataObjectQueue = [
    { type: "GetSpotAreas", mapID: "123" },
    { type: "GetSpotAreas", mapID: "456" },
  ];

  const protocol = Object.create(Protocol.prototype);
  protocol.vacBot = bot;

  const received: Array<{
    mapID: string;
    rooms: string[];
  }> = [];

  protocol.emitMessage = (event: string, value: any) => {
    if (event === "MapSpotAreas") {
      received.push({
        mapID: value.mapID,
        rooms: value.mapSpotAreas.map(
          (room: { mapSpotAreaID: string }) =>
            room.mapSpotAreaID,
        ),
      });
    }
  };

  await Promise.all([
    protocol.handleMessagePayload("MapSet_V2", {
      mid: "123",
      type: "ar",
      subsets: [["1", "TestRoomA", 1]],
    }),
    protocol.handleMessagePayload("MapSet_V2", {
      mid: "456",
      type: "ar",
      subsets: [["2", "TestRoomB", 2]],
    }),
  ]);

  assert.deepEqual(received, [
    { mapID: "123", rooms: ["1"] },
    { mapID: "456", rooms: ["2"] },
  ]);
});

void test("MQTT V2 concurrent invalid response cannot erase valid response", async () => {
  const Protocol = ecovacsRequire("./library/950type/ecovacsMQTT_JSON");
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");

  const bot = Object.create(VacBot.prototype);
  bot.deviceClass = "02qwum";
  bot.createMapDataObject = true;

  bot.mapDataObject = [
    { mapID: "123", mapSpotAreas: [] },
  ];

  bot.mapDataObjectQueue = [
    { type: "GetSpotAreas", mapID: "123" },
  ];

  const protocol = Object.create(Protocol.prototype);
  protocol.vacBot = bot;

  const received: string[] = [];

  protocol.emitMessage = (event: string, value: any) => {
    if (event === "MapSpotAreas") {
      received.push(value.mapID);
    }
  };

  await Promise.all([
    protocol.handleMessagePayload("MapSet_V2", {
      mid: "123",
      type: "ar",
      subsets: [["1", "TestRoomA", 1]],
    }),
    protocol.handleMessagePayload("MapSet_V2", {
      mid: "456",
      type: "ar",
      subsets: [null],
    }),
  ]);

  assert.deepEqual(received, ["123"]);
});

void test("V2 parser returns an independent result for each call", async () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  const [first, second] = await Promise.all([
    bot.handleMapSet_V2({
      mid: "123",
      type: "ar",
      subsets: [["1", "TestRoomA", 1]],
    }),
    bot.handleMapSet_V2({
      mid: "456",
      type: "ar",
      subsets: [["2", "TestRoomB", 2]],
    }),
  ]);

  assert.ok(first);
  assert.ok(second);
  assert.notEqual(first, second);
  assert.equal(first.mid, "123");
  assert.equal(second.mid, "456");
  assert.equal(first.subsets[0].mssid, "1");
  assert.equal(second.subsets[0].mssid, "2");
});


for (const mode of ["sequential", "concurrent", "refresh"]) {
  void test(`MQTT T80 repeated room responses: ${mode}`, async () => {
    const Protocol = ecovacsRequire(
      "./library/950type/ecovacsMQTT_JSON",
    );
    const VacBot = ecovacsRequire(
      "./library/950type_v2/vacBot",
    );

    const bot = Object.create(VacBot.prototype);
    bot.deviceClass = "02qwum";
    bot.createMapDataObject = true;

    bot.mapDataObject = [{
      mapID: "123",
      mapSpotAreas: [],
    }];

    bot.mapDataObjectQueue = [{
      type: "GetSpotAreas",
      mapID: "123",
    }];

    const commands: Array<{
      command: string;
      args: unknown[];
    }> = [];

    bot.run = (command: string, ...args: unknown[]) => {
      commands.push({ command, args });
    };

    const protocol = Object.create(Protocol.prototype);
    protocol.vacBot = bot;

    let roomEvents = 0;
    const processing: Promise<void>[] = [];

    protocol.emitMessage = (event: string, value: any) => {
      if (event === "MapSpotAreas") {
        roomEvents++;
        processing.push(bot.handleMapSpotAreasEvent(value));
      }
    };

    const payload = {
      mid: "123",
      type: "ar",
      subsets: [["1", "TestRoomA", 1]],
    };

    const receive = () =>
      protocol.handleMessagePayload("MapSet_V2", payload);

    if (mode === "concurrent") {
      await Promise.all([receive(), receive()]);
    } else {
      await receive();

      if (mode === "refresh") {
        bot.mapDataObjectQueue = [{
          type: "GetSpotAreas",
          mapID: "123",
        }];
      }

      await receive();
    }

    await Promise.all(processing);

    const expected = mode === "refresh" ? 2 : 1;

    assert.equal(roomEvents, expected);

    assert.equal(
      commands.filter(
        item => item.command === "GetSpotAreaInfo",
      ).length,
      expected,
    );

    assert.equal(
      commands.filter(
        item => item.command === "GetVirtualBoundaries",
      ).length,
      expected,
    );

    assert.deepEqual(bot.mapDataObjectQueue, [
      {
        type: "GetSpotAreaInfo",
        mapID: "123",
        mapSpotAreaID: "1",
      },
      {
        type: "GetVirtualBoundaries",
        mapID: "123",
      },
    ]);

    assert.equal(
      bot.mapDataObject[0].mapSpotAreas.length,
      1,
    );
  });
}


for (const complete of [true, false]) {
  void test(
    `MQTT T80 V2 room metadata reaches map data: ${complete}`,
    async () => {
      const Protocol = ecovacsRequire(
        "./library/950type/ecovacsMQTT_JSON",
      );
      const VacBot = ecovacsRequire(
        "./library/950type_v2/vacBot",
      );

      const bot = Object.create(VacBot.prototype);
      bot.deviceClass = "02qwum";
      bot.createMapDataObject = true;

      bot.mapDataObject = [{
        mapID: "123",
        mapSpotAreas: [],
      }];

      bot.mapDataObjectQueue = [{
        type: "GetSpotAreas",
        mapID: "123",
      }];

      bot.run = () => {};

      const protocol = Object.create(Protocol.prototype);
      protocol.vacBot = bot;

      const processing: Promise<void>[] = [];

      protocol.emitMessage = (event: string, value: any) => {
        if (event === "MapSpotAreas") {
          processing.push(bot.handleMapSpotAreasEvent(value));
        }
      };

      const subset = complete
        ? ["1", "TestRoomA", 1, "2-3", 0, 100, 200, "1-1-2"]
        : ["1"];

      await protocol.handleMessagePayload("MapSet_V2", {
        mid: "123",
        type: "ar",
        subsets: [subset],
      });

      await Promise.all(processing);

      const room = bot.mapDataObject[0].mapSpotAreas[0];

      assert.equal(room.mapSpotAreaID, "1");
      assert.equal(room.mapSpotAreaBoundaries, undefined);

      if (complete) {
        assert.equal(room.mapSpotAreaName, "TestRoomA");
        assert.equal(room.mapSpotAreaSubType, 1);
        assert.equal(room.mapSpotAreaSequenceNumber, 0);
        assert.equal(room.mapSpotAreaConnections, "2,3");

        assert.deepEqual(room.mapSpotAreaCleanSet, {
          cleanCount: 1,
          cleanSpeed: 3,
          waterLevel: 2,
        });
      } else {
        assert.equal(room.mapSpotAreaName, undefined);
        assert.equal(room.mapSpotAreaSubType, undefined);
        assert.equal(room.mapSpotAreaSequenceNumber, undefined);
        assert.equal(room.mapSpotAreaConnections, undefined);
        assert.equal(room.mapSpotAreaCleanSet, undefined);
      }
    },
  );
}


for (const mode of ["missing", "complete", "legacy"]) {
  void test(
    `T80 room detail merge preserves V2 metadata: ${mode}`,
    async () => {
      const VacBot = ecovacsRequire(
        "./library/950type_v2/vacBot",
      );

      const bot = Object.create(VacBot.prototype);
      bot.deviceClass = mode === "legacy"
        ? "p1jij8"
        : "02qwum";

      bot.mapSpotAreaInfos = {};

      bot.mapDataObject = [{
        mapID: "123",
        mapSpotAreas: [{
          mapSpotAreaID: "1",
          mapSpotAreaName: "TestRoomA",
          mapSpotAreaSubType: 1,
          mapSpotAreaSequenceNumber: 0,
          mapSpotAreaConnections: "2,3",
          mapSpotAreaCleanSet: {
            cleanCount: 1,
            cleanSpeed: 3,
            waterLevel: 2,
          },
        }],
      }];

      bot.mapDataObjectQueue = [{
        type: "GetSpotAreaInfo",
        mapID: "123",
        mapSpotAreaID: "1",
      }];

      bot.handleMapDataReady = () => {};

      const boundaries = "[[0,0],[100,0],[100,100],[0,100]]";

      const payload = {
        mid: "123",
        mssid: "1",
        type: "ar",
        value: boundaries,
        ...(mode === "complete" ? {
          name: "UpdatedRoom",
          subtype: 2,
          connections: "3,4",
          index: 2,
          cleanset: "2,1,3",
        } : {}),
      };

      const result = await bot.handleMapSubset(payload);

      assert.equal(
        result.mapsubsetEvent,
        "MapSpotAreaInfo",
      );

      await bot.handleMapSpotAreaInfo(
        result.mapsubsetData,
      );

      const room = bot.mapDataObject[0].mapSpotAreas[0];

      assert.equal(room.mapSpotAreaID, "1");
      assert.equal(room.mapSpotAreaBoundaries, boundaries);
      assert.equal(bot.mapDataObjectQueue.length, 0);

      if (mode === "missing") {
        assert.equal(room.mapSpotAreaName, "TestRoomA");
        assert.equal(room.mapSpotAreaSubType, 1);
        assert.equal(room.mapSpotAreaSequenceNumber, 0);
        assert.equal(room.mapSpotAreaConnections, "2,3");

        assert.deepEqual(room.mapSpotAreaCleanSet, {
          cleanCount: 1,
          cleanSpeed: 3,
          waterLevel: 2,
        });
      } else if (mode === "complete") {
        assert.equal(room.mapSpotAreaName, "UpdatedRoom");
        assert.equal(room.mapSpotAreaSubType, 2);
        assert.equal(room.mapSpotAreaSequenceNumber, 2);
        assert.equal(room.mapSpotAreaConnections, "3,4");

        assert.deepEqual(room.mapSpotAreaCleanSet, {
          cleanCount: 2,
          cleanSpeed: 3,
          waterLevel: 3,
        });
      } else {
        assert.equal(room.mapSpotAreaName, "B");
        assert.equal(room.mapSpotAreaSequenceNumber, null);
        assert.deepEqual(room.mapSpotAreaCleanSet, {});
      }
    },
  );
}


const partialCleaningCases = [
  {
    name: "missing clean count",
    cleanset: ",1,3",
    expected: { cleanCount: 1, cleanSpeed: 3, waterLevel: 3 },
  },
  {
    name: "missing water level",
    cleanset: "2,1,",
    expected: { cleanCount: 2, cleanSpeed: 3, waterLevel: 2 },
  },
  {
    name: "whitespace fields",
    cleanset: " ,1, ",
    expected: { cleanCount: 1, cleanSpeed: 3, waterLevel: 2 },
  },
  {
    name: "invalid numeric fields",
    cleanset: "invalid,1,invalid",
    expected: { cleanCount: 1, cleanSpeed: 3, waterLevel: 2 },
  },
  {
    name: "missing suction level",
    cleanset: "2,,3",
    expected: { cleanCount: 2, cleanSpeed: 3, waterLevel: 3 },
  },
];

for (const entry of partialCleaningCases) {
  void test(`T80 partial cleaning preferences: ${entry.name}`, async () => {
    const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
    const bot = Object.create(VacBot.prototype);

    bot.deviceClass = "02qwum";
    bot.mapSpotAreaInfos = {};

    bot.mapDataObject = [{
      mapID: "123",
      mapSpotAreas: [{
        mapSpotAreaID: "1",
        mapSpotAreaCleanSet: {
          cleanCount: 1,
          cleanSpeed: 3,
          waterLevel: 2,
        },
      }],
    }];

    bot.mapDataObjectQueue = [{
      type: "GetSpotAreaInfo",
      mapID: "123",
      mapSpotAreaID: "1",
    }];

    bot.handleMapDataReady = () => {};

    const result = await bot.handleMapSubset({
      mid: "123",
      mssid: "1",
      type: "ar",
      cleanset: entry.cleanset,
    });

    assert.equal(result.mapsubsetEvent, "MapSpotAreaInfo");

    await bot.handleMapSpotAreaInfo(result.mapsubsetData);

    assert.deepEqual(
      bot.mapDataObject[0].mapSpotAreas[0].mapSpotAreaCleanSet,
      entry.expected,
    );
  });
}


for (const command of ["Pause", "Stop", "Resume"]) {
  for (const t80 of [true, false]) {
    void test(
      `T80 control command uses V2: ${command}, ${t80}`,
      () => {
        const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
        const Commands = ecovacsRequire("./library/950type/command");
        const bot = Object.create(VacBot.prototype);

        bot.deviceClass = t80 ? "02qwum" : "p1jij8";
        bot.vacBotCommand = Commands;
        bot.isModelTypeAirbot = () => false;
        bot.isModelTypeX2 = () => false;

        const sent: unknown[] = [];
        bot.sendCommand = (value: unknown) => sent.push(value);

        bot.run(command);

        assert.equal(sent.length, 1);
        const actual = sent[0] as {
          name: string;
          api: string;
          args: Record<string, unknown>;
        };

        const expected = new Commands[command](
          t80 ? "clean_V2" : "clean",
        );

        const { id: actualId, ...actualArgs } = actual.args;
        const { id: expectedId, ...expectedArgs } = expected.args;

        assert.equal(typeof actualId, "string");
        assert.match(String(actualId), /^[0-9]{8}$/);
        assert.equal(typeof expectedId, "string");
        assert.equal(actual.name, expected.name);
        assert.equal(actual.api, expected.api);
        assert.deepEqual(actualArgs, expectedArgs);
      },
    );
  }
}

void test("T80 room detail timeout preserves room metadata", async () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const map = ecovacsRequire("./library/mapInfo");
  const bot = Object.create(VacBot.prototype);

  bot.deviceClass = "02qwum";
  bot.mapDataObject = [{ mapID: "123", mapSpotAreas: [] }];
  bot.mapDataObjectQueue = [
    { type: "GetSpotAreas", mapID: "123" },
  ];
  bot.mapTimeouts = new Set();
  bot.run = () => {};

  const timers: Array<{ callback: () => void; delay: number }> = [];
  bot.timerService = {
    setTimeout(callback: () => void, delay: number) {
      const timer = { callback, delay };
      timers.push(timer);
      return timer;
    },
  };

  let ready = 0;
  bot.ecovacs = {
    emit(event: string) {
      if (event === "MapDataReady") ready++;
    },
  };

  const areas = new map.EcovacsMapSpotAreas("123", "1");
  areas.push(new map.EcovacsMapSpotArea("1", {
    mapSpotAreaName: "TestRoomA",
  }));

  await bot.handleMapSpotAreasEvent(areas);

  assert.equal(ready, 0);

  const detailTimer = timers.find(timer => timer.delay === 10000);
  assert.ok(detailTimer);

  // Simulate completion of the independent boundary request.
  bot.mapDataObjectQueue = bot.mapDataObjectQueue.filter(
    (item: { type: string }) => item.type !== "GetVirtualBoundaries",
  );

  detailTimer.callback();

  assert.equal(bot.mapDataObjectQueue.length, 0);
  assert.equal(ready, 1);
  assert.equal(
    bot.mapDataObject[0].mapSpotAreas[0].mapSpotAreaName,
    "TestRoomA",
  );
  assert.equal(
    bot.mapDataObject[0].mapSpotAreas[0].mapSpotAreaBoundaries,
    undefined,
  );

  detailTimer.callback();
  assert.equal(ready, 1);
});


for (const deviceClass of ["02qwum", "9eamof", "k8qkc7", "p1jij8"]) {
  void test(`T80 custom water amount command: ${deviceClass}`, () => {
    const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
    const Commands = ecovacsRequire("./library/950type/command");
    const bot = Object.create(VacBot.prototype);

    bot.deviceClass = deviceClass;
    bot.vacBotCommand = Commands;

    const sent: any[] = [];
    bot.sendCommand = (command: unknown) => sent.push(command);

    bot.run("SetCustomWaterAmount", 30);

    if (deviceClass === "p1jij8") {
      assert.equal(sent.length, 0);
    } else {
      assert.equal(sent.length, 1);
      assert.equal(sent[0].name, "setWaterInfo");
      assert.equal(sent[0].args.customAmount, 30);
      assert.equal(sent[0].args.amount, undefined);
    }
  });
}

void test("T80 custom water amount rejects invalid values", () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  bot.deviceClass = "02qwum";
  bot.vacBotCommand = ecovacsRequire("./library/950type/command");

  const sent: any[] = [];
  bot.sendCommand = (command: unknown) => sent.push(command);

  for (const value of [-1, 51, 2.5, NaN, null, "", "30", true]) {
    bot.run("SetCustomWaterAmount", value);
  }

  assert.equal(sent.length, 0);

  bot.run("SetCustomWaterAmount", 0);
  bot.run("SetCustomWaterAmount", 50);

  assert.deepEqual(
    sent.map(command => command.args.customAmount),
    [0, 50],
  );
});

void test("T80 custom water amount report preserves classic level", () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  bot.deviceClass = "02qwum";
  bot.waterLevel = 2;

  const values: unknown[] = [];
  bot.ecovacs = {
    emit(event: string, value: unknown) {
      if (event === "CustomWaterAmount") values.push(value);
    },
  };

  bot.handleWaterInfo({ customAmount: 30, enable: 1 });

  assert.equal(bot.waterLevel, 2);
  assert.equal(bot.customWaterAmount, 30);
  assert.deepEqual(values, [30]);

  for (const value of [null, "", " ", -1, 51, true, "invalid"]) {
    bot.handleWaterInfo({ customAmount: value, enable: 1 });
  }

  assert.deepEqual(values, [30]);
  assert.equal(bot.customWaterAmount, 30);
});

void test("T80 custom water amount preserves legacy water commands", () => {
  const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
  const bot = Object.create(VacBot.prototype);

  bot.deviceClass = "p1jij8";
  bot.vacBotCommand = ecovacsRequire("./library/950type/command");

  const sent: any[] = [];
  bot.sendCommand = (command: unknown) => sent.push(command);

  bot.run("SetWaterLevel", 2);

  assert.equal(sent.length, 1);
  assert.equal(sent[0].name, "setWaterInfo");
  assert.equal(sent[0].args.amount, 2);
  assert.equal(sent[0].args.customAmount, undefined);
});


for (const deviceClass of ["ilt3k8", "lwmdoj"]) {
  void test(`X9 V2 map integration: ${deviceClass}`, async () => {
    const Protocol = ecovacsRequire("./library/950type/ecovacsMQTT_JSON");
    const VacBot = ecovacsRequire("./library/950type_v2/vacBot");

    const bot = Object.create(VacBot.prototype);
    bot.deviceClass = deviceClass;
    bot.createMapDataObject = true;
    bot.mapSpotAreaInfos = {};
    bot.mapDataObject = [{ mapID: "123", mapSpotAreas: [] }];
    bot.mapDataObjectQueue = [
      { type: "GetSpotAreas", mapID: "123" },
    ];
    bot.run = () => {};
    bot.handleMapDataReady = () => {};

    const protocol = Object.create(Protocol.prototype);
    protocol.vacBot = bot;

    const processing: Promise<void>[] = [];

    protocol.emitMessage = (event: string, value: any) => {
      if (event === "MapSpotAreas") {
        processing.push(bot.handleMapSpotAreasEvent(value));
      }
    };

    await protocol.handleMessagePayload("MapSet_V2", {
      mid: "123",
      type: "ar",
      subsets: [
        ["1", "TestRoomA", 1, "2", 0, 100, 200, "1-1-2"],
      ],
    });

    await Promise.all(processing);

    const room = bot.mapDataObject[0].mapSpotAreas[0];

    assert.ok(room);
    assert.equal(room.mapSpotAreaID, "1");
    assert.equal(room.mapSpotAreaName, "TestRoomA");

    assert.equal(
      bot.mapDataObjectQueue.some(
        (item: any) => item.type === "GetSpotAreas",
      ),
      false,
    );

    const result = await bot.handleMapSubset({
      mid: "123",
      mssid: "1",
      type: "ar",
      value: "0,0;100,0;100,100;0,100",
      cleanset: ",1,3",
    });

    await bot.handleMapSpotAreaInfo(result.mapsubsetData);

    assert.equal(room.mapSpotAreaName, "TestRoomA");
    assert.equal(room.mapSpotAreaSubType, 1);
    assert.equal(room.mapSpotAreaSequenceNumber, 0);
    assert.equal(room.mapSpotAreaBoundaries, "0,0;100,0;100,100;0,100");

    assert.deepEqual(room.mapSpotAreaCleanSet, {
      cleanCount: 1,
      cleanSpeed: 3,
      waterLevel: 3,
    });
  });

  void test(`X9 V2 room-list command: ${deviceClass}`, () => {
    const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
    const bot = Object.create(VacBot.prototype);

    bot.deviceClass = deviceClass;
    bot.vacBotCommand = ecovacsRequire("./library/950type/command");

    const sent: any[] = [];
    bot.sendCommand = (command: unknown) => sent.push(command);

    bot.run("GetSpotAreas", "123");

    assert.equal(sent.length, 1);
    assert.equal(sent[0].name.toLowerCase(), "getmapset_v2");
    assert.equal(String(sent[0].args.mid), "123");
    assert.equal(sent[0].args.type, "ar");
  });

  void test(`X9 custom water command remains disabled: ${deviceClass}`, () => {
    const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
    const bot = Object.create(VacBot.prototype);

    bot.deviceClass = deviceClass;
    bot.vacBotCommand = ecovacsRequire("./library/950type/command");

    const sent: unknown[] = [];
    bot.sendCommand = (command: unknown) => sent.push(command);

    bot.run("SetCustomWaterAmount", 30);

    assert.equal(sent.length, 0);
  });

  void test(`X9 room detail timeout: ${deviceClass}`, async () => {
    const VacBot = ecovacsRequire("./library/950type_v2/vacBot");
    const map = ecovacsRequire("./library/mapInfo");
    const bot = Object.create(VacBot.prototype);

    bot.deviceClass = deviceClass;
    bot.mapDataObject = [{ mapID: "123", mapSpotAreas: [] }];
    bot.mapDataObjectQueue = [
      { type: "GetSpotAreas", mapID: "123" },
    ];
    bot.mapTimeouts = new Set();
    bot.run = () => {};

    const timers: Array<{ callback: () => void; delay: number }> = [];

    bot.timerService = {
      setTimeout(callback: () => void, delay: number) {
        const timer = { callback, delay };
        timers.push(timer);
        return timer;
      },
    };

    let ready = 0;
    bot.ecovacs = {
      emit(event: string) {
        if (event === "MapDataReady") ready++;
      },
    };

    const areas = new map.EcovacsMapSpotAreas("123", "1");
    areas.push(new map.EcovacsMapSpotArea("1", {
      mapSpotAreaName: "TestRoomA",
    }));

    await bot.handleMapSpotAreasEvent(areas);

    const timer = timers.find(item => item.delay === 10000);
    assert.ok(timer);

    bot.mapDataObjectQueue = bot.mapDataObjectQueue.filter(
      (item: any) => item.type !== "GetVirtualBoundaries",
    );

    timer.callback();

    assert.equal(bot.mapDataObjectQueue.length, 0);
    assert.equal(ready, 1);
    assert.equal(
      bot.mapDataObject[0].mapSpotAreas[0].mapSpotAreaName,
      "TestRoomA",
    );

    timer.callback();
    assert.equal(ready, 1);
  });
}
