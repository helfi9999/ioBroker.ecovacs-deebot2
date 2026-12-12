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
