import { spawn } from "node:child_process";
import { accessSync, constants, existsSync, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import { createError } from "../utils/errors.js";
import type { TokeiAnalysisResult, TokeiOutput } from "./tokei.js";

/**
 * Total stdout guard. Unlike the old execFile maxBuffer (50MB, a hard cap that
 * threw ERR_CHILD_PROCESS_STDIO_MAXBUFFER with no explanation), this is a
 * generous ceiling meant only to stop a runaway process on a huge tree; a
 * real scan should finish well under it.
 */
const MAX_OUTPUT_BYTES = 512 * 1024 * 1024;

/** Don't let a hung or oversized tokei process block the MCP request forever. */
const TIMEOUT_MS = 30_000;

const NARROW_SCAN_HINT = "Narrow the scan with extensions or ignore_patterns and try again.";

/** Why a tokei invocation finished the way it did; drives error mapping in {@link toAnalysisResult}. */
type TokeiCollectCause =
  "success" | "enoent" | "spawn-error" | "output-exceeded" | "timeout" | "exit-error";

interface TokeiCollectResult {
  stdout: Buffer;
  stderrText: string;
  cause: TokeiCollectCause;
  exitCode: number | null;
  spawnError?: unknown;
}

interface ExecError extends Error {
  code?: string | number;
}

/** Type guard for exec errors with optional code property. */
function isExecError(err: unknown): err is ExecError {
  return err instanceof Error;
}

/** Locates the CLI on the server's PATH before the child changes directories. */
function findTokeiExecutable(): string | undefined {
  const name = process.platform === "win32" ? "tokei.exe" : "tokei";
  const searchPath = process.env.PATH ?? (process.platform === "win32" ? "" : "/usr/bin:/bin");
  for (const segment of searchPath.split(delimiter)) {
    // Windows allows quoted entries. An empty entry would resolve to the working directory.
    const directory = process.platform === "win32" ? segment.replace(/^"(.*)"$/, "$1") : segment;
    if (directory === "") continue;
    const candidate = resolve(directory, name);
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Continue searching when this entry has no accessible executable.
    }
  }
  return undefined;
}

/**
 * Spawns tokei and collects its stdout/stderr, classifying how the process
 * ended (clean exit, ENOENT, spawn error, output-size guard, or timeout).
 * Does not throw; all outcomes are reported via the returned cause so the
 * caller can map them to a structured {@link TokeiAnalysisResult}.
 *
 * A cancelled request kills the process. The result then settles when the
 * process closes, and the caller checks the signal before reading it.
 */
export function collectTokeiOutput(
  args: string[],
  cwd: string,
  signal?: AbortSignal
): Promise<TokeiCollectResult> {
  return new Promise<TokeiCollectResult>((resolve) => {
    let settled = false;
    let stdoutBytes = 0;
    let outputExceeded = false;
    let timedOut = false;
    let stderrText = "";
    const chunks: Buffer[] = [];

    const executable = findTokeiExecutable();
    if (executable === undefined) {
      resolve({ stdout: Buffer.alloc(0), stderrText, cause: "enoent", exitCode: null });
      return;
    }
    const child = spawn(executable, args, { cwd, killSignal: "SIGKILL" });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, TIMEOUT_MS);
    timer.unref();

    /** Kills the process when the tool request is cancelled. */
    const cancel = (): void => {
      child.kill("SIGKILL");
    };
    signal?.addEventListener("abort", cancel, { once: true });

    /**
     * Settles the promise with `result`, once. Node fires both "error" and
     * "close" on a failed spawn (e.g. ENOENT triggers "error" then "close"),
     * so only the first call may resolve.
     */
    const finish = (result: TokeiCollectResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      resolve(result);
    };

    child.on("error", (err) => {
      if (isExecError(err) && err.code === "ENOENT") {
        finish({ stdout: Buffer.alloc(0), stderrText, cause: "enoent", exitCode: null });
        return;
      }
      finish({
        stdout: Buffer.alloc(0),
        stderrText,
        cause: "spawn-error",
        exitCode: null,
        spawnError: err,
      });
    });

    child.stdout.on("data", (chunk: Buffer) => {
      if (outputExceeded) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        outputExceeded = true;
        child.kill("SIGKILL");
        return;
      }
      chunks.push(chunk);
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderrText += chunk.toString("utf-8");
    });

    child.on("close", (code) => {
      if (outputExceeded) {
        finish({ stdout: Buffer.alloc(0), stderrText, cause: "output-exceeded", exitCode: code });
        return;
      }

      if (timedOut) {
        finish({ stdout: Buffer.alloc(0), stderrText, cause: "timeout", exitCode: code });
        return;
      }

      if (code !== 0) {
        finish({ stdout: Buffer.alloc(0), stderrText, cause: "exit-error", exitCode: code });
        return;
      }

      finish({ stdout: Buffer.concat(chunks), stderrText, cause: "success", exitCode: code });
    });
  });
}

/** Resolves tokei report names against the child process working directory. */
function parseReports(stdout: Buffer, cwd: string): TokeiOutput {
  const data = JSON.parse(stdout.toString("utf-8")) as TokeiOutput;
  for (const language of Object.values(data)) {
    for (const report of language.reports) {
      report.name = resolve(cwd, report.name);
    }
  }
  return data;
}

/** Maps a {@link TokeiCollectResult} to the public analyze() result, preserving prior error messages/logging. */
export function toAnalysisResult(
  result: TokeiCollectResult,
  path: string,
  cwd: string
): TokeiAnalysisResult {
  switch (result.cause) {
    case "enoent":
      if (!existsSync(cwd)) {
        return {
          success: false,
          error: createError("PATH_NOT_FOUND", `Path does not exist: ${path}`, { path }),
        };
      }
      return {
        success: false,
        error: createError(
          "TOOL_NOT_AVAILABLE",
          "tokei is not installed. Install with: brew install tokei"
        ),
      };

    case "spawn-error":
      console.error("tokei error:", result.spawnError);
      return {
        success: false,
        error: createError("PARSE_ERROR", "Failed to analyze line counts", { path }),
      };

    case "output-exceeded": {
      const limitMb = String(MAX_OUTPUT_BYTES / (1024 * 1024));
      return {
        success: false,
        error: createError(
          "PARSE_ERROR",
          `tokei output exceeded the ${limitMb}MB size guard. ${NARROW_SCAN_HINT}`,
          { path }
        ),
      };
    }

    case "timeout":
      return {
        success: false,
        error: createError(
          "PARSE_ERROR",
          `tokei timed out after ${String(TIMEOUT_MS / 1000)}s. ${NARROW_SCAN_HINT}`,
          { path }
        ),
      };

    case "exit-error":
      console.error(
        "tokei error:",
        result.stderrText || `tokei exited with code ${String(result.exitCode)}`
      );
      return {
        success: false,
        error: createError("PARSE_ERROR", "Failed to analyze line counts", { path }),
      };

    case "success":
      try {
        return { success: true, data: parseReports(result.stdout, cwd) };
      } catch (err) {
        console.error("tokei error:", err);
        return {
          success: false,
          error: createError("PARSE_ERROR", "Failed to analyze line counts", { path }),
        };
      }
  }
}
