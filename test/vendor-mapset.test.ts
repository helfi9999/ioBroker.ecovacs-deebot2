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
