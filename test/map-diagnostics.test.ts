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
