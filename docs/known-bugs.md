# Known Bugs and Limitations

This document records behavior that is wrong or incomplete. Every entry was
reproduced with the tools. Each entry lists the triggering input and observed
response.

Entries fall into two categories:

- **Bugs**: the tool returns something wrong, or silently drops data the user asked for.
- **Limitations**: the tool is knowingly incomplete, and the behaviour is documented in
  `docs/tools-*.md`. This list collects those gaps in one place.

The entries were verified against version 1.4.5.

---

## Bugs

No verified bugs are currently listed. Remaining gaps appear under Limitations.

---

## Limitations

### Ruby module methods are listed without their module

**Tools:** `get_code_inventory`

Methods inside a `module` body appear as top-level functions, including direct definitions
and definitions wrapped in conditionals. For example,
`module Helpers; def helper; end; end` lists `helper` as a function on line 1.
The inventory has no module item type, so it cannot nest `helper` under `Helpers`.

Class members remain nested under their class. Methods inside `class << self` bodies
remain omitted from the inventory. `get_documentation_coverage` uses a separate walk and
labels `def`s in module bodies as methods.

See `docs/tools-health.md`.

### Symbol discovery stops at 500 nested AST levels

**Tools:** `check_thresholds` (function pass), `get_code_inventory`, `get_complexity_metrics`, `get_documentation_coverage`,
`get_functions`, `get_prop_drilling`, `find_dead_code`

These tools' symbol-discovery walks stop descending beyond 500 nested AST levels.
Functions beyond that depth are silently omitted rather than flagged as truncated.
Complexity helpers can still inspect deeper subtrees: a function inside 510 nested
blocks reports `function_count: 0`, but an `if` inside it still adds 1 to whole-file
cognitive complexity. Only `find_dead_code`'s candidate discovery is capped this way; its
reference count walks the full tree regardless of depth.

The limit exists to prevent a stack overflow on adversarial or generated input, such as a
deeply chained expression or a file with hundreds of nested callbacks. Ordinary source code
does not come close to 500 levels of nesting, so the cap is not expected to affect normal
codebases.

### Rust `impl` methods are reported as standalone functions

**Tools:** `get_code_inventory`

Methods inside an `impl Widget` block are not nested under `Widget`. The inventory lists
`Widget` as a class and `pub fn draw` as a separate top-level function. The private
`fn secret` is listed the same way when `include_private: true` is passed.
`get_documentation_coverage` types `impl` functions as `method`.

Go, C/C++, Python, and Ruby all attach members to their type. Rust `impl` blocks are the
outlier. A Rust `trait`'s own members are not: both required method signatures and
provided default methods are listed under the trait in `get_code_inventory`.

See `docs/tools-health.md`.

### Go and Rust type declarations are not documentable classes

**Tools:** `get_documentation_coverage`

`CLASS_TYPES` covers the class nodes of TS/JS, Python, Java, and Ruby, and
`C_RECORD_TYPES` covers C/C++ records that have a member list. Neither includes
Go `struct` and `interface` declarations or Rust `struct`, `trait`, and `enum`
declarations. An undocumented Rust `pub struct Widget` therefore does not count
against coverage. A file with that struct and three functions reports
`total_symbols: 3`.

See `docs/tools-quality.md`.

### C++ parse recovery can hide or merge symbols

**Tools:** `get_documentation_coverage`

tree-sitter parses C++ without running the preprocessor. An unknown macro inside a class
body, such as Qt's `Q_OBJECT`, can produce an `ERROR` node that swallows the next member.
A long class template can also be parsed as a function whose return type is the class. Such
records are left out rather than reported, so coverage misses them.

Plain `typedef` and `using` aliases, and namespaces, are not documentable symbols; an
anonymous record defined by a `typedef` (`typedef struct { ... } Point;`) counts under its
typedef name. Header/source
matching is by qualified name only, so unrelated functions with the same name in one scan,
such as two programs' `main`, count once.

See `docs/tools-quality.md`.

### Ruby iterator blocks do not count toward cognitive or cyclomatic complexity

**Tools:** `get_complexity_metrics`

`xs.each do |x| ... end` is the idiomatic Ruby loop, but tree-sitter parses it as a method
call with a block — structurally identical to `map`, `tap`, `Array.new`, or `File.open`.
Nothing in the tree distinguishes an iteration from any other block-taking call.

This creates a cross-grammar gap in branch counts. Two nested `for..in` loops have
cyclomatic complexity 3 and cognitive complexity 3. With `.each do`, those scores
are 1 and 0 respectively. The
cross-grammar parity fixtures deliberately use `for..in` for this reason.

Both block forms _do_ count toward `max_nesting_depth`, and that asymmetry is deliberate.
A block is a level of indentation whether or not it loops, so nesting can count it without
being wrong, while a branch count would be. A method-name allowlist (`each`, `map`, `times`,
and so on) was considered and rejected: it would be silently wrong for every iterator not
on the list, which is a worse failure than a known, uniform gap.

See `docs/tools-health.md`.

### `exported` is always false for C/C++ and Ruby

**Tools:** `get_code_inventory`

Neither language has a declaration-site export marker comparable to `export`, `pub`, or Go's
capitalization rule, and `isExported` has no branch for either. Every symbol reports
`exported: false`, and `exported_symbols` in the summary is `0` for a codebase written in
them. Java used to belong here; its `public` modifier is now read as the export marker.

C++ has candidates — a header declaration, an `export` in a module interface unit — but none
is visible from the definition alone, which is all the inventory walk sees. Ruby has nothing
at all. Reporting `false` under-claims; inventing a `true` would be worse.

See `docs/tools-health.md`.

### Ruby visibility set outside the class body is not tracked

**Tools:** `get_code_inventory`

Method visibility follows the section markers inside a class body (`private`, `protected`,
`public`), the `private :sym` form with symbol, string, or array-literal names, and
`private def x`. A visibility call under a modifier conditional (`private :a if cond`) and a
name built by interpolation or a splat are left unread. Three further ways to set it are not
read:

- `module_function` changes method visibility and creates a singleton copy. The inventory
  lists the definition as a top-level function without tracking either effect.
- Visibility applied to a receiver other than the enclosing class, e.g.
  `Other.send(:private, :m)`. Methods inside a `class << self` block go further: they are
  not listed at all, even with `include_private: true`.
- Visibility changed from outside the class body entirely, such as reopening the class
  elsewhere in the file.

The first covers everything an ordinary class writes; the rest are metaprogramming, where the
declaration site no longer states the answer.

See `docs/tools-health.md`.

### Extension filters silently return nothing on tokei-backed tools

**Tools:** `get_line_counts`, `check_thresholds`

`extensions` is translated to tokei language names through a fixed table. An extension
outside that table is passed through verbatim and only matches if it happens to name a
tokei language. `.zig` works because the language is called Zig. The table maps `.hcl`,
`.tf`, and `.tfvars` to HCL. Other unmapped extensions whose names differ from their
tokei language still return an empty result rather than an error. That response is
indistinguishable from "no such files".

This is unrelated to case: `extensions` matching is now case-insensitive on every tool,
tokei-backed or not, so `[".TS"]` and `[".ts"]` find the same files.

See `docs/tools-overview.md`.

### `max_files` does not bound `check_thresholds`' file-size scan

**Tools:** `check_thresholds`

The tool runs two passes. Function-length checks walk the discovered file list and honor
`max_files`; file-length checks come from a separate tokei run over the whole tree and do
not. On a directory of `README.md` plus `types.ts` and `utils.ts` with one function each,
`max_files: 1` returns `functions_checked: 1` alongside `files_checked: 3`.

This is deliberate. Tokei does its own traversal and is language-independent, so bounding it
would mean discarding part of its output — suppressing real oversized-file violations to make
a counter agree. The two numbers describe different scans, and the file-size half is cheap
enough that capping it buys nothing.

The function pass now reports what it left out: `summary.files_skipped` and
`summary.scan_complete` cover only that pass, counting files the 1 MB AST guard or the
`max_files` cap kept out of `oversized_functions`. They say nothing about the file-size
pass, which has no such guard to report.

### Small inventory, dead-code and coverage gaps

**Tools:** `get_code_inventory`, `find_dead_code`, `get_documentation_coverage`

- Ruby: a visibility call under a condition (`if cond; private :secret; end`,
  `private :secret if cond`) leaves the method public in the inventory. This is intentional:
  the call may never run, and treating the method as private would let `find_dead_code`
  report a method that outside code can call.
- Documentation coverage: C/C++ functions that share a name are counted per file, and a group
  counts as many symbols as its largest file holds. A prototype repeated with different
  specifiers or parameter spelling in one file (`extern int f(int); int f(int);`) counts
  twice, and overloads split across files can count as fewer. A doc comment on any copy
  credits all of them.

### Prop drilling counts a reassigned parameter as the parameter

**Tools:** `get_prop_drilling`

In every language, assigning to a parameter keeps its identity. After `x = compute()`, a call
that passes `x` is reported as forwarding the parameter, even though the value is unrelated.
In Python this covers plain, tuple, augmented and walrus assignment, and `del x`. A Python
`for`, `with` or `match` target, an import, a `def` and a `class` do hide the parameter for
the rest of the function.

### Tokei reports for a single-file target use the absolute native path

**Tools:** `get_line_counts`, `check_thresholds`

When `path` names one file, each report's name is the file's absolute path in the host's
native form, not a path relative to a directory.

---

## Reporting something not listed here

Open an issue with the smallest input that reproduces it, the tool and arguments used, and
the response you got. Reproductions in a language the tools already support are the most
useful; a lot of these entries are grammar-name mismatches that only show up in one
language.
