/*
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 * See THIRD_PARTY_NOTICES.md for upstream components and retained notices.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { SvgRenderer } from "../src/map/SvgRenderer";

void test("SVG renderer creates clickable rooms and robot markers", () => {
  const svg = new SvgRenderer().render(
    {
      robotId: "sky-id",
      mapId: "map-1",
      robotPosition: { x: 50, y: 50 },
      dockPosition: { x: 10, y: 10 },
      rooms: [
        {
          id: "2",
          ecovacsName: "C",
          displayName: "Kinder & Spielzimmer",
          polygon: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
            { x: 0, y: 100 },
          ],
          center: { x: 50, y: 50 },
          groupId: null,
        },
      ],
    },
    90,
  );

  assert.match(svg, /^<svg/);
  assert.match(svg, /data-room-id="2"/);
  assert.match(svg, /Kinder &amp; Spielzimmer/);
  assert.match(svg, /data-marker="robot"/);
  assert.match(svg, /data-marker="dock"/);
  assert.match(svg, /data-rotation="90"/);
  assert.match(svg, /data-flip-y="true"/);
  assert.match(svg, /transform="rotate\(90 /);
  assert.match(svg, /<text[^>]+transform="rotate\(-90 50 -50\)"/);
  assert.match(svg, /width="100%" height="100%"/);
  assert.match(svg, /font-family="inherit" font-size="[\d.]+em"/);
  assert.match(svg, /fill="currentColor"/);
  assert.doesNotMatch(svg, /<rect[^>]+fill="#f8fafc"/);
  assert.doesNotMatch(svg, /Kinder & Spielzimmer/);
});

void test("rectangular maps use tight bounds and swap them when rotated", () => {
  const input = {
    robotId: "sky-id",
    mapId: "wide-map",
    robotPosition: null,
    dockPosition: null,
    rooms: [
      {
        id: "0",
        ecovacsName: "A",
        displayName: "Wohnzimmer",
        polygon: [
          { x: 0, y: 0 },
          { x: 200, y: 0 },
          { x: 200, y: 100 },
          { x: 0, y: 100 },
        ],
        center: { x: 100, y: 50 },
        groupId: null,
      },
    ],
  };
  const normal = new SvgRenderer().render(input, 0);
  const rotated = new SvgRenderer().render(input, 90);
  assert.match(normal, /viewBox="-20 -120 240 140"/);
  assert.match(normal, /font-size="0.6em"/);
  assert.match(rotated, /viewBox="30 -170 140 240"/);
});

void test("the first five rooms receive five distinct colors", () => {
  const rooms = Array.from({ length: 5 }, (_, index) => ({
    id: String(index),
    ecovacsName: String.fromCharCode(65 + index),
    displayName: `Raum ${index + 1}`,
    polygon: [
      { x: index * 20, y: 0 },
      { x: index * 20 + 15, y: 0 },
      { x: index * 20 + 15, y: 15 },
      { x: index * 20, y: 15 },
    ],
    center: { x: index * 20 + 7.5, y: 7.5 },
    groupId: null,
  }));
  const svg = new SvgRenderer().render({
    robotId: "luna-id",
    mapId: "map-2",
    robotPosition: null,
    dockPosition: null,
    rooms,
  });
  const fills = [...svg.matchAll(/<path[^>]+fill="([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.equal(new Set(fills).size, 5);
});

void test("grouped rooms share one color and one group label", () => {
  const svg = new SvgRenderer().render({
    robotId: "luna-id",
    mapId: "map-group",
    robotPosition: null,
    dockPosition: null,
    rooms: [
      {
        id: "2",
        ecovacsName: "C",
        displayName: "Kinderzimmer links",
        polygon: [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 40, y: 40 },
          { x: 0, y: 40 },
        ],
        center: { x: 20, y: 20 },
        groupId: "Kinderzimmer",
      },
      {
        id: "3",
        ecovacsName: "D",
        displayName: "Kinderzimmer rechts",
        polygon: [
          { x: 40, y: 0 },
          { x: 80, y: 0 },
          { x: 80, y: 40 },
          { x: 40, y: 40 },
        ],
        center: { x: 60, y: 20 },
        groupId: "Kinderzimmer",
      },
    ],
  });
  assert.match(svg, /class="room room-group"/);
  assert.match(svg, /data-room-group="Kinderzimmer"/);
  assert.equal([...svg.matchAll(/<text/g)].length, 1);
  assert.equal([...svg.matchAll(/<path/g)].length, 2);
  const fills = [...svg.matchAll(/<path[^>]+fill="([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.equal(new Set(fills).size, 1);
});

void test("rotation snaps to cardinal directions", () => {
  const renderer = new SvgRenderer();
  assert.equal(renderer.normalizeRotation(88), 90);
  assert.equal(renderer.normalizeRotation(181), 180);
  assert.equal(renderer.normalizeRotation(-90), 270);
});

void test("interactive SVG marks selected rooms and writes selection through VIS", () => {
  const svg = new SvgRenderer().render(
    {
      robotId: "luna",
      mapId: "map",
      robotPosition: null,
      dockPosition: null,
      rooms: [
        {
          id: "2",
          ecovacsName: "B",
          displayName: "Esszimmer",
          groupId: null,
          polygon: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
          ],
          center: { x: 60, y: 30 },
        },
      ],
    },
    0,
    {
      selectedRoomIds: ["2"],
      roomStateBase: "ecovacs-deebot2.0.devices.Luna.rooms",
    },
  );
  assert.match(svg, /class="room selected"/);
  assert.match(svg, /stroke="#ffffff"/);
  assert.match(
    svg,
    /vis\.setValue\(&apos;ecovacs-deebot2\.0\.devices\.Luna\.rooms\.2\.selected&apos;,false\)/,
  );
});

void test("active custom area is rendered on the existing map", () => {
  const svg = new SvgRenderer().render(
    {
      robotId: "sky",
      mapId: "map",
      robotPosition: null,
      dockPosition: null,
      rooms: [
        {
          id: "1",
          ecovacsName: "A",
          displayName: "Wohnzimmer",
          groupId: null,
          polygon: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
          ],
          center: { x: 60, y: 30 },
        },
      ],
    },
    0,
    {
      customArea: {
        active: true,
        values: "10,20,80,90",
        stateId: "ecovacs-deebot2.0.devices.Sky.customArea.values",
      },
    },
  );
  assert.match(svg, /class="custom-area"/);
  assert.match(svg, /x="10"/);
  assert.match(svg, /y="-90"/);
  assert.match(svg, /touch-action:none/);
  assert.match(svg, /onpointermove=/);
  assert.match(svg, /vis\.setValue/);
  assert.match(
    svg,
    /data-state-id="ecovacs-deebot2\.0\.devices\.Sky\.customArea\.values"/,
  );
  assert.equal((svg.match(/data-handle=/g) ?? []).length, 4);
});

void test("custom area drag and resize use short valid inline handlers", () => {
  const svg = new SvgRenderer().render(
    {
      robotId: "sky",
      mapId: "map",
      robotPosition: null,
      dockPosition: null,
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
    },
    0,
    {
      customArea: {
        active: true,
        values: "10,-20,80,-90",
        stateId: "robot.customArea.values",
      },
    },
  );
  const handlers = Object.fromEntries(
    ["onpointerdown", "onpointermove", "onpointerup"].map((name) => {
      const encoded = svg.match(new RegExp(`${name}="([^"]+)"`))?.[1];
      assert.ok(encoded);
      assert.ok(
        encoded.length < 1000,
        `${name} must stay short enough for VIS`,
      );
      const decoded = encoded
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
      return [name, new Function("event", "window", decoded)];
    }),
  ) as Record<
    string,
    (this: unknown, event: unknown, window: unknown) => unknown
  >;
  const writes: Array<[string, string]> = [];
  const windowMock = {
    vis: { setValue: (id: string, value: string) => writes.push([id, value]) },
  };
  const rectangle = (
    initial: Record<string, number>,
  ): {
    getAttribute: (name: string) => string | undefined;
    setAttribute: (name: string, value: unknown) => Map<string, string>;
  } => {
    const attrs = new Map(
      Object.entries(initial).map(([name, value]) => [name, String(value)]),
    );
    return {
      getAttribute: (name: string) => attrs.get(name),
      setAttribute: (name: string, value: unknown) =>
        attrs.set(name, String(value)),
    };
  };
  const rect = rectangle({ x: 10, y: 20, width: 70, height: 70 });
  const handles = Array.from({ length: 4 }, () => ({ setAttribute() {} }));
  const group = {
    ownerSVGElement: {
      createSVGPoint: () => ({
        x: 0,
        y: 0,
        matrixTransform() {
          return this;
        },
      }),
    },
    getScreenCTM: () => ({ inverse: () => ({}) }),
    getAttribute: () => "robot.customArea.values",
    querySelector: () => rect,
    querySelectorAll: () => handles,
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  const event = (
    x: number,
    y: number,
    handle: string | null = null,
    type = "pointerdown",
  ): {
    type: string;
    button: number;
    pointerId: number;
    clientX: number;
    clientY: number;
    target: { getAttribute: () => string | null };
    preventDefault: () => void;
    stopPropagation: () => void;
  } => ({
    type,
    button: 0,
    pointerId: 1,
    clientX: x,
    clientY: y,
    target: { getAttribute: () => handle },
    preventDefault() {},
    stopPropagation() {},
  });
  handlers.onpointerdown.call(group, event(10, 20, "se"), windowMock);
  handlers.onpointermove.call(group, event(30, 40), windowMock);
  assert.equal(rect.getAttribute("width"), "90");
  assert.equal(rect.getAttribute("height"), "90");
  handlers.onpointerup.call(group, event(30, 40), windowMock);
  assert.deepEqual(writes, [["robot.customArea.values", "10,-20,100,-110"]]);
});

void test("robot marker supports a relative size and custom image", () => {
  const svg = new SvgRenderer().render(
    {
      robotId: "sky",
      mapId: "map",
      robotPosition: { x: 50, y: 50 },
      dockPosition: null,
      rooms: [
        {
          id: "1",
          ecovacsName: "A",
          displayName: "Wohnzimmer",
          groupId: null,
          polygon: [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
            { x: 200, y: 100 },
          ],
          center: { x: 100, y: 30 },
        },
      ],
    },
    0,
    {
      robotSizePercent: 3,
      robotImageUrl: "https://example.test/robot.png?a=1&b=2",
    },
  );
  assert.match(svg, /class="robot"/);
  assert.match(svg, /r="6"/);
  assert.match(svg, /href="https:\/\/example\.test\/robot\.png\?a=1&amp;b=2"/);
  assert.match(svg, /clip-path="url\(#robot-clip-sky\)"/);
  assert.match(svg, /preserveAspectRatio="xMidYMid slice"/);
  assert.match(svg, /onerror="this\.style\.display=&apos;none&apos;"/);
  assert.match(svg, /fill="#263238"/);
});

void test("live cleaning trail follows map coordinates", () => {
  const svg = new SvgRenderer().render(
    {
      robotId: "sky",
      mapId: "map",
      robotPosition: { x: 80, y: 70 },
      dockPosition: null,
      rooms: [
        {
          id: "1",
          ecovacsName: "A",
          displayName: "Wohnzimmer",
          groupId: null,
          polygon: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
          ],
          center: { x: 50, y: 50 },
        },
      ],
    },
    0,
    {
      trail: [
        { x: 10, y: 20 },
        { x: 40, y: 50 },
        { x: 80, y: 70 },
      ],
    },
  );
  assert.match(svg, /class="cleaning-trail"/);
  assert.match(svg, /points="10,-20 40,-50 80,-70"/);
  assert.match(svg, /stroke="#ff3b30"/);
  assert.match(svg, /stroke-width="1\.5"/);
  assert.match(svg, /stroke-opacity="0\.65"/);
  const roomIndex = svg.indexOf('<g class="rooms">');
  const trailIndex = svg.indexOf('<polyline class="cleaning-trail"');
  const labelsIndex = svg.indexOf('<g class="room-labels">');
  const markerIndex = svg.indexOf('<g class="markers">');

  assert.ok(roomIndex >= 0);
  assert.ok(roomIndex < trailIndex);
  assert.ok(trailIndex < labelsIndex);
  assert.ok(labelsIndex < markerIndex);
  assert.match(svg, /pointer-events="none">Wohnzimmer<\/text>/);
});


void test("V2 outlines render without room metadata", () => {
  const svg = new SvgRenderer().render({
    robotId: "test",
    mapId: "123",
    rooms: [],
    robotPosition: null,
    dockPosition: null,
    outlines: [[
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 200 },
    ]],
  });

  assert.match(svg, /class="map-outline"/);
  assert.match(svg, /M0 0 L100 0 L100 -200/);
  assert.ok(!svg.includes("Keine Kartendaten"));
  assert.ok(!svg.includes("data-room-id="));
});

void test("V2 outlines preserve disconnected segments", () => {
  const svg = new SvgRenderer().render({
    robotId: "test",
    mapId: "123",
    rooms: [],
    robotPosition: null,
    dockPosition: null,
    outlines: [[
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 200, y: 100, connected: false },
      { x: 300, y: 100 },
    ]],
  });

  assert.match(svg, /M0 0 L100 0 M200 -100 L300 -100/);
});

void test("V2 block lines are not interactive rooms", () => {
  const svg = new SvgRenderer().render({
    robotId: "test",
    mapId: "123",
    rooms: [],
    robotPosition: null,
    dockPosition: null,
    blockLines: [[
      { x: 0, y: 0 },
      { x: 100, y: 100 },
    ]],
  });

  assert.match(svg, /class="map-block-line"/);
  assert.match(svg, /pointer-events="none"/);
  assert.ok(!svg.includes("data-room-id="));
});


for (const rotation of [0, 90, 180, 270]) {
  void test(
    `V2 outlines rotate with map content: ${rotation}`,
    () => {
      const renderer = new SvgRenderer();

      const input = {
        robotId: "test",
        mapId: "123",
        rooms: [],
        robotPosition: null,
        dockPosition: null,
        outlines: [[
          { x: 0, y: 0 },
          { x: 400, y: 0 },
          { x: 400, y: 200 },
          { x: 0, y: 200, connected: false },
        ]],
        blockLines: [[
          { x: 50, y: 50 },
          { x: 100, y: 100 },
        ]],
      };

      const original = JSON.stringify(input);
      const svg = renderer.render(input, rotation);

      assert.ok(svg.includes(`data-rotation="${rotation}"`));

      const group = svg.indexOf(
        `class="map-content" transform="rotate(${rotation} `,
      );

      const outline = svg.indexOf('class="map-outline"');
      const blockLine = svg.indexOf('class="map-block-line"');
      const markers = svg.indexOf('class="markers"');

      assert.ok(group >= 0);
      assert.ok(outline > group);
      assert.ok(blockLine > outline);
      assert.ok(markers > blockLine);

      assert.match(svg, /M0 0 L400 0 L400 -200 M0 -200/);
      assert.match(svg, /M50 -50 L100 -100/);

      const viewBox = svg.match(/viewBox="([^"]+)"/);
      assert.ok(viewBox);

      const [, , width, height] =
        viewBox[1].split(" ").map(Number);

      if (rotation === 90 || rotation === 270) {
        assert.ok(height > width);
      } else {
        assert.ok(width > height);
      }

      assert.ok(!svg.includes("NaN"));
      assert.equal(JSON.stringify(input), original);
    },
  );
}

for (const kind of ["outline", "blockLine"] as const) {
  const cls = kind === "outline" ? "map-outline" : "map-block-line";
  const fallback = kind === "outline" ? "#64748b" : "#ef4444";
  function line(color?: string, width?: number) {
    const points = [[{ x: 0, y: 0 }, { x: 100, y: 50 }]];
    const svg = new SvgRenderer().render({
      robotId: "test", mapId: "123", rooms: [],
      robotPosition: null, dockPosition: null,
      outlines: points, blockLines: points,
    }, 90, {
      [kind + "Color"]: color, [kind + "Width"]: width,
    });
    return svg.match(new RegExp('<path class="' + cls + '"[^>]*>'))?.[0] ?? "";
  }

  void test("Map lines default " + kind, () => {
    assert.ok(line().includes('stroke="' + fallback + '"'));
    assert.match(line(), /stroke-width="2"/);
  });
  void test("Map lines custom " + kind, () => {
    const path = line("#123abc", 3.5);
    assert.match(path, /stroke="#123abc"/);
    assert.match(path, /stroke-width="3\.5"/);
    assert.match(path, /pointer-events="none"/);
  });
  void test("Map lines limits " + kind, () => {
    assert.ok(line("invalid", 100).includes('stroke="' + fallback + '"'));
    assert.match(line("invalid", 100), /stroke-width="10"/);
    assert.match(line("", NaN), /stroke-width="2"/);
    assert.equal(line("", 0), "");
    assert.equal(line("", -1), "");
  });
}

for(const angle of [0,90,180,270]) {
  void test("T30 no-go overlay "+angle,()=>{
    const svg=new SvgRenderer().render({robotId:"sky",mapId:"77",rooms:[],robotPosition:null,dockPosition:null,
      noGoZones:[[{x:10,y:20},{x:30,y:20},{x:30,y:50},{x:10,y:50}]]},angle);
    assert.ok(svg.includes('rotate('+angle+' '));
    assert.match(svg,/class="map-no-go-zone" points="10,-20 30,-20 30,-50 10,-50"[^>]+stroke-dasharray="6 4"[^>]+pointer-events="none"/);
    assert.doesNotMatch(svg,/data-room-id|carpet/);
  });
}
