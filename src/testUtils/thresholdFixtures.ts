import { writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Returns a TypeScript file holding one function that spans `lines` lines. */
function oneFunctionFile(name: string, prefix: string, lines: number): string {
  const body = Array.from(
    { length: lines - 3 },
    (_, i) => `  const ${prefix}${String(i)} = ${String(i)};`
  );
  return `export function ${name}() {\n${body.join("\n")}\n  return ${prefix}0;\n}\n`;
}

/**
 * Writes the check_thresholds fixture set: a 2-line file, a 325-line file holding
 * one 325-line function, a 315-line file holding one 315-line function, and a
 * 3-line plain-text file with no parser.
 */
export async function writeThresholdFixtures(dir: string): Promise<void> {
  await writeFile(join(dir, "small.ts"), "export const x = 1;\nexport const y = 2;\n");
  await writeFile(join(dir, "bigFunc.ts"), oneFunctionFile("oversizedFunction", "line", 325));
  await writeFile(
    join(dir, "anotherBig.ts"),
    oneFunctionFile("anotherOversizedFunction", "val", 315)
  );
  await writeFile(
    join(dir, "data.txt"),
    "This is a plain text file.\nIt has multiple lines.\nBut no functions to parse.\n"
  );
}
