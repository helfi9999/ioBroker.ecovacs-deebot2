/*
 * SPDX-License-Identifier: GPL-3.0-only
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SvgRenderer,
  type SvgRenderOptions,
} from "../src/map/SvgRenderer";

const renderer = new SvgRenderer();

function renderTrail(options: SvgRenderOptions = {}): string {
  return renderer.render(
    {
      robotId: "test",
      mapId: "123",
      rooms: [],
      robotPosition: { x: 100, y: 100 },
      dockPosition: { x: 0, y: 0 },
    },
    0,
    {
      trail: [
        { x: 10, y: 20 },
        { x: 30, y: 40 },
        { x: 50, y: 60 },
      ],
      ...options,
    },
  );
}

function trailElement(options: SvgRenderOptions = {}): string {
  return renderTrail(options).match(
    /<polyline class="cleaning-trail"[^>]*>/,
  )?.[0] ?? "";
}

void test("Trail appearance preserves default settings", () => {
  const trail = trailElement();

  assert.match(trail, /stroke="#ff3b30"/);
  assert.match(trail, /stroke-width="1\.5"/);
  assert.match(trail, /stroke-opacity="0\.65"/);
});

void test("Trail appearance accepts custom color", () => {
  assert.match(
    trailElement({ trailColor: "#00aaff" }),
    /stroke="#00aaff"/,
  );
});

void test("Trail appearance accepts custom width", () => {
  assert.match(
    trailElement({ trailWidth: 3.5 }),
    /stroke-width="3\.5"/,
  );
});

void test("Trail appearance accepts custom opacity", () => {
  assert.match(
    trailElement({ trailOpacity: 85 }),
    /stroke-opacity="0\.85"/,
  );
});

void test("Trail appearance supports full opacity", () => {
  assert.match(
    trailElement({ trailOpacity: 100 }),
    /stroke-opacity="1"/,
  );
});

void test("Trail appearance supports zero opacity", () => {
  assert.match(
    trailElement({ trailOpacity: 0 }),
    /stroke-opacity="0"/,
  );
});

void test("Trail appearance can hide the trail", () => {
  assert.equal(trailElement({ trailVisible: false }), "");
});

void test("Trail appearance preserves recorded coordinates", () => {
  const points = [
    { x: 10, y: 20 },
    { x: 30, y: 40 },
  ];

  const original = JSON.stringify(points);

  renderTrail({ trail: points, trailVisible: false });

  assert.equal(JSON.stringify(points), original);

  assert.match(
    trailElement({ trail: points, trailVisible: true }),
    /class="cleaning-trail"/,
  );
});

void test("Trail appearance rejects invalid colors", () => {
  for (const color of [
    "",
    "red",
    "#xyzxyz",
    "#123",
    "#12345678",
    "invalid",
  ]) {
    assert.match(
      trailElement({ trailColor: color }),
      /stroke="#ff3b30"/,
    );
  }
});

void test("Trail appearance limits excessive width", () => {
  assert.match(
    trailElement({ trailWidth: 100 }),
    /stroke-width="10"/,
  );
});

void test("Trail appearance limits negative width", () => {
  assert.match(
    trailElement({ trailWidth: -5 }),
    /stroke-width="0\.5"/,
  );
});

void test("Trail appearance rejects non-finite numbers", () => {
  const trail = trailElement({
    trailWidth: NaN,
    trailOpacity: Infinity,
  });

  assert.match(trail, /stroke-width="1\.5"/);
  assert.match(trail, /stroke-opacity="0\.65"/);
  assert.ok(!trail.includes("NaN"));
  assert.ok(!trail.includes("Infinity"));
});

void test("Trail appearance keeps robots independent", () => {
  const first = trailElement({
    trailColor: "#0000ff",
    trailWidth: 4,
  });

  const second = trailElement();

  assert.match(first, /stroke="#0000ff"/);
  assert.match(second, /stroke="#ff3b30"/);
  assert.match(second, /stroke-width="1\.5"/);
});

void test("Trail appearance preserves interactive map access", () => {
  const trail = trailElement();

  assert.match(trail, /pointer-events="none"/);
  assert.match(trail, /vector-effect="non-scaling-stroke"/);
});
