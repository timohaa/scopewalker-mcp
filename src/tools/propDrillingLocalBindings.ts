import type Parser from "tree-sitter";
import { walkSubtree } from "../lib/astWalker.js";
import type { SupportedLanguage } from "../types/index.js";
import { BLOCK_BINDING_SITES, type BindingSite } from "./propDrillingBindingSites.js";
import { nonlocalNames, pythonBindingSite, pythonScope } from "./propDrillingPythonBindings.js";

type Node = Parser.SyntaxNode;
interface Binding {
  name: string;
  scope: Node;
  except?: Node | null | undefined;
  from: number;
  to: number;
}

const NAME_TYPES = ["identifier", "shorthand_field_identifier"];

/** Reads the binding site a node introduces, if the language declares names there. */
function bindingSite(n: Node, body: Node, language: SupportedLanguage): BindingSite | null {
  if (language === "python") return pythonBindingSite(n, body.parent);
  const site = BLOCK_BINDING_SITES[language]?.[n.type]?.(n) ?? null;
  // Go's `:=` at the top of the function reuses the parameter instead of shadowing it.
  if (language === "go" && site?.scope?.id === body.id) return null;
  return site;
}

/** Indexes the local names declared inside a function body with the range each one covers. */
export function localBindings(body: Node, language: SupportedLanguage): Binding[] {
  const result: Binding[] = [];
  const released = new Set<string>();
  walkSubtree(body, (n) => {
    for (const id of nonlocalNames(n)) released.add(`${String(pythonScope(n)?.id)}:${id.text}`);
    const site = bindingSite(n, body, language);
    const scope = site?.scope;
    if (!site || !scope) return true;
    for (const id of site.names.filter((name) => NAME_TYPES.includes(name.type)))
      result.push({
        name: id.text,
        except: site.except,
        scope,
        from: site.from ?? n.endIndex,
        to: site.to ?? scope.endIndex,
      });
    return true;
  });
  return result.filter((b) => !released.has(`${String(b.scope.id)}:${b.name}`));
}

/** Checks whether a binding is visible at `use`, skipping `binding.except` and confining Python class attributes to the class body. */
function reaches(binding: Binding, use: Node): boolean {
  if (
    binding.except &&
    binding.except.startIndex <= use.startIndex &&
    use.endIndex <= binding.except.endIndex
  )
    return false;
  return binding.scope.type !== "class_definition" || pythonScope(use)?.id === binding.scope.id;
}

/** Tests whether a reference falls inside a same-named local's lifetime. */
export function isHidden(use: Node, bindings: Binding[]): boolean {
  return bindings.some(
    (b) =>
      b.name === use.text && use.startIndex >= b.from && use.endIndex <= b.to && reaches(b, use)
  );
}
