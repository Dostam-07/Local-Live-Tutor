import { describe, expect, it } from "vitest";

import {
  computedReadout,
  interactiveObjectsFromOps,
} from "../src/interactive.js";

const create = (objectId: string, params: Record<string, number>) => ({
  type: "create_interactive",
  payload: { objectId, kind: "force_diagram", params },
});
const interact = (objectId: string, property: string, value: number) => ({
  type: "interact",
  payload: { targetObjectId: objectId, property, value },
});

describe("interactive objects from the board log", () => {
  it("rebuilds the object from create + interact ops", () => {
    const objects = interactiveObjectsFromOps([
      create("obj-1", { mass: 5, force: 20 }),
      interact("obj-1", "force", 40),
    ]);
    expect(objects).toHaveLength(1);
    expect(objects[0]!.spec.params.force).toBe(40);
    expect(objects[0]!.spec.computed.acceleration).toBe(8);
  });

  it("ignores an interaction that would be refused", () => {
    const objects = interactiveObjectsFromOps([
      create("obj-1", { mass: 5, force: 20 }),
      interact("obj-1", "mass", 5000), // out of range
      interact("obj-1", "colour", 2), // not a control
    ]);
    expect(objects[0]!.spec.params.mass).toBe(5);
  });

  it("ignores interactions for objects that were never created", () => {
    expect(interactiveObjectsFromOps([interact("ghost", "force", 10)])).toEqual([]);
  });

  it("shows the readouts a learner needs for each kind", () => {
    const objects = interactiveObjectsFromOps([
      create("obj-1", { mass: 4, force: 12 }),
    ]);
    const readout = computedReadout(objects[0]!.spec);
    expect(readout.map((entry) => entry.label)).toContain("Acceleration");
    expect(readout.find((entry) => entry.label === "Acceleration")?.value).toContain("3");
  });
});
