import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { buildSync } from "esbuild";

export function stage() {
  const root = resolve(__dirname, "../..");
  const dir = mkdtempSync(resolve(tmpdir(), "daymark-cdk-"));
  const lambda = resolve(dir, "lambda");
  buildSync({
    entryPoints: {
      index: resolve(__dirname, "handlers.ts"),
      "jira-publisher": resolve(__dirname, "jira-publisher.ts"),
      "automation-dispatcher": resolve(__dirname, "automation-dispatcher.ts"),
    },
    outdir: lambda,
    platform: "node",
    target: "node22",
    format: "cjs",
    bundle: true,
    minify: true,
    logLevel: "error",
  });
  // CDK stages only explicitly selected inputs, even when invoked in a dirty checkout.
  const image = (name: string, files: string[]) => {
    const context = resolve(dir, name);
    for (const file of ["package.json", "package-lock.json", "lib/pilot.ts", ...files]) {
      const target = resolve(context, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(resolve(root, file), target);
    }
    copyFileSync(resolve(root, "infra", name + ".Dockerfile"), resolve(context, "Dockerfile"));
    return context;
  };
  const agent = image("Agent", [
    "agents/package.json",
    "agents/roles.ts",
    "agents/contracts.ts",
    "agents/workflow.ts",
    "infra/package.json",
    "infra/package-lock.json",
    "infra/src/protocol.ts",
    "infra/src/worker.mts",
    "infra/src/worker-diagnostics.ts",
  ]);
  const demo = image("Demo", [
    "app/actions.ts",
    "app/board.tsx",
    "app/error.tsx",
    "app/globals.css",
    "app/layout.tsx",
    "app/page.tsx",
    "lib/db.mjs",
    "lib/store.ts",
    "lib/tasks.ts",
    "public/hills.svg",
    "scripts/reset.mjs",
    "next.config.ts",
    "tsconfig.json",
  ]);
  copyFileSync(resolve(root, "infra/demo.mjs"), resolve(demo, "scripts/demo.mjs"));
  return { dir, lambda, agent, demo };
}
