import type postgres from "postgres";
import { setTimeout as delay } from "node:timers/promises";
import { key, sha, type Request } from "./contracts";
import { handle, type Ports } from "./workflow";

export type Run = {
  run_id: string;
  issue: string;
  action: "created" | "updated" | "verify";
  previous: string;
  attempts: number;
};
export type Mode = "live" | "fixture";

// Journal side effects outside the claim transaction so a crashed dispatch can resume.
// Remote adapters must also reconcile the key before writing in case a response was lost.
export async function once<T>(
  sql: postgres.Sql,
  run: Run,
  name: string,
  produce: () => Promise<T>,
): Promise<T> {
  const [record] =
    await sql`select value from pilot_effects where run_id=${run.run_id} and name=${name}`;
  if (record) return record.value.data;
  const data = await produce();
  await sql`insert into pilot_effects(run_id,name,value) values(${run.run_id},${name},${sql.json({ data } as postgres.JSONValue)})`;
  return data;
}

export async function fixtureAgent(sql: postgres.Sql, run: Run, job: Request) {
  await sql`insert into pilot_requests(run_id,role,job) values(${run.run_id},${job.role},${sql.json(job)})
    on conflict do nothing`;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const [row] =
      await sql`select result,failed from pilot_requests where run_id=${run.run_id} and role=${job.role}`;
    if (row.failed) throw Error("Fixture model rejected the job");
    if (row.result) return row.result;
    await delay(100);
  }
  throw Error("Worker timeout");
}

// Hold the oldest unfinished row for this issue. Other dispatchers skip it, never overtake it.
// On disconnect PostgreSQL rolls back the claim. A failed attempt is retried at most twice.
export async function dispatch(
  sql: postgres.Sql,
  mode: Mode,
  authorized: string,
  revision: string,
  ports: (run: Run) => Ports,
  expectedRun?: string,
) {
  key.parse(authorized);
  sha.parse(revision);
  return sql.begin(async (tx) => {
    const [run] = await tx<Run[]>`select run_id,issue,action,previous,attempts from pilot_runs r
      where mode=${mode} and issue=${authorized} and state in ('queued','retry')
      and not exists (select 1 from pilot_runs earlier where earlier.issue=r.issue and earlier.mode=r.mode
        and earlier.seq<r.seq and earlier.state in ('queued','retry'))
      order by seq limit 1 for update skip locked`;
    if (!run || (expectedRun && run.run_id !== expectedRun)) return null;
    const [saved] =
      await tx`update pilot_runs set revision=coalesce(revision,${revision}),attempts=attempts+1
      where run_id=${run.run_id} returning revision`;
    if (saved.revision !== revision) throw Error("Retry requires the original revision");
    const event =
      run.action === "updated"
        ? { type: "updated" as const, from: run.previous, to: "QA AUTOMATION", revision }
        : run.action === "verify"
          ? { type: "verify" as const, revision }
          : { type: "created" as const };
    let outcome: string;
    try {
      outcome = await handle(authorized, event, ports(run));
    } catch (error) {
      console.error(run.run_id, "dispatch failed", error instanceof Error ? error.name : "unknown");
      outcome = run.attempts >= 2 ? "failed" : "retry";
    }
    await tx`update pilot_runs set state=${outcome},finished_at=case when ${outcome}='retry' then null else clock_timestamp() end
      where run_id=${run.run_id}`;
    return { runId: run.run_id, outcome, attempts: run.attempts + 1 };
  });
}
