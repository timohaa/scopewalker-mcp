import { realpathSync } from "node:fs";
import { stat, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, normalize, relative, isAbsolute, sep } from "node:path";
import type { ErrorResponse } from "../types/index.js";
import { createError } from "./errors.js";

export interface PathValidationSuccess {
  valid: true;
  allowedRoot: string;
  resolvedPath: string;
  isDirectory: boolean;
}

export interface PathValidationFailure {
  valid: false;
  error: ErrorResponse;
}

export type PathValidationResult = PathValidationSuccess | PathValidationFailure;

/**
 * Resolves the allowed roots. SCOPEWALKER_ALLOWED_ROOTS wins when set, since the
 * operator configured it explicitly. Otherwise the roots the client shared apply,
 * and without those the current working directory and system temp.
 */
function getAllowedRoots(clientRoots: string[] | undefined): string[] {
  const fromEnv = process.env.SCOPEWALKER_ALLOWED_ROOTS;
  /** Resolves symlinks for an allowed root, falling back to its absolute path. */
  const normalizeRoot = (p: string): string => {
    try {
      // Match the native casing returned by fs.promises.realpath for requests.
      return realpathSync.native(resolve(normalize(p)));
    } catch {
      return resolve(normalize(p));
    }
  };

  if (typeof fromEnv === "string" && fromEnv.trim() !== "") {
    return fromEnv
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p !== "")
      .map(normalizeRoot);
  }

  if (clientRoots !== undefined && clientRoots.length > 0) {
    return clientRoots.map(normalizeRoot);
  }

  const roots = [process.cwd(), tmpdir()];
  return roots.map(normalizeRoot);
}

/** Returns true if the resolved path is within one of the allowed roots. */
function containingRoot(resolvedPath: string, allowedRoots: string[]): string | undefined {
  return allowedRoots
    .filter((root) => {
      const rel = relative(root, resolvedPath);
      return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
    })
    .sort((a, b) => b.length - a.length)[0];
}

/**
 * Validates that a path exists, is within an allowed root, and returns its
 * resolved (symlink-following) form.
 */
export async function validatePath(
  inputPath: string,
  clientRoots?: string[]
): Promise<PathValidationResult> {
  if (inputPath === "")
    return {
      valid: false,
      error: createError("PATH_NOT_FOUND", "Path must not be empty", { path: inputPath }),
    };
  const allowedRoots = getAllowedRoots(clientRoots);
  const normalizedPath = resolve(normalize(inputPath));

  try {
    const resolvedPath = await realpath(normalizedPath);

    const allowedRoot = containingRoot(resolvedPath, allowedRoots);
    if (allowedRoot === undefined) {
      return {
        valid: false,
        error: createError("PERMISSION_DENIED", `Path is outside allowed roots: ${inputPath}`, {
          path: inputPath,
          allowed_roots: allowedRoots,
        }),
      };
    }

    const stats = await stat(resolvedPath);
    return {
      valid: true,
      allowedRoot,
      resolvedPath,
      isDirectory: stats.isDirectory(),
    };
  } catch (err) {
    const errno =
      err instanceof Error && "code" in err ? (err as NodeJS.ErrnoException).code : undefined;
    if (errno === "ENOENT") {
      return {
        valid: false,
        error: createError("PATH_NOT_FOUND", `Path does not exist: ${inputPath}`, {
          path: inputPath,
        }),
      };
    }
    if (errno === "EACCES") {
      return {
        valid: false,
        error: createError("PERMISSION_DENIED", `Cannot access: ${inputPath}`, {
          path: inputPath,
        }),
      };
    }
    return {
      valid: false,
      error: createError("IO_ERROR", "Failed to validate path", {
        path: inputPath,
        ...(errno !== undefined && { errno }),
      }),
    };
  }
}
