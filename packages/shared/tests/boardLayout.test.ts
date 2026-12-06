import { describe, expect, it } from "vitest";

import {
  findOverlaps,
  flowBoard,
  rectsOverlap,
  type BoardBlock,
} from "../src/boardLayout.js";

const text = (id: string, height = 120): BoardBlock => ({ id, kind: "text", height });
const media = (id: string, aspect = 4 / 3, height = 400, pair = true): BoardBlock => ({
  id,
  kind: "media",
  height,
  aspect,
  pairWithNext: pair,
});
const section = (id: string): BoardBlock => ({ id, kind: "section", height: 44 });

describe("board flow layout", () => {
  it("stacks blocks without overlap and grows downward", () => {
    const layout = flowBoard([section("s1"), text("t1"), text("t2"), text("t3")], {
      width: 1440,
    });
    expect(layout.blocks).toHaveLength(4);
    expect(layout.height).toBeGreaterThan(0);
    expect(findOverlaps(layout)).toEqual([]);
    const [_s, t1, t2] = layout.blocks;
    expect(t2!.y).toBeGreaterThanOrEqual(t1!.y + t1!.h);
  });

  it("keeps prose at a readable measure, on the same left edge as media", () => {
    const layout = flowBoard([text("t1"), media("img", 16 / 9, 400, false)], {
      width: 1600,
      maxTextWidth: 720,
    });
    const [prose, image] = layout.blocks;
    expect(prose!.w).toBe(720);
    expect(prose!.w).toBeLessThan(layout.contentWidth);
    // One document: prose and the diagram below share a left margin.
    expect(prose!.x).toBeCloseTo(image!.x, 0);
  });

  it("lets media use the full content width", () => {
    const layout = flowBoard([media("img", 16 / 9, 400, false)], { width: 1440 });
    const block = layout.blocks[0]!;
    expect(block.w).toBeGreaterThan(900);
    expect(block.h).toBeCloseTo(block.w / (16 / 9), 0);
    expect(findOverlaps(layout)).toEqual([]);
  });

  it("pairs a diagram with the explanation that follows it on wide screens", () => {
    const layout = flowBoard([media("img"), text("explanation")], { width: 1440 });
    const [image, prose] = layout.blocks;
    expect(image!.y).toBe(prose!.y);
    expect(image!.x + image!.w).toBeLessThan(prose!.x);
    expect(prose!.w).toBeGreaterThan(280);
    expect(findOverlaps(layout)).toEqual([]);
    // The row is as tall as the taller block, so nothing below can collide.
    expect(layout.height).toBeGreaterThanOrEqual(Math.max(image!.h, prose!.h));
  });

  it("never pairs on a narrow screen, and keeps order", () => {
    const layout = flowBoard([media("img"), text("explanation")], { width: 700 });
    const [image, prose] = layout.blocks;
    expect(prose!.y).toBeGreaterThanOrEqual(image!.y + image!.h);
    expect(prose!.x).toBe(image!.x);
    expect(findOverlaps(layout)).toEqual([]);
  });

  it("pairs only media with prose, not two text blocks", () => {
    const layout = flowBoard([text("a"), text("b")], { width: 1600 });
    expect(layout.blocks[1]!.x).toBe(layout.blocks[0]!.x);
  });

  it("adds space before a section but not before the first one", () => {
    const layout = flowBoard([section("s1"), text("t1"), section("s2"), text("t2")], {
      width: 1440,
    });
    expect(layout.blocks[0]!.y).toBe(0);
    const firstText = layout.blocks[1]!;
    const secondSection = layout.blocks[2]!;
    expect(secondSection!.y - (firstText.y + firstText.h)).toBeGreaterThan(0);
  });

  it("is collision-free across four viewports with mixed content", () => {
    const blocks: BoardBlock[] = [
      section("s1"),
      text("intro", 90),
      media("photo", 3 / 2, 500),
      text("photo-explained", 140),
      { id: "equation", kind: "equation", height: 70 },
      media("diagram", 4 / 3, 380, false),
      { id: "activity", kind: "activity", height: 260 },
      text("after", 110),
      section("s2"),
      text("summary", 80),
    ];
    for (const width of [1600, 1280, 900, 420]) {
      const layout = flowBoard(blocks, { width });
      expect(findOverlaps(layout), `overlap at ${width}px`).toEqual([]);
      // Reading order is preserved at every width.
      const ids = layout.blocks.map((block) => block.id);
      expect(ids).toEqual(blocks.map((block) => block.id));
      for (const rect of layout.blocks) {
        expect(rect.w).toBeGreaterThan(0);
        expect(rect.w).toBeLessThanOrEqual(layout.contentWidth + 1);
      }
    }
  });

  it("detects an overlap when one exists, so the check is not vacuous", () => {
    expect(
      rectsOverlap(
        { id: "a", x: 0, y: 0, w: 100, h: 100 },
        { id: "b", x: 50, y: 50, w: 100, h: 100 },
      ),
    ).toBe(true);
    expect(
      rectsOverlap(
        { id: "a", x: 0, y: 0, w: 100, h: 100 },
        { id: "b", x: 100, y: 0, w: 100, h: 100 },
      ),
    ).toBe(false);
  });
});

describe("visual sizing in the flow", () => {
  const visual = (id: string, aspect: number, extra: Partial<BoardBlock> = {}): BoardBlock => ({
    id,
    kind: "media",
    height: 300,
    aspect,
    ...extra,
  });

  it("keeps a picture inside a height ceiling and gives up width instead", () => {
    const layout = flowBoard([visual("tall", 0.667)], {
      width: 1440,
      maxMediaHeight: 500,
    });
    const block = layout.blocks[0]!;
    expect(block.h).toBeLessThanOrEqual(500);
    // The ratio survives: a 600x900 photo stays a portrait.
    expect(block.w / block.h).toBeCloseTo(0.667, 2);
  });

  it("leaves a short picture at its natural width", () => {
    const layout = flowBoard([visual("wide", 16 / 9)], {
      width: 1440,
      maxMediaHeight: 500,
    });
    const block = layout.blocks[0]!;
    // The ceiling bites before the width does, so it is capped at 500 tall and
    // keeps its 16:9 shape rather than being stretched to the full column.
    expect(block.h).toBeLessThanOrEqual(500);
    expect(block.w / block.h).toBeCloseTo(16 / 9, 2);
    expect(block.w).toBeGreaterThan(800);
  });

  it("never squeezes a visual below the room its frame needs", () => {
    const layout = flowBoard([visual("cell", 4)], {
      width: 320,
      maxMediaHeight: 200,
      minHeight: 56,
    });
    expect(layout.blocks[0]!.h).toBeGreaterThanOrEqual(56);
  });

  it("leaves breathing room between stacked blocks", () => {
    const layout = flowBoard([visual("a", 4), visual("b", 4)], { width: 1200 });
    const [first, second] = layout.blocks;
    expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.h + 29);
    expect(findOverlaps(layout)).toEqual([]);
  });

  it("keeps a side-by-side row out of the document height twice", () => {
    const layout = flowBoard([media("img"), text("explanation"), text("next")], {
      width: 1440,
    });
    const [image, prose, next] = layout.blocks;
    expect(image!.y).toBe(prose!.y);
    expect(next!.y).toBeGreaterThanOrEqual(Math.max(image!.y + image!.h, prose!.y + prose!.h));
    expect(findOverlaps(layout)).toEqual([]);
  });

  it("fits any visual inside a narrow phone column", () => {
    const layout = flowBoard(
      [visual("portrait", 0.667), visual("gif", 1.25), visual("square", 1)],
      { width: 390, maxMediaHeight: 420 },
    );
    expect(layout.contentWidth).toBeGreaterThan(100);
    for (const block of layout.blocks) {
      expect(block.w).toBeLessThanOrEqual(layout.contentWidth + 0.5);
      expect(block.h).toBeLessThanOrEqual(420 + 0.5);
    }
    expect(findOverlaps(layout)).toEqual([]);
  });
});
