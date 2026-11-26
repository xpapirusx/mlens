import { describe, expect, it, vi } from "vitest";
import type { ColumnDef, CellContext } from "../../src/renderer/lib/columns";
import { sortObjects } from "../../src/renderer/lib/columns";

const ids = (objects: Array<{ id: string }>) => objects.map((object) => object.id);

const column = (
  value?: (object: any, context?: CellContext) => string | number | undefined,
): ColumnDef => ({
  key: "test",
  label: "Test",
  value,
  cell: () => null,
});

describe("sortObjects", () => {
  it("sorts numbers numerically in both directions", () => {
    const objects = [{ id: "a", n: 10 }, { id: "b", n: 2 }, { id: "c", n: 1 }];
    expect(ids(sortObjects(objects, column((o) => o.n), "asc"))).toEqual(["c", "b", "a"]);
    expect(ids(sortObjects(objects, column((o) => o.n), "desc"))).toEqual(["a", "b", "c"]);
  });

  it("compares numeric-looking strings as numbers, not lexically", () => {
    const objects = [
      { id: "pod-10", name: "pod-10" },
      { id: "pod-2", name: "pod-2" },
      { id: "pod-1", name: "pod-1" },
    ];
    expect(ids(sortObjects(objects, column((o) => o.name), "asc"))).toEqual([
      "pod-1",
      "pod-2",
      "pod-10",
    ]);
  });

  it("is stable for equal keys", () => {
    const objects = [
      { id: "first", age: "5m" },
      { id: "second", age: "5m" },
      { id: "third", age: "1m" },
    ];
    expect(ids(sortObjects(objects, column((o) => o.age), "asc"))).toEqual([
      "third",
      "first",
      "second",
    ]);
  });

  it("does not mutate the input list", () => {
    const objects = [{ id: "a", n: 2 }, { id: "b", n: 1 }];
    const sorted = sortObjects(objects, column((o) => o.n), "asc");
    expect(ids(objects)).toEqual(["a", "b"]);
    expect(sorted).not.toBe(objects);
  });

  it("returns the list untouched when the column cannot be sorted", () => {
    const objects = [{ id: "a" }, { id: "b" }];
    expect(sortObjects(objects, column(), "asc")).toBe(objects);
    expect(sortObjects(objects, undefined, "asc")).toBe(objects);
  });

  it("evaluates the sort value once per row", () => {
    const objects = [{ id: "a", n: 3 }, { id: "b", n: 1 }, { id: "c", n: 2 }];
    const value = vi.fn((object: any) => object.n);
    sortObjects(objects, column(value), "asc");
    expect(value).toHaveBeenCalledTimes(objects.length);
  });

  it("passes the cell context through to the sort value", () => {
    const context = { showNamespace: true } as CellContext;
    const value = vi.fn((_object: any, received?: CellContext) => received?.showNamespace ? 1 : 0);
    const objects = [{ id: "a" }, { id: "b" }];
    sortObjects(objects, column(value), "asc", context);
    for (const call of value.mock.calls) expect(call[1]).toBe(context);
  });

  it("keeps every row when some sort values are missing", () => {
    const objects = [{ id: "a", n: 2 }, { id: "b" }, { id: "c", n: 1 }];
    const sorted = sortObjects(objects, column((o) => o.n), "asc");
    expect(sorted).toHaveLength(3);
    expect(new Set(ids(sorted))).toEqual(new Set(["a", "b", "c"]));
  });
});
