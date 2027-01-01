import postgres from "postgres";
import { z } from "zod";

export function pilotDatabase(host = "127.0.0.1") {
  return postgres({
    host,
    port: host === "127.0.0.1" ? 55434 : 5432,
    username: "daymark",
    database: "daymark",
    password: "local-demo",
    max: 6,
    connect_timeout: 4,
    idle_timeout: 5,
  });
}

const payload = z.object({
  webhookEvent: z.enum(["jira:issue_created", "jira:issue_updated"]),
  user: z.object({ accountId: z.string().min(1) }).optional(),
  issue: z.object({
    key: z.string().regex(/^SCRUM-[1-9]\d*$/),
    fields: z.object({
      project: z.object({ key: z.literal("SCRUM") }),
      issuetype: z.object({ name: z.literal("Story") }),
      labels: z
        .array(z.string())
        .refine((labels) => labels.includes("agent-pilot") && !labels.includes("foundation")),
      status: z.object({ name: z.string() }).optional(),
    }),
  }),
  changelog: z
    .object({
      id: z.union([z.string().min(1), z.number().int()]),
      items: z.array(z.looseObject({ field: z.string() })),
    })
    .optional(),
});

export function classify(data: unknown, bots: string[], reviewEdits = false) {
  const parsed = payload.safeParse(data);
  if (!parsed.success) return { eligible: false };
  const { user, issue, webhookEvent, changelog } = parsed.data;
  const status = issue.fields.status?.name;
  if (webhookEvent === "jira:issue_created") {
    // A dedicated bot may seed a pilot. Its subsequent description edits must not re-trigger it.
    return {
      eligible: true,
      job: status === "To Do" ? { issue: issue.key, action: "created", change: "created" } : undefined,
    };
  }
  if (reviewEdits && status === "To Do" && user && !bots.includes(user.accountId) && changelog &&
      changelog.items.some(item => ["summary", "description"].includes(item.field.toLowerCase()))) {
    return { eligible: true, job: { issue: issue.key, action: "created", change: "review-" + changelog.id } };
  }
  const transition = changelog?.items.find((item) => item.field === "status");
  const destination: unknown = transition && Object.hasOwn(transition, "toString") ? transition.toString : undefined;
  if (
    !user ||
    bots.includes(user.accountId) ||
    !changelog ||
    typeof transition?.fromString !== "string" ||
    !transition.fromString ||
    transition.fromString === status ||
    status !== "QA AUTOMATION" ||
    destination !== status
  )
    return { eligible: true };
  return {
    eligible: true,
    job: {
      issue: issue.key,
      action: "updated",
      change: "transition-" + changelog.id,
      previous: transition.fromString,
    },
  };
}

export type Job = NonNullable<ReturnType<typeof classify>["job"]>;

export async function enqueue(sql: postgres.Sql, delivery: string, job: Job, mode: string) {
  // A single insert persists both the receipt and the work. PostgreSQL enforces both uniqueness rules.
  const [row] = await sql`insert into pilot_runs(mode,delivery,issue,action,change_id,previous)
    values(${mode},${delivery},${job.issue},${job.action},${job.change},${job.previous ?? null})
    on conflict do nothing returning run_id`;
  return row?.run_id as string | undefined;
}


// Jira appends query parameters to signed deliveries. Never store them in a receipt.
export function matchesWebhook(method: string | undefined, url: string | undefined) {
  const path = url?.split("?", 1)[0];
  return method === "POST" && (path === "/api/jira/webhook" || path === "/api/jira/webhook/");
}
