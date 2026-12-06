import { describe, expect, it } from "vitest";

import {
  ENVIRONMENT_KINDS,
  addEnvironmentEntry,
  cellEnvironment,
  environmentSummary,
  mapEnvironment,
  normalizeEnvironment,
  orderTimeline,
  renderEnvironmentBriefing,
  timelineEnvironment,
} from "../src/environment.js";
import {
  CONCEPT_CONNECTIONS,
  connectionsFor,
  renderConnectionBriefing,
  searchConnections,
} from "../src/connections.js";

describe("living environments", () => {
  it("builds a cell with real organelles and their roles", () => {
    const cell = cellEnvironment();
    expect(cell.kind).toBe("cell");
    expect(cell.entries.length).toBeGreaterThanOrEqual(6);
    const nucleus = cell.entries.find((entry) => entry.label === "nucleus");
    expect(nucleus?.detail).toContain("DNA");
    for (const entry of cell.entries) {
      expect(entry.x).toBeGreaterThanOrEqual(0);
      expect(entry.x).toBeLessThanOrEqual(1);
      expect(entry.y).toBeGreaterThanOrEqual(0);
      expect(entry.y).toBeLessThanOrEqual(1);
    }
  });

  it("places map markers and refuses coordinates outside the frame", () => {
    const map = mapEnvironment("Rivers of the UK", [
      { name: "Thames", x: 0.6, y: 0.7 },
      { name: "Severn", x: -3, y: 42 },
    ]);
    expect(map.entries).toHaveLength(2);
    expect(map.entries[1]?.x).toBe(0);
    expect(map.entries[1]?.y).toBe(1);
    expect(map.caption).toContain("not by a projection");
  });

  it("orders a timeline by date, not by the order it was written", () => {
    const ordered = orderTimeline([
      { at: "1914", label: "War begins" },
      { at: "1939", label: "Second war begins" },
      { at: "1066", label: "Norman conquest" },
    ]);
    expect(ordered.map((event) => event.at)).toEqual(["1066", "1914", "1939"]);
    const timeline = timelineEnvironment("Three dates", [
      { at: "1939", label: "later" },
      { at: "1066", label: "earlier" },
    ]);
    expect(timeline.entries[0]?.label).toBe("earlier");
  });

  it("adds an entry and keeps the timeline ordered", () => {
    const timeline = timelineEnvironment("Dates", [
      { at: "1500", label: "middle" },
      { at: "1900", label: "late" },
    ]);
    const grown = addEnvironmentEntry(timeline, { at: "1200", label: "early" });
    expect(grown.entries[0]?.label).toBe("early");
    expect(grown.entries).toHaveLength(3);

    const cell = addEnvironmentEntry(cellEnvironment(), {
      label: "chloroplast",
      detail: "already there in a plant cell",
      x: 0.1,
      y: 0.1,
    });
    expect(cell.entries.length).toBe(cellEnvironment().entries.length + 1);
  });

  it("summarises and briefs without pretending to be a real map", () => {
    const cell = cellEnvironment();
    expect(environmentSummary(cell)).toContain("Plant cell");
    const briefing = renderEnvironmentBriefing(cell);
    expect(briefing).toContain("LIVING ENVIRONMENT (cell)");
    expect(briefing).toContain("do not redraw the whole environment");
    const map = mapEnvironment("Places", [{ name: "A", x: 0.5, y: 0.5 }]);
    expect(environmentSummary(map)).toContain("1 marker");
  });

  it("normalises stored data and refuses an unknown kind", () => {
    expect(normalizeEnvironment({ kind: "volcano", entries: [] })).toBeUndefined();
    expect(normalizeEnvironment(null)).toBeUndefined();
    const normalized = normalizeEnvironment({
      kind: "cell",
      title: "Cell",
      entries: [{ label: "nucleus", x: 4 }],
    });
    expect(normalized?.entries[0]?.x).toBe(1);
    expect(normalized?.caption).toBeTruthy();
    for (const kind of ENVIRONMENT_KINDS) {
      expect(normalizeEnvironment({ kind, entries: [] })?.kind).toBe(kind);
    }
  });
});

describe("cross-subject connections", () => {
  it("seeds a substantial, honest map with a reason for each link", () => {
    expect(CONCEPT_CONNECTIONS.length).toBeGreaterThanOrEqual(15);
    for (const connection of CONCEPT_CONNECTIONS) {
      expect(connection.why.length).toBeGreaterThan(40);
      expect(connection.from).not.toBe(connection.to);
    }
    const subjects = new Set(CONCEPT_CONNECTIONS.map((connection) => connection.subject));
    expect(subjects.size).toBeGreaterThanOrEqual(4);
  });

  it("matches a concept however the lesson capitalises it", () => {
    const hits = connectionsFor("Fractions");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((hit) => hit.to.includes("note values"))).toBe(true);
    expect(connectionsFor("fraction addition")[0]?.to).toBe("recipe scaling");
  });

  it("returns nothing rather than inventing a link", () => {
    expect(connectionsFor("quantum chromodynamics")).toEqual([]);
    expect(connectionsFor(undefined)).toEqual([]);
  });

  it("briefs the model to mention a connection once and not invent more", () => {
    const briefing = renderConnectionBriefing(connectionsFor("photosynthesis"));
    expect(briefing).toContain("CROSS-SUBJECT CONNECTION");
    expect(briefing).toContain("Do not invent other connections");
    expect(renderConnectionBriefing([])).toBe("");
  });

  it("searches both sides of the map", () => {
    expect(searchConnections("music").length).toBeGreaterThan(0);
    expect(searchConnections("map scale").length).toBeGreaterThan(0);
    expect(searchConnections("").length).toBeLessThanOrEqual(12);
    expect(searchConnections("nothing-matches-this")).toEqual([]);
  });
});
