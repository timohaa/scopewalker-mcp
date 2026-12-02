import { expect, it } from "vitest";
import { inventoryItems } from "../testUtils/inventoryItems.js";

/** A Java record's compact constructor has a node type of its own. */

it("lists a record's compact constructor among its members", async () => {
  const items = await inventoryItems(
    "Point.java",
    `public record Point(int x, int y) {
  public Point {
    if (x < 0) throw new IllegalArgumentException();
  }
  int sum() { return x + y; }
}
`
  );

  expect(items[0]?.methods).toEqual([
    { name: "Point", line: 2, visibility: "public" },
    { name: "sum", line: 5, visibility: "private" },
  ]);
});
