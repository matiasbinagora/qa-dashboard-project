import { spawnSync } from "node:child_process";
import { parseReport } from "./checks";
import { snapshot } from "./repository";

// SCRUM-14 mutation check. Never write the modified implementation to a Git branch.
export async function titleProbe(revision: string) {
  const files = await snapshot(revision);
  const source = files["lib/tasks.ts"];
  const end = "task.title.toLowerCase().includes(query)\n  );";
  if (!source?.includes(end)) throw Error("Search implementation changed. Review mutation target.");
  const mutant = source.replace(
    end,
    end.slice(0, -1) + ".filter((task,i,rows)=>rows.findIndex(other=>other.title===task.title)===i);",
  );
  const tests = Object.entries(files).filter(
    ([path]) =>
      path === "tests/unit/tasks.test.ts" || /^tests\/unit\/SCRUM-14-ac\d+\.test\.ts$/.test(path),
  );
  if (!tests.length) throw Error("Missing task tests");
  const run = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--network",
      "none",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--memory=1g",
      "--pids-limit=128",
      "-i",
      "daymark-checks:phase4",
      "node",
      "-e",
      `
    const fs=require('node:fs');
    fs.mkdirSync('lib');
    fs.mkdirSync('tests/unit',{recursive:true});
    for(const [path,content] of JSON.parse(fs.readFileSync(0,"utf8")))fs.writeFileSync(path,content);
    const result=require('node:child_process').spawnSync('/checks/node_modules/.bin/vitest',['run','tests/unit','--reporter=json','--outputFile=/tmp/probe.json']);
    process.stdout.write(fs.readFileSync('/tmp/probe.json'));
    process.exitCode=result.status??2;
  `,
    ],
    { input: JSON.stringify([["lib/tasks.ts", mutant], ...tests]), encoding: "utf8", timeout: 60000 },
  );
  if (run.error || !run.stdout || !(run.status === 0 || run.status === 1))
    throw Error("Mutation runner failed");
  const report = parseReport(revision, "unit", run.status, JSON.parse(run.stdout));
  if (!report.tests.some((test) => test.title.startsWith("[SCRUM-13]") && test.status === "passed"))
    throw Error("Missing control test");
  return report;
}
