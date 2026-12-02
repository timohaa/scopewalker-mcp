import { expect, it } from "vitest";
import { calculateFunctionLineStats } from "../tools/functionLineCountsHelpers.js";
import { getComments, getFunctions } from "./treeSitter.js";

it.each(["\n", "\r\n"])(
  "classifies blank lines after Rust documentation using %j",
  async (newline) => {
    const lines = ["fn f(){", "  //! inner", "", "  /// outer", "", "  fn g() {}", "}"];
    const code = lines.join(newline);
    const [fn] = await getFunctions(code, "rust");
    if (!fn) throw new Error("Missing Rust function");
    const comments = await getComments(code, "rust");
    expect(comments.map((c) => [c.endLine, c.endColumn])).toEqual([
      [2, 11],
      [4, 11],
    ]);
    expect(calculateFunctionLineStats(lines, fn, comments)).toEqual({
      total: 7,
      code: 3,
      blank: 2,
      comment: 2,
    });
  }
);
