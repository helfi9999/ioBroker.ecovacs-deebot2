/*
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 */

import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import type { TimerService } from "../src/ecovacs/TimerService";

void test("adapter prevents new timers during shutdown", async () => {
  let timeoutCalls = 0;
  let intervalCalls = 0;
  let clearTimeoutCalls = 0;
  let clearIntervalCalls = 0;

  const timeoutHandle = {} as ioBroker.Timeout;
  const intervalHandle = {} as ioBroker.Interval;

  class MockAdapter {
    on(): void {}

    setTimeout(): ioBroker.Timeout {
      timeoutCalls++;
      return timeoutHandle;
    }

    setInterval(): ioBroker.Interval {
      intervalCalls++;
      return intervalHandle;
    }

    clearTimeout(): void {
      clearTimeoutCalls++;
    }

    clearInterval(): void {
      clearIntervalCalls++;
    }

    setStateAsync(): Promise<void> {
      return Promise.resolve();
    }
  }

  const modulePath = path.resolve(__dirname, "../src/main.js");
  const loader = Module as typeof Module & {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = loader._load;
  let factory: (options: object) => MockAdapter;

  try {
    loader._load = function (
      request: string,
      parent: unknown,
      isMain: boolean,
    ): unknown {
      if (request === "@iobroker/adapter-core") {
        return { Adapter: MockAdapter };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    delete require.cache[require.resolve(modulePath)];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    factory = require(modulePath) as (options: object) => MockAdapter;
  } finally {
    loader._load = originalLoad;
  }

  const adapter = factory({}) as MockAdapter & {
    session: {
      factory: { timers: TimerService };
      close: () => Promise<void>;
    };
    shuttingDown: boolean;
    onUnload: (callback: () => void) => Promise<void>;
  };

  const timers = adapter.session.factory.timers;
  const callback = (): void => {};

  assert.equal(adapter.shuttingDown, false);
  assert.equal(timers.setTimeout(callback, 100), timeoutHandle);
  assert.equal(timers.setInterval(callback, 100), intervalHandle);
  assert.equal(timeoutCalls, 1);
  assert.equal(intervalCalls, 1);

  let closeCalls = 0;
  let unloadCalls = 0;

  adapter.session.close = (): Promise<void> => {
    closeCalls++;
    assert.equal(adapter.shuttingDown, true);
    assert.equal(timers.setTimeout(callback, 100), undefined);
    assert.equal(timers.setInterval(callback, 100), undefined);
    timers.clearTimeout(timeoutHandle);
    timers.clearInterval(intervalHandle);
    return Promise.resolve();
  };

  await adapter.onUnload(() => {
    unloadCalls++;
  });

  assert.equal(timeoutCalls, 1);
  assert.equal(intervalCalls, 1);
  assert.equal(clearTimeoutCalls, 1);
  assert.equal(clearIntervalCalls, 1);
  assert.equal(closeCalls, 1);
  assert.equal(unloadCalls, 1);
  assert.equal(timers.setTimeout(callback, 100), undefined);
  assert.equal(timers.setInterval(callback, 100), undefined);
});
