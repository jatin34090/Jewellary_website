import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const SRC = join(HERE, "..", "..");

/** Every TypeScript source file under src/, excluding test files. */
function sourceFiles(dir: string = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.spec\.ts$/.test(name) ? [path] : [];
  });
}

/** True for a module whose first statement is the "use client" directive. */
function isClientModule(source: string): boolean {
  const firstStatement = source.trimStart().split("\n")[0] ?? "";
  return /^["']use client["'];?/.test(firstStatement);
}

/** Server-only modules: the internal API client and the query modules that call it. */
const SERVER_ONLY_MODULES = [
  "@/lib/api/client",
  "@/lib/catalogue/queries",
  "@/lib/store/queries",
  "./client",
  "../api/client",
  "./queries",
  "../queries",
];

describe("server-only boundary", () => {
  it("keeps the internal API client out of browser components", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles()) {
      const source = readFileSync(file, "utf8");
      if (!isClientModule(source)) continue;
      for (const module of SERVER_ONLY_MODULES) {
        // Type-only imports are erased at build time, so they are allowed.
        const valueImport = new RegExp(
          `import\\s+(?!type\\b)[^;]*from\\s+["']${escape(module)}["']`,
        );
        if (valueImport.test(source)) offenders.push(`${relative(SRC, file)} imports ${module}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("imports the server-only marker first, so the bundler refuses the client copy", () => {
    const source = readFileSync(join(HERE, "client.ts"), "utf8");
    expect(source.trimStart().startsWith('import "server-only";')).toBe(true);
    expect(isClientModule(source)).toBe(false);
  });

  it("references the service key in exactly one module", () => {
    const holders = sourceFiles().filter((file) =>
      readFileSync(file, "utf8").includes("INTERNAL_SERVICE_KEY"),
    );
    expect(holders.map((file) => relative(SRC, file).split(sep).join("/"))).toEqual([
      "lib/api/client.ts",
    ]);
  });

  it("never uses a public environment prefix for the service key", () => {
    for (const file of sourceFiles()) {
      expect(readFileSync(file, "utf8")).not.toMatch(/NEXT_PUBLIC_[A-Z_]*INTERNAL/);
    }
  });
});

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
