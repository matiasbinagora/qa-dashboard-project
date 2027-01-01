import { setTimeout as delay } from "node:timers/promises";
import { pilotDatabase } from "../lib/pilot";
import { request } from "./contracts";
import { answers, example, fixtureAnswer, fixtureModel } from "./fixtures";
import { execute } from "./roles";

const sql = pilotDatabase("queue");
async function work() {
  return sql.begin(async (tx) => {
    const [row] = await tx`select q.run_id,q.role,q.job from pilot_requests q
      join pilot_runs r using(run_id) where r.mode='fixture' and q.result is null and not q.failed
      order by r.seq limit 1 for update of q skip locked`;
    if (!row) return false;
    try {
      const input = request.parse(row.job);
      const value = structuredClone(answers);
      if (input.role !== "product") {
        const file = value.automation.files[0];
        file.path = file.path.replace(example.key, input.story.key);
        file.source = file.source.replace(example.key, input.story.key);
        if (input.story.labels.includes("fixture-red"))
          file.source = file.source.replace("[task,other]);", "[other,task]);");
        if (input.files?.[file.path]) {
          const coverage = value.qa.rows[0];
          coverage.status = "covered";
          coverage.scenario = "[" + input.story.key + "] " + coverage.scenario;
        }
      }
      const result = await execute(input, fixtureModel(fixtureAnswer(input, value)));
      await tx`update pilot_requests set result=${tx.json(result)} where run_id=${row.run_id} and role=${row.role}`;
      console.log(row.run_id, row.role, "completed");
    } catch {
      await tx`update pilot_requests set failed=true where run_id=${row.run_id} and role=${row.role}`;
      console.error(row.run_id, row.role, "failed");
    }
    return true;
  });
}
async function loop() {
  while (true) if (!(await work())) await delay(250);
}
loop().catch(() => {
  console.error("Worker lost the queue");
  process.exit(1);
});
