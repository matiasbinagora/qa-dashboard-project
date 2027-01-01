import { z } from "zod";
import { assertScope, key, storySchema, type Role, type Story } from "./contracts";
import { commentDocument, type BotComment } from "./jira-format";

const readyLabel = "ai-ready";
const site = "https://binagora-matias.atlassian.net";
const label = "daymark-phase5";
const names = { product: "JIRA_REFINEMENT_BOT", qa: "JIRA_QA_BOT", automation: "JIRA_TEST_AUTHOR_BOT" };
const summary = "[Daymark] Preserve both matching tasks when searching by title";
const brief =
  "As a team member, I want to find both open and completed tasks that share a title. In the All filter, searching for a mixed-case title using lower-case text with surrounding spaces must return both matches in their original order and exclude unrelated tasks. Verify this with a unit test of visibleTasks. This pilot covers existing Daymark behavior.";
const document = (text: string) => ({
  type: "doc",
  version: 1,
  content: text
    .split("\n")
    .filter(Boolean)
    .map((value) => ({ type: "paragraph", content: [{ type: "text", text: value }] })),
});
type Node = { text?: string; type?: string; content?: Node[] };
function plain(node: Node): string {
  if (node.type === "hardBreak") return "\n";
  return node.text ?? node.content?.map(plain).join(node.type === "doc" ? "\n" : "") ?? "";
}
const adf = z.custom<Node>((v) => !!v && typeof v === "object" && "type" in v && v.type === "doc");
const commentList = z.object({
  comments: z.array(z.object({ id: z.string().optional(), body: adf, author: z.object({ accountId: z.string() }) })),
  total: z.number(),
});
export function criteria(description: string) {
  const lines = [...description.matchAll(/^AC(\d+):(.*)$/gim)];
  if (lines.some((line, index) => Number(line[1]) !== index + 1 || !line[2].trim())) return [];
  return lines.map((line) => line[2].trim());
}

type BotCredentials = { email: string; token: string };
export type ScopedJiraBot = BotCredentials & { role: Role; accountId: string };

async function jiraClient(scoped?: ScopedJiraBot, timeLimit = 20_000) {
  if (!scoped && (process.env.JIRA_PROJECT_KEY !== "SCRUM" || new URL(process.env.JIRA_URL ?? "").origin !== site))
    throw Error("Invalid Jira site");
  const tenant = await fetch(site + "/_edge/tenant_info", {
    redirect: "error",
    signal: AbortSignal.timeout(Math.min(15_000, timeLimit)),
  }).catch(cause => {
    throw Error("Jira tenant lookup transport failed", { cause });
  });
  if ((await tenant.json()).cloudId !== "55630bf8-9fbf-4bab-bf46-7df60196d267")
    throw Error("Unexpected Jira tenant");
  async function request(role: Role, path: string, method = "GET", body?: unknown) {
    if (scoped && scoped.role !== role) throw Error("Unexpected Jira bot role");
    const email = scoped?.email ?? process.env[names[role] + "_EMAIL"],
      token = scoped?.token ?? process.env[names[role] + "_API_TOKEN"];
    if (!email || !token) throw Error("Missing bot configuration");
    const r = await fetch(site + "/rest/api/3" + path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(timeLimit),
      headers: {
        Authorization: "Basic " + Buffer.from(email + ":" + token).toString("base64"),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(cause => {
      throw Error("Jira " + role + " " + method + " transport failed for " + path.split("?")[0], { cause });
    });
    if (!r.ok) throw Error("Jira " + role + " " + method + " returned " + r.status);
    return r;
  }
  async function api(role: Role, path: string, method = "GET", body?: unknown): Promise<unknown> {
    const response = await request(role, path, method, body);
    return response.status === 204 ? null : response.json();
  }
  async function textAttachment(role: Role, id: string) {
    const response = await request(role, "/attachment/content/" + id + "?redirect=false");
    const reader = response.body?.getReader();
    if (!reader) throw Error("Attachment content unavailable");
    const output: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(output));
        length += value.byteLength;
        if (length > 8192) throw Error("Attachment exceeds the review limit");
        output.push(value);
      }
    } finally {
      await reader.cancel();
    }
  }
  const bots: Partial<Record<Role, string>> = {};
  for (const role of scoped ? [scoped.role] : Object.keys(names) as Role[])
    bots[role] = z.object({ accountId: z.string() }).parse(await api(role, "/myself")).accountId;
  if (scoped ? bots[scoped.role] !== scoped.accountId : new Set(Object.values(bots)).size !== 3)
    throw Error("Unexpected Jira bot identity");
  return { api, bots, textAttachment };
}

function comparableDescription(value: string) {
  return value.split(/\r?\n/).filter(line => line.trim()).join("\n");
}

// All writes stay on the supplied Story and use the corresponding dedicated bot.
export async function reviewJira(expected: Story, role: Role = "automation", scoped?: ScopedJiraBot) {
  const issue = key.parse(expected.key);
  assertScope(expected, issue);
  if (scoped && scoped.role !== role) throw Error("Unexpected Jira bot role");
  const { api, bots } = await jiraClient(scoped);
  const path = "/issue/" + issue;
  async function matchingLabels(description: string) {
    const { fields } = z
      .object({
        fields: z.object({
          summary: z.string(),
          description: adf.nullable(),
          labels: z.array(z.string()),
          status: z.object({ name: z.string() }),
          project: z.object({ key: z.string() }),
          issuetype: z.object({ name: z.string() }),
        }),
      })
      .parse(await api(scoped?.role ?? "qa", path + "?fields=summary,description,labels,status,project,issuetype"));
    const matches = (
      fields.project.key === "SCRUM" &&
      fields.issuetype.name === "Story" &&
      fields.status.name === (role === "product" ? "To Do" : "QA AUTOMATION") &&
      fields.labels.includes("agent-pilot") &&
      !fields.labels.includes("foundation") &&
      fields.summary === expected.summary &&
      comparableDescription(fields.description ? plain(fields.description) : "") === comparableDescription(description)
    );
    return matches ? fields.labels : undefined;
  }
  const matches = async (description: string) => !!(await matchingLabels(description));
  const current = () => matches(expected.description);
  async function ownComments(marker: string) {
    const page = commentList.parse(await api(role, path + "/comment?maxResults=100"));
    if (page.total !== page.comments.length) throw Error("Incomplete comment history");
    return page.comments.filter(c => c.author.accountId === bots[role] &&
      plain(c.body).split("\n").includes(marker));
  }
  async function posted(marker: string) {
    return (await ownComments(marker)).length > 0;
  }
  async function comment(message: string | BotComment, marker: string, description = expected.description) {
    if (await posted(marker)) return;
    if (!(await matches(description))) throw Error("Story changed before comment");
    await api(role, path + "/comment", "POST", { body: commentDocument(message, marker) });
  }
  async function proposalComment(message: BotComment, marker: string) {
    if (role !== "automation" || scoped?.role !== "automation") throw Error("Test Author identity required");
    if (await posted(marker)) return;
    await api(role, path + "/comment", "POST", { body: commentDocument(message, marker) });
  }
  async function qaComment(message: BotComment, marker: string, phase: "queued" | "running" | "finished") {
    if (role !== "qa") throw Error("QA comment requires the QA bot");
    const existing = await ownComments(marker);
    if (existing.length > 1) throw Error("Multiple QA comments match the same job");
    const [comment] = existing;
    const progress = phase === "finished" ? undefined : marker + " " + phase;
    if (comment) {
      const lines = plain(comment.body).split("\n");
      const queued = lines.includes(marker + " queued");
      const running = lines.includes(marker + " running");
      // An existing comment without a progress marker already contains a terminal result.
      if (phase === "queued" || (!queued && !running) || (phase === "running" && running)) return;
    }
    if (!(await current())) throw Error("Story changed before QA comment");
    const body = commentDocument(message, marker, progress);
    if (!comment) {
      await api(role, path + "/comment", "POST", { body });
      return;
    }
    const commentId = z.string().regex(/^\d{1,20}$/).parse(comment.id);
    await api(role, path + "/comment/" + commentId, "PUT", { body });
  }
  async function publishStoryReview(ready: boolean, message: BotComment, marker: string) {
    if (role !== "product") throw Error("Story Reviewer identity required");
    if (await posted(marker)) return;
    const labels = await matchingLabels(expected.description);
    if (!labels) throw Error("Story changed before product review");
    if (ready !== labels.includes(readyLabel)) {
      await api("product", path, "PUT", { update: { labels: [ready ? { add: readyLabel } : { remove: readyLabel }] } });
    }
    await comment(message, marker);
  }
  async function refine(description: string, message: string | BotComment, marker: string, beforeWrite?: () => Promise<void>) {
    if (role !== "product" || !criteria(description).length) throw Error("Refinement scope violation");
    if (await posted(marker)) return;
    if (!(await matches(description))) {
      if (!(await current())) throw Error("Story changed before refinement");
      await beforeWrite?.();
      await api("product", path, "PUT", { fields: { description: document(description) } });
    }
    await comment(message, marker, description);
  }
  async function reply(id: string) {
    if (scoped || role !== "product" || !/^\d{1,20}$/.test(id)) throw Error("Invalid reply scope");
    const result = z.object({
      id: z.literal(id), body: adf, updated: z.string(),
      author: z.object({ accountId: z.string(), accountType: z.literal("atlassian") }),
    }).parse(await api("product", path + "/comment/" + id));
    if (Object.values(bots).includes(result.author.accountId)) throw Error("Expected a human reply");
    return { text: z.string().trim().min(1).max(8000).parse(plain(result.body)), updated: result.updated };
  }
  return { current, comment, proposalComment, qaComment, publishStoryReview, refine, reply, posted };
}

const compactContext = (value: string, length: number) => value.replace(/\s+/g, " ").trim().slice(0, length);

export async function readStoryContext(expected: Story, bot: ScopedJiraBot, bots = [bot.accountId]) {
  const issue = key.parse(expected.key);
  assertScope(expected, issue);
  const { api, textAttachment } = await jiraClient(bot, 3500);
  const path = "/issue/" + issue;
  const role = bot.role;
  const response = await Promise.allSettled([
    api(role, path + "/comment?maxResults=30&orderBy=-created"),
    api(role, path + "?fields=issuelinks,attachment"),
  ]);
  const references: NonNullable<Story["references"]> = [];
  const unavailable = (reference: string) => ({ reference, evidence: "Content unavailable for this review." });
  const comments = response[0].status === "fulfilled" ? commentList.safeParse(response[0].value) : undefined;
  if (!comments?.success) references.push(unavailable("Jira comments"));
  if (comments?.success && comments.data.total > comments.data.comments.length)
    references.push({ reference: "Jira comments", evidence: "Only the latest 30 comments were included." });
  const text = comments?.success ? comments.data.comments.slice(0, 30)
    .filter(comment => !bots.includes(comment.author.accountId))
    .map(comment => "Comment " + (comment.id ?? "(no ID)") + ": " + compactContext(plain(comment.body), 1200)) : [];

  const fields = response[1].status === "fulfilled" ? z.object({ fields: z.object({
    issuelinks: z.array(z.object({
      inwardIssue: z.object({ key: z.string() }).optional(),
      outwardIssue: z.object({ key: z.string() }).optional(),
    })).optional(),
    attachment: z.array(z.object({
      id: z.union([z.string(), z.number()]).optional(), filename: z.string(), size: z.number().optional(),
    })).optional(),
  }) }).safeParse(response[1].value) : undefined;
  if (!fields?.success) references.push(unavailable("Jira links and attachments"));
  else {
    const data = fields.data.fields;
    let textCount = 0;
    const attachments = (data.attachment ?? []).slice(0, 6).map(async item => {
      const reference = compactContext(item.filename, 160) || "Jira attachment";
      const id = String(item.id ?? "");
      if (!/^[0-9]{1,20}$/.test(id) || !/\.(?:txt|md|mmd|mermaid|puml|plantuml)$/i.test(reference) ||
          !item.size || item.size > 8192 || textCount >= 2) return unavailable(reference);
      textCount++;
      try {
        const evidence = (await textAttachment(role, id)).trim();
        return evidence ? { reference, evidence } : unavailable(reference);
      } catch {
        return unavailable(reference);
      }
    });
    const linked = [...new Set((data.issuelinks ?? []).flatMap(item =>
      [item.inwardIssue?.key, item.outwardIssue?.key].filter((value): value is string => !!value && value !== issue)))];
    if (linked.length > 6) references.push({ reference: "Linked Jira items", evidence: "Only the first six references were included." });
    const linkedContext = linked.slice(0, 6).map(async reference => {
      if (!key.safeParse(reference).success) return unavailable(compactContext(reference, 60));
      try {
        const result = z.object({ fields: z.object({ summary: z.string(), description: adf.nullable() }) })
          .parse(await api(role, "/issue/" + reference + "?fields=summary,description"));
        return { reference, evidence: compactContext(result.fields.summary + " — " +
          (result.fields.description ? plain(result.fields.description) : ""), 1800) };
      } catch {
        return unavailable(reference);
      }
    });
    references.push(...await Promise.all([...attachments, ...linkedContext]));
  }
  return { ...expected, comments: text, references };
}

export async function jiraPilot() {
  const { api, bots } = await jiraClient();
  const q = new URLSearchParams({
    jql: 'project = SCRUM AND labels = "daymark-phase5" AND issuetype = Story',
    fields: "summary,creator",
  });
  const { issues } = z
    .object({
      issues: z.array(
        z.object({
          key,
          fields: z.object({ summary: z.string(), creator: z.object({ accountId: z.string() }) }),
        }),
      ),
    })
    .parse(await api("product", "/search/jql?" + q));
  if (
    issues.length > 1 ||
    issues.some((i) => i.fields.creator.accountId !== bots.product || i.fields.summary !== summary)
  )
    throw Error("Conflicting pilot Stories");
  function scoped(authorized: string) {
    const issue = key.parse(authorized);
    if (issues[0]?.key !== issue) throw Error("Pilot Story mismatch");
    const path = "/issue/" + issue;
    const comments = async () => {
      const list = commentList.parse(await api("product", path + "/comment?maxResults=100"));
      if (list.total !== list.comments.length) throw Error("Incomplete comment list");
      return list.comments;
    };
    async function story() {
      const { fields: f } = z
        .object({
          fields: z.object({
            summary: z.literal(summary),
            labels: z.array(z.string()),
            description: adf,
            project: z.object({ key: z.literal("SCRUM") }),
            issuetype: z.object({ name: z.literal("Story") }),
            creator: z.object({ accountId: z.literal(bots.product) }),
            status: z.object({ name: z.string() }),
          }),
        })
        .parse(
          await api("product", path + "?fields=summary,labels,description,project,issuetype,creator,status"),
        );
      const description = plain(f.description);
      const data = storySchema.parse({
        key: issue,
        summary: f.summary,
        labels: f.labels,
        status: f.status.name,
        description,
        criteria: criteria(description),
        project: f.project.key,
        type: f.issuetype.name,
        comments: (await comments()).map((c) => plain(c.body)),
      });
      if (!data.labels.includes(label)) throw Error("Missing pilot label");
      assertScope(data, issue);
      return data;
    }
    return {
      story,
      async ready(ready: boolean) {
        const current = await story();
        if (current.status !== "To Do") throw Error("Story changed before product review");
        if (current.labels.includes(readyLabel) === ready) return;
        await api("product", path, "PUT", { update: { labels: [ready ? { add: readyLabel } : { remove: readyLabel }] } });
      },
      async refine(description: string) {
        const before = await story();
        if (before.description === description) return;
        if (before.status !== "To Do" || before.description !== brief || !criteria(description).length)
          throw Error("Unsafe or incomplete refinement");
        await api("product", path, "PUT", { fields: { description: document(description) } });
      },
      async comment(role: Role, message: string, marker: string) {
        if (
          (await comments()).some(
            (c) => c.author.accountId === bots[role] && plain(c.body).split("\n").includes(marker),
          )
        )
          return;
        await api(role, path + "/comment", "POST", { body: document(message + "\n" + marker) });
      },
      async done(expectedDescription: string) {
        const result = z
          .object({
            transitions: z.array(
              z.object({
                id: z.string(),
                to: z.object({ name: z.string(), statusCategory: z.object({ key: z.string() }) }),
              }),
            ),
          })
          .parse(await api("qa", path + "/transitions"));
        const current = await story();
        if (current.status === "Done") return;
        if (current.status !== "QA AUTOMATION" || current.description !== expectedDescription)
          throw Error("Story changed before closure");
        const next = result.transitions.find(
          (t) => t.to.name === "Done" && t.to.statusCategory.key === "done",
        );
        if (!next) throw Error("Done transition unavailable");
        await api("qa", path + "/transitions", "POST", { transition: { id: next.id } });
        if ((await story()).status !== "Done") throw Error("Jira did not confirm closure");
      },
      async handoff() {
        for (const [from, to] of [
          ["To Do", "In Progress"],
          ["In Progress", "QA AUTOMATION"],
        ]) {
          const current = await story();
          if (current.status !== from) continue;
          if (!current.criteria.length) throw Error("Explicit acceptance criteria required");
          const result = z
            .object({
              transitions: z.array(z.object({ id: z.string(), to: z.object({ name: z.string() }) })),
            })
            .parse(await api("qa", path + "/transitions"));
          const next = result.transitions.find((t) => t.to.name === to);
          if (!next) throw Error("Transition unavailable to " + to);
          await api("qa", path + "/transitions", "POST", { transition: { id: next.id } });
        }
        if ((await story()).status !== "QA AUTOMATION") throw Error("Handoff unavailable");
      },
    };
  }
  return { scoped, bots, existing: issues[0]?.key };
}
