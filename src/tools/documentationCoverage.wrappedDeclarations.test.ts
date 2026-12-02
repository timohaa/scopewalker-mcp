import { describe, expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DocumentationCoverageResult } from "../types/index.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";

const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");

/** Scans one fixture file and returns the names reported as undocumented. */
async function undocumentedIn(fileName: string, source: string): Promise<string[]> {
  const path = await scratchFiles({ [fileName]: source });
  const result = parseContent(await handler({ path })) as DocumentationCoverageResult;
  return result.undocumented_items.map((item) => item.name);
}

// A record or method can sit inside the statement that declares it. The doc
// comment is above that statement, so the lookup has to start from there.
describe("documentationCoverage - C and C++ records inside a declaring statement", () => {
  it("credits the comment above a typedef to the struct or enum it defines", async () => {
    const names = await undocumentedIn(
      "shapes.c",
      `/** A point. */
typedef struct Point { int x; } Point;

/** A kind. */
typedef enum Kind { KIND_A, KIND_B } Kind;

typedef struct Bare { int x; } Bare;
`
    );
    expect(names).toEqual(["Bare"]);
  });

  it("credits the comment above a nested struct or enum class member", async () => {
    const names = await undocumentedIn(
      "outer.hpp",
      `/// Outer.
class Outer {
public:
  /// Inner.
  struct Inner { int x; };

  /// Mode.
  enum class Mode { A, B };

  struct BareInner { int x; };
};
`
    );
    expect(names).toEqual(["BareInner"]);
  });

  it("credits the comment above an attribute or a variable declared with the record", async () => {
    const names = await undocumentedIn(
      "config.hpp",
      `/// Result.
[[nodiscard]] class Result { int x; };

/// Config.
struct Config { int x; } config;

struct BareConfig { int x; } bareConfig;
`
    );
    expect(names).toEqual(["BareConfig"]);
  });

  it("does not credit a comment separated from the typedef by a blank line", async () => {
    const names = await undocumentedIn(
      "gap.c",
      `/** Notes about something else. */

typedef struct Point { int x; } Point;
`
    );
    expect(names).toEqual(["Point"]);
  });
});

describe("documentationCoverage - Ruby defs passed to a visibility call", () => {
  it("credits the comment above private, protected and private_class_method", async () => {
    const names = await undocumentedIn(
      "account.rb",
      `# An account.
class Account
  # Closes the account.
  private def close
  end

  # Audits the account.
  protected def audit
  end

  # Builds an account.
  private_class_method def self.build
  end

  private def bare
  end
end
`
    );
    expect(names).toEqual(["bare"]);
  });

  it("does not credit a comment separated from the call by a blank line", async () => {
    const names = await undocumentedIn(
      "gap.rb",
      `# An account.
class Account
  # Notes about something else.

  private def close
  end
end
`
    );
    expect(names).toEqual(["close"]);
  });

  it("does not credit the comment above a call to a def on a later line", async () => {
    const names = await undocumentedIn(
      "later.rb",
      `# An account.
class Account
  # Registers the hooks.
  register(
    def close
    end
  )
end
`
    );
    expect(names).toEqual(["close"]);
  });
});
