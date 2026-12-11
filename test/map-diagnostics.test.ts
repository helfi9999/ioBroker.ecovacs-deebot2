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
    for (const enabled of [false, true]) {
      if (enabled) {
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

      if (enabled) {
        assert.equal(messages.length, 1);
        assert.match(messages[0], /event=Maps/);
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
