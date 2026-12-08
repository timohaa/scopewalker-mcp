# Code Quality Tools

## get_documentation_coverage

Analyzes documentation coverage - identifies functions, classes, and methods missing docstrings or JSDoc comments.

**Parameters:**

| Name              | Type     | Required | Description                                                              |
|-------------------|----------|----------|--------------------------------------------------------------------------|
| `path`            | string   | Yes      | Path to file or directory                                                |
| `include_hidden`  | boolean  | No       | Include hidden files                                                     |
| `ignore_patterns` | string[] | No       | Glob patterns to exclude                                                 |
| `extensions`      | string[] | No       | Filter by extensions                                                     |
| `max_depth`       | integer  | No       | Maximum directory depth to traverse (max 64)                             |
| `max_files`       | integer  | No       | Maximum number of files to scan (max 10000)                              |
| `min_lines`       | integer  | No       | Only check symbols with at least this many lines (default: 1, max 10000) |
| `summary_only`    | boolean  | No       | Return only summary, no detailed item lists (default: false)             |
| `limit`           | integer  | No       | Max undocumented items to return (default: 20, max 5000)                 |

**Documentation Detection:**

| Language              | Recognized Formats                                 |
|-----------------------|----------------------------------------------------|
| JavaScript/TypeScript | JSDoc (`/** */`), TSDoc                            |
| Python                | Docstrings (`"""`, `'''`)                          |
| Go                    | Godoc comments (`//`, `/* … */`)                   |
| Rust                  | Doc comments (`///`, `/** */`, `#[doc = "..."]`)   |
| Java                  | Javadoc (`/** */`)                                 |
| C/C++                 | Doxygen (`/** */`, `/*! */`, `///`, `//!`, `///<`) |
| Ruby                  | Line comments (`#`)                                |

In Rust, `//!` is an inner doc comment: it documents the module or crate it sits in, never the item that follows it. In C/C++, `//!` documents the declaration below it. A C/C++ trailing comment (`int x(); ///< ...` or `/**< ... */`) documents the function or member on its own line. Structs, classes, unions, and enum types require leading documentation. A `////` banner line is not documentation.

A comment documents a declaration only when its last line is the line directly above the declaration's first line. Decorators, attributes, annotations and modifiers count as part of the declaration, so a comment above them still applies. So do a C++ `template <...>` line and an `extern "C"` prefix. A blank line, a comment that trails code on its line, or another declaration in between breaks the association. Consecutive comment lines directly above each other form one block. TypeScript implementations also inherit JSDoc from adjacent overload signatures of the same function or method.

**What counts as documentable:** functions (including `const fn = () => {}` in TS/JS and C/C++ prototypes in headers), classes (TS/JS, Python, Java, Ruby, and C/C++ `class`/`struct` bodies), and methods. Inline callback arrows are not counted. C/C++ member functions are reported as methods, including members declared without a body; plain data members are ignored. Go receiver methods (`func (p *Point) Reset()`) count as methods. Go `struct`/`interface` types and Rust `struct`/`trait`/`enum` are not currently treated as documentable classes.

C/C++ `struct`, `class`, `union`, and `enum` count as classes only where they declare a member list; a bare type reference such as `struct CPU_pins *pins` is not a symbol. TypeScript `abstract class` counts as a class; abstract method signatures and a class field bound to a function (`handleClick = () => {}`) count as methods. JS/TS class-field functions, `function*` declarations and `const f = function () {}` count as functions or methods. Rust trait method signatures, functions in Rust impl blocks, and Go interface method specs count as methods.

**C/C++ header and source pairs:** a declaration and its definition count as one symbol, matched by fully qualified name across the scanned files. The symbol is documented when either copy has a doc comment. An undocumented pair is reported at the header declaration. `min_lines` applies to the longer copy. Only visible copies contribute to counts, documentation credit and line lengths. Visible overloads count as many symbols as the most copies in one file, and any documented visible copy covers the group. When overloads have mixed access, the tool matches definitions by parameter type spelling and member qualifiers. An ambiguous definition contributes no credit or lines. This can miss an undocumented overload but never reports a documented one.

**C/C++ visibility:** only public and protected API counts. Private members (including members before any label in a `class`), `static` free functions, and anything in an anonymous namespace are left out, along with their out-of-line definitions. `friend` declarations, `= default`/`= delete` members, and explicit specialisations (`template <>`) need no doc comment of their own and are not counted.

A Ruby top-level `def` is typed as a function, and a `def` inside a class or module body as a method, including one nested in an `if`/`else` within that body. A `def` inside another `def` is a function. A Python `def` in a class body is a method, including one guarded by an `if`; a `def` inside a method body is a function. `get_code_inventory` labels class-body methods the same way. It lists module-body defs as top-level functions because the inventory has no module item type.

**Response:**

```json
{
  "path": "/path/to/target",
  "coverage": { "documented": 145, "undocumented": 32, "percentage": 81.9 },
  "undocumented_items": [
    {
      "path": "src/utils/parser.ts",
      "name": "parseConfig",
      "type": "function",
      "line": 45,
      "lines": 28
    }
  ],
  "by_file": [
    { "path": "src/utils/parser.ts", "documented": 5, "undocumented": 3, "percentage": 62.5 }
  ],
  "summary": {
    "files_analyzed": 45,
    "files_skipped": 0,
    "scan_complete": true,
    "total_symbols": 177,
    "fully_documented_files": 38,
    "zero_documentation_files": 2
  },
  "truncated": { "items": 20, "total": 32 }
}
```

`truncated` appears when undocumented items are limited (default limit: 20) and more items exist than returned.

`files_analyzed` counts parsed files, including files with no counted symbols.
`files_skipped` counts supported files the scan never parsed, almost always because they
exceeded the 1 MB AST guard. `scan_complete` is `false` whenever any files were skipped.
`coverage.percentage` covers the symbols counted in the parsed files. With zero counted
symbols, a complete scan reports `100` and an incomplete scan reports `0`.

**Example:**

```json
{
  "name": "get_documentation_coverage",
  "arguments": { "path": "./src", "min_lines": 10, "extensions": [".ts", ".py"] }
}
```

---

## get_code_smells

Detects code smells like TODO, FIXME, HACK, XXX, BUG, UNUSED, and DEPRECATED comments, plus unsafe casts in TypeScript.

**Note:** Comment-based smells use tree-sitter to avoid matches in string literals and code. The `unsafe_cast` smell detects TypeScript double casts through `unknown` or `any`. Both assertion syntaxes count, including `x as unknown as T`, `<T><unknown>x`, and `(<any>x) as T`. A parenthesized intermediate type, as in `x as (unknown) as T`, is detected too. JavaScript has no corresponding `as` expression.

**Marker rule:** a comment-based smell fires only on its marker's _form_, not the word anywhere in prose. It matches an uppercase, whole-word marker (`TODO`, `FIXME`, `HACK`, `XXX`, `BUG`, `UNUSED`, `DEPRECATED`) optionally followed by `:`, `(`, or `-` (`TODO: x`, `TODO(name): x`, `FIXME - x`), or the lowercase form accepted only at the very start of a comment and only when immediately followed by `:` (`// todo: x`). Prose that merely contains the word (`a rounding bug`, `--no-xxx`) does not match either form. Inside a multi-line comment, the reported `line` is the marker's own line, not the comment's start line.

**Parameters:**

| Name              | Type     | Required | Description                                             |
|-------------------|----------|----------|---------------------------------------------------------|
| `path`            | string   | Yes      | Path to file or directory                               |
| `include_hidden`  | boolean  | No       | Include hidden files                                    |
| `ignore_patterns` | string[] | No       | Glob patterns to exclude                                |
| `extensions`      | string[] | No       | Filter by extensions                                    |
| `max_depth`       | integer  | No       | Maximum directory depth to traverse (max 64)            |
| `max_files`       | integer  | No       | Maximum number of files to scan (max 10000)             |
| `types`           | string[] | No       | Which smell types to detect (default: all)              |
| `limit`           | integer  | No       | Max files with smells to return (default: 20, max 5000) |
| `include_text`    | boolean  | No       | Include matching comment text (default: redacted)       |

**Available Smell Types:** `todo`, `fixme`, `hack`, `xxx`, `bug`, `unused`, `deprecated`, `unsafe_cast`

**Output caps:** Results default to 20 files; each file returns at most 50 smells to prevent oversized responses.

**Response:**

```json
{
  "path": "/path/to/target",
  "is_directory": true,
  "files": [
    {
      "path": "src/utils/parser.ts",
      "smells": [
        { "path": "src/utils/parser.ts", "line": 45, "type": "todo", "text": "<redacted>" }
      ]
    }
  ],
  "summary": {
    "total_files_scanned": 50,
    "files_with_smells": 12,
    "total_smells": 28,
    "by_type": {
      "todo": 15,
      "fixme": 8,
      "hack": 3,
      "xxx": 2,
      "bug": 0,
      "unused": 0,
      "deprecated": 0,
      "unsafe_cast": 0
    }
  }
}
```

**Privacy default:** Comment text is redacted unless `include_text` is set to `true`. Included text is truncated at 200 characters.
**Size guard:** Files over 1 MB are skipped to avoid expensive parsing.

**Example:**

```json
{
  "name": "get_code_smells",
  "arguments": {
    "path": "./src",
    "types": ["todo", "fixme", "hack"],
    "extensions": [".ts", ".tsx"]
  }
}
```

---

## get_prop_drilling

Detects parameter threading (prop drilling) by finding parameter names passed through chains of functions. High occurrence counts across many files indicate parameters that may be better managed via context, dependency injection, or module-level state.

**Note:** a C/C++ type qualifier or macro qualifier written before a parameter's name, such as `__restrict` or a project's own `GGML_RESTRICT`-style macro, is not taken as the parameter name.

**Parameters:**

| Name              | Type     | Required | Description                                                                   |
|-------------------|----------|----------|-------------------------------------------------------------------------------|
| `path`            | string   | Yes      | Path to file or directory                                                     |
| `include_hidden`  | boolean  | No       | Include hidden files                                                          |
| `ignore_patterns` | string[] | No       | Glob patterns to exclude                                                      |
| `extensions`      | string[] | No       | Filter by file extensions                                                     |
| `max_depth`       | integer  | No       | Maximum directory depth to traverse (max 64)                                  |
| `max_files`       | integer  | No       | Maximum number of files to scan (max 10000)                                   |
| `limit`           | integer  | No       | Maximum number of threaded parameters to return (default: 20, max 5000)       |
| `min_occurrences` | integer  | No       | Minimum function occurrences to flag a parameter (default: 3, max 1000)       |
| `exclude_common`  | boolean  | No       | Exclude common parameter names like `id`, `key`, `className` (default: false) |
| `summary_only`    | boolean  | No       | Return only summary without per-parameter details (default: false)            |

Each function contributes at most one unit of `forwarding_evidence` per parameter. Evidence includes a parameter or its member passed to a call or JSX attribute. JS option objects and spread copies count when supplied directly. So do Go variadic arguments, Python and Ruby splats, and Ruby block arguments such as `&callback`. Calls in callbacks count for the function whose parameter they capture. A standalone copy contributes no evidence.

**Risk Levels:** Each threaded parameter is assigned a risk level (`high`, `medium`, `low`) based on occurrence count and forwarding evidence.

**Note:** `summary.threaded_parameters_found` is the total number of threaded parameters found; `limit` only trims the returned `threaded_parameters` details.

**Response:**

```json
{
  "path": "/path/to/target",
  "is_directory": true,
  "threaded_parameters": [
    {
      "name": "userId",
      "occurrences": 12,
      "files": ["src/api/handler.ts", "src/services/auth.ts"],
      "functions": ["handleRequest", "processUser", "validateAccess"],
      "forwarding_evidence": 8,
      "risk": "high"
    }
  ],
  "summary": {
    "files_analyzed": 45,
    "total_parameters_scanned": 320,
    "threaded_parameters_found": 5,
    "highest_occurrence": { "name": "userId", "count": 12 }
  }
}
```

**Example:**

```json
{
  "name": "get_prop_drilling",
  "arguments": { "path": "./src", "min_occurrences": 5, "exclude_common": true }
}
```

---

## find_dead_code

Finds declared symbols and private methods that nothing in the scanned files references.

**Parameters:**

| Name              | Type     | Required | Description                                          |
|-------------------|----------|----------|------------------------------------------------------|
| `path`            | string   | Yes      | Path to file or directory                            |
| `include_hidden`  | boolean  | No       | Include hidden files                                 |
| `ignore_patterns` | string[] | No       | Glob patterns to exclude                             |
| `extensions`      | string[] | No       | Filter by extensions                                 |
| `max_depth`       | integer  | No       | Maximum directory depth to traverse (max 64)         |
| `max_files`       | integer  | No       | Maximum number of files to scan (max 10000)          |
| `limit`           | integer  | No       | Max items to return per list (default: 20, max 5000) |

**How detection works:** the tool extracts top-level classes, functions, interfaces, enums,
and constants, plus private class methods, as candidates. Constants include Rust `const`/
`static` items and Go `const` declarations (one candidate per spec in a grouped `const (...)`
block). A C/C++ `struct`, `union`, `enum`, or `class` is a candidate only where it declares a
member list; a bare type reference adds nothing. A TypeScript `abstract class` is a candidate
like any other class. It then counts every name-token
occurrence across all scanned files and subtracts each candidate's own declaration. A candidate
with zero remaining occurrences is unreferenced. String literals and symbols count as
references, so reflection patterns like `getattr(o, "foo")`, `send(:foo)`, and `obj["foo"]` keep
a name alive. Exporting a local binding with `export { f }` or `export default f` adds no usage.
Without another reference, the binding appears in `unreferenced_exports`. Comments do not count, with one exception: Go's `//export name` and
`//go:linkname name` directives count their named symbol as referenced.

TypeScript, Java, and C++ methods with explicit `public` or `protected` access stay outside
the private-method candidates, including names with a leading underscore. TypeScript abstract
method signatures also stay outside the candidate set.

**Visibility scope:**

| Scope     | Meaning                                             | Examples                                                                                                                                                                                                                              |
|-----------|-----------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `local`   | Reachable only from its own file or class           | A non-exported top-level symbol in a TS/JS module file; a C/C++ private method or `static` function in a `.c`/`.cpp` file                                                                                                             |
| `package` | Reachable from sibling files under the scanned path | Private methods in every language except C/C++; Go unexported names; Rust items with no visibility modifier; Java `private` and package-private classes; Python `_`-prefixed names                                                    |
| `public`  | Reachable from outside the scan                     | Exported TS/JS symbols; globals of a TS/JS script file; Go exported names; Rust `pub` (including `pub(crate)` and `pub(super)`); Java `public`/`protected`; Ruby top-level symbols; C/C++ non-static symbols and anything in a header |

Private methods are `package` rather than `local` because no supported language confines them
to a file: TypeScript allows `obj["name"]()` past `private`, Java reflection reaches any member,
an underscore prefix is a convention in JS, Python and Ruby, and a Ruby subclass or reopened
class can call a private method by name. Each of those is a name token the scan counts, so a
directory scan that covers the whole project proves the miss. C/C++ headers are textually included, so a
`static` function or a private member declared in a `.h`/`.hpp` file can be reached from any
source file that includes it.

**Classification:** a candidate with zero references becomes `dead_code` when its scope is
`local`, or when its scope is `package` and the target path is a directory scanned without
`max_depth` or nonempty `ignore_patterns` or `extensions`, and only while `summary.scan_complete` is `true`. A depth-limited scan can omit a
Rust child module that uses its parent's private items, so it cannot prove a `package` symbol
dead. Everything else with zero references becomes
`unreferenced_exports`, the list for findings that need human judgment because the tool cannot
prove they are unreachable. `scan_complete` is `false` when any supported-language file in the
scan was not parsed: the `max_files` cap was reached with files remaining, a file exceeded the 1
MB guard, a file could not be read, or parsing failed. When `scan_complete` is `false`, every
finding moves to `unreferenced_exports`, because a skipped file could hold the missing reference.

**Exclusions:** a candidate is dropped before reference counting when any of these apply:

- The declaration carries an annotation, decorator, or attribute: TS/JS decorators, Python
  `@decorator`, Java annotations (`@Test`, `@PostConstruct`, `@Scheduled`, `@Entity`), C/C++
  attributes, and Rust attributes other than the inert allowlist (comments between an attribute and its item are skipped) (`derive`, `cfg`, `allow`,
  `warn`, `deny`, `forbid`, `doc`, `inline`, `must_use`, `deprecated`, `repr`, `non_exhaustive`,
  `cold`, `track_caller`). `cfg_attr` and every other Rust attribute (`test`, `no_mangle`,
  `wasm_bindgen`, `tauri::command`, `tokio::main`, `proc_macro`, `bench`, `ctor`) excludes the
  declaration.
- Constructors, Ruby instance `initialize`, C++ destructors and operators, and Go/Rust blank constants are excluded. Ruby visibility declarations mark methods without referencing them. C++ template implementation files (.ipp, .inl, .tpp) have header scope. Java package-private instance methods in subclasses can override superclass hooks.
- Language entry points and framework hooks: Go package functions named `main` or `init` and
  Go package functions starting with `Test`, `Benchmark`, `Example`, or `Fuzz`; Rust and C/C++ `main`; Python
  `test_`-prefixed functions, `Test`-prefixed classes, and dunder methods; Java serialization
  hooks (`readObject`, `writeObject`, `readResolve`, `writeReplace`, `readObjectNoData`,
  `finalize`).
- A private method of a class that extends, implements, or mixes in anything (TS/JS
  `extends`, a Python base list, a Ruby superclass or `include`/`extend`/`prepend`, a C++ base
  class), and any TypeScript method marked `override`. A base class calls its hooks by name,
  such as `_transform` on a Node stream, and the base usually lives outside the scan. Java
  `private` methods, TypeScript methods with an explicit `private` keyword and `#name` methods stay
  candidates, because none of them can override a base member. An unused `#private` method in
  a subclass is therefore reported.
- Rust functions inside a `trait` or an `impl Trait for Type` block. They are dispatched through
  the trait, so `Display::fmt` runs on every `{}` without its name at any call site. An active
  attribute on an enclosing impl or module also excludes its members. Rust foreign declarations
  in `extern` blocks are excluded.
- TypeScript ambient code: a `.d.ts`, `.d.mts` or `.d.cts` file yields no candidates, but it is still scanned for
  references, so a symbol used only from a declaration file is not reported. Any node under
  an `ambient_declaration` (`declare ...`) is also skipped. `files_scanned` counts `.d.ts`
  files like any other supported file, and an oversized or unparsable `.d.ts` sets
  `scan_complete` to `false` the same as any other skipped file.
- A C/C++ file whose preprocessor text contains `##` (token pasting can synthesize names not
  visible in the source) yields no candidates.
- A C++ name qualified with `::` (an out-of-line definition such as `Widget::resize`) is dropped;
  it adds a reference to the declaration instead of a new candidate.

**Limitations:**

- Detection is name-based. Two symbols with the same name across different files shadow each
  other: if either is used, neither is reported, even if one of them truly is dead.
- A name that appears only inside a comment (other than the Go directives above) still counts as
  unreferenced, because comments are not scanned for references.
- Any skipped file — from the `max_files` cap or otherwise — sets `summary.scan_complete` to
  `false` and moves every finding to `unreferenced_exports`.
- `unreferenced_exports` can include symbols consumed outside the scan, such as a published
  package's public API or a plugin entry point loaded by another repository.
- Python's leading-underscore convention is not an enforced boundary, so `_name` symbols are
  scoped `package`, not `local`. Scan the whole project rather than a subdirectory to see them
  reach `dead_code`.
- Java splits one package across source roots (`src/main/java` and `src/test/java`). A
  package-private member used only from the test root appears in `dead_code` when only the main
  root is scanned. Explicit filters demote package findings even when every selected file was parsed.

**Recipe:** to find symbols used only by tests, exclude the test files from the scan:

```json
{ "path": "./src", "ignore_patterns": ["**/*.test.ts"] }
```

Compare the filtered and unrestricted results to identify references supplied by tests. Package-scoped findings from the filtered scan appear in `unreferenced_exports`.

**Response:**

```json
{
  "path": "/path/to/target",
  "is_directory": true,
  "dead_code": [
    { "file": "src/utils/legacy.ts", "name": "formatLegacyDate", "type": "function", "line": 12 }
  ],
  "unreferenced_exports": [
    { "file": "src/api/index.ts", "name": "createClient", "type": "function", "line": 40 }
  ],
  "summary": {
    "files_scanned": 45,
    "files_skipped": 0,
    "scan_complete": true,
    "symbols_checked": 312,
    "dead_code_found": 1,
    "unreferenced_exports_found": 1
  }
}
```

`type` is one of `class`, `function`, `interface`, `enum`, `constant`, `method`.

**Example:**

```json
{
  "name": "find_dead_code",
  "arguments": { "path": "./src", "ignore_patterns": ["**/*.test.ts"] }
}
```
