import { afterEach, expect, test, vi } from "vitest";
import { example } from "../../agents/fixtures";
import { readStoryContext, reviewJira } from "../../agents/jira";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("[SCRUM-17] the Story Reviewer reads bounded Jira context and writes only readiness and feedback", async () => {
  const story = { ...example, key: "SCRUM-17", status: "To Do", comments: [] };
  const labels = ["agent-pilot", "product-owned"];
  const adf = (text: string) => ({ type: "doc", content: [{ type: "text", text }] });
  const comments: unknown[] = [{ id: "99", body: adf("Use the exact title"), author: { accountId: "human" } }];
  const updates: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    if (path.endsWith("tenant_info")) return Response.json({ cloudId: "55630bf8-9fbf-4bab-bf46-7df60196d267" });
    if (path.endsWith("/myself")) return Response.json({ accountId: "reviewer" });
    if (path.endsWith("/attachment/content/1")) return new Response("flowchart TD\nA --> B");
    if (path.endsWith("/SCRUM-18")) return Response.json({ fields: { summary: "Related Story", description: adf("Dependency") } });
    if (path.endsWith("/SCRUM-17/comment")) {
      if (init.method === "POST") {
        comments.push({ ...JSON.parse(String(init.body)), author: { accountId: "reviewer" } });
        return Response.json({});
      }
      return Response.json({ total: comments.length, comments });
    }
    expect(path).toBe("/rest/api/3/issue/SCRUM-17");
    if (init.method === "PUT") {
      updates.push(JSON.parse(String(init.body)));
      labels.push("ai-ready");
      return Response.json({});
    }
    return Response.json({ fields: {
      summary: story.summary, labels, status: { name: story.status },
      description: adf(story.description), project: { key: "SCRUM" }, issuetype: { name: "Story" },
      issuelinks: [{ outwardIssue: { key: "SCRUM-18" } }, { outwardIssue: { key: "OTHER-1" } }],
      attachment: [{ id: "1", filename: "flow.mmd", size: 20 }, { id: "2", filename: "flow.png", size: 20 }],
    } });
  });
  const bot = { role: "product" as const, email: "bot@example.invalid", token: "fixture", accountId: "reviewer" };
  const context = await readStoryContext(story, bot);
  expect(context.comments).toEqual(["Comment 99: Use the exact title"]);
  expect(context.references).toEqual([
    { reference: "flow.mmd", evidence: "flowchart TD\nA --> B" },
    { reference: "flow.png", evidence: "Content unavailable for this review." },
    { reference: "SCRUM-18", evidence: "Related Story — Dependency" },
    { reference: "OTHER-1", evidence: "Content unavailable for this review." },
  ]);
  const jira = await reviewJira(story, "product", bot);
  await jira.publishStoryReview(true, { title: "Story review: Ready" }, "review marker");
  await jira.publishStoryReview(true, { title: "Story review: Ready" }, "review marker");
  expect(updates).toEqual([{ update: { labels: [{ add: "ai-ready" }] } }]);
  expect(comments).toHaveLength(2);
  expect(labels).toEqual(["agent-pilot", "product-owned", "ai-ready"]);
});

test.each([
  ["automation", "TEST_AUTHOR", "QA AUTOMATION"],
  ["qa", "QA", "QA AUTOMATION"],
  ["product", "REFINEMENT", "To Do"],
] as const)("[SCRUM-16] %s uses its own bot and stops writes if the Story changes", async (role, identity, status) => {
  const site = "https://binagora-matias.atlassian.net";
  vi.stubEnv("JIRA_URL", site);
  vi.stubEnv("JIRA_PROJECT_KEY", "SCRUM");
  for (const name of ["REFINEMENT", "QA", "TEST_AUTHOR"]) {
    vi.stubEnv("JIRA_" + name + "_BOT_EMAIL", name);
    vi.stubEnv("JIRA_" + name + "_BOT_API_TOKEN", "fixture");
  }
  const comments: unknown[] = [];
  const story = { ...example, key: "SCRUM-16", status, description: "First line\n\nSecond line" };
  const fields = {
    summary: story.summary,
    labels: story.labels,
    status: { name: status },
    description: { type: "doc", content: [{ type: "text", text: "First line\nSecond line" }] },
    project: { key: "SCRUM" },
    issuetype: { name: "Story" },
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url.startsWith(site + "/")).toBe(true);
    if (url.endsWith("tenant_info"))
      return Response.json({ cloudId: "55630bf8-9fbf-4bab-bf46-7df60196d267" });
    const auth = new Headers(init.headers).get("Authorization")!;
    const accountId = Buffer.from(auth.slice(6), "base64").toString().split(":")[0];
    if (url.endsWith("/myself")) return Response.json({ accountId });
    expect(url).toContain("/issue/SCRUM-16");
    if (init.method === "PUT") {
      expect(role).toBe("product");
      expect(accountId).toBe("REFINEMENT");
      fields.description = JSON.parse(String(init.body)).fields.description;
      return Response.json({});
    }
    if (init.method === "POST") {
      expect(url.endsWith("/comment")).toBe(true);
      expect(accountId).toBe(identity);
      comments.push({ ...JSON.parse(String(init.body)), author: { accountId } });
      return Response.json({});
    }
    if (url.endsWith("/comment/7"))
      return Response.json({id:"7", body:{type:"doc",content:[{text:"Open only."}]},
        updated:"updated",author:{accountId:"human",accountType:"atlassian"}});
    if (url.endsWith("/comment/8"))
      return Response.json({id:"8", body:{type:"doc",content:[{text:"Automated"}]},
        updated:"updated",author:{accountId:"QA",accountType:"atlassian"}});
    if (url.includes("/comment?")) return Response.json({ total: comments.length, comments });
    return Response.json({ fields });
  });
  const jira = await reviewJira(story, role);
  expect(await jira.current()).toBe(true);
  if (role === "product") {
    const draft = "Updated story\nAC1: Search open tasks.";
    await jira.refine(draft, "Which filter applies?", "marker");
    await jira.refine(draft, "Which filter applies?", "marker");
    expect((await jira.reply("7")).text).toBe("Open only.");
    await expect(jira.reply("8")).rejects.toThrow("Expected a human reply");
  } else {
    await jira.comment("Review required", "marker");
    await jira.comment("Review required", "marker");
    await expect(jira.refine("AC1: Search", "Question", "new marker")).rejects.toThrow("scope violation");
  }
  fields.labels = ["agent-pilot", "foundation"];
  await expect(jira.comment("Not allowed", "new marker")).rejects.toThrow("Story changed");
  expect(comments).toHaveLength(1);
});

test("[SCRUM-17] AWS verifies the selected bot account before any Jira write", async () => {
  const story = { ...example, key: "SCRUM-17" };
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(new URL(url).pathname);
    if (url.endsWith("tenant_info"))
      return Response.json({ cloudId: "55630bf8-9fbf-4bab-bf46-7df60196d267" });
    return Response.json({ accountId: "wrong-account" });
  });
  await expect(reviewJira(story, "qa", {
    role: "qa", email: "bot@example.invalid", token: "fixture", accountId: "selected-qa",
  })).rejects.toThrow("Unexpected Jira bot identity");
  expect(calls).toEqual(["/_edge/tenant_info", "/rest/api/3/myself"]);
});

test("[SCRUM-26] Test Author posts a proposal link once without rechecking Story text", async () => {
  const story = { ...example, key: "SCRUM-26", status: "QA AUTOMATION" };
  const marker = "Daymark review fixture";
  const message = { title: "Test proposal ready for manual review", links: [
    { label: "Review the pull request", href: "https://github.com/matiasbinagora/qa-dashboard-project/pull/37" },
  ] };
  const comments: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("tenant_info")) return Response.json({ cloudId: "55630bf8-9fbf-4bab-bf46-7df60196d267" });
    if (url.endsWith("/myself")) return Response.json({ accountId: "test-author" });
    expect(new URL(url).pathname).toBe("/rest/api/3/issue/SCRUM-26/comment");
    if (init.method === "GET") return Response.json({ total: comments.length, comments });
    expect(init.method).toBe("POST");
    comments.push({ ...JSON.parse(String(init.body)), author: { accountId: "test-author" } });
    return Response.json({});
  });
  const jira = await reviewJira(story, "automation", {
    role: "automation", email: "bot@example.invalid", token: "fixture", accountId: "test-author",
  });
  await jira.proposalComment(message, marker);
  await jira.proposalComment(message, marker);
  expect(comments).toHaveLength(1);
  expect(JSON.stringify(comments[0])).toContain(message.links[0].href);
});

test("QA edits its queued comment through completion and ignores duplicate or late notices", async () => {
  const story = { ...example, key: "SCRUM-18", status: "QA AUTOMATION" };
  const marker = "Daymark qa report " + "a".repeat(64);
  const terminal = { title: "QA coverage review" };
  const fields = {
    summary: story.summary,
    labels: story.labels,
    status: { name: story.status },
    description: { type: "doc", content: [{ type: "text", text: story.description }] },
    project: { key: "SCRUM" },
    issuetype: { name: "Story" },
  };
  const human = { id: "1", body: { type: "doc", content: [{ type: "text", text: marker }] },
    author: { accountId: "human" } };
  const comments = [human];
  const writes: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("tenant_info")) return Response.json({ cloudId: "55630bf8-9fbf-4bab-bf46-7df60196d267" });
    if (url.endsWith("/myself")) return Response.json({ accountId: "qa-bot" });
    expect(url).toContain("/issue/SCRUM-18");
    if (init.method === "POST" || init.method === "PUT") {
      const { body } = JSON.parse(String(init.body));
      writes.push(init.method);
      const comment = { id: "2", body, author: { accountId: "qa-bot" } };
      if (init.method === "POST") {
        expect(url).toMatch(/\/comment$/);
        comments.push(comment);
      } else {
        expect(url).toMatch(/\/comment\/2$/);
        comments[1] = comment;
      }
      return Response.json(comment);
    }
    if (url.includes("/comment?")) return Response.json({ total: comments.length, comments });
    return Response.json({ fields });
  });
  const jira = await reviewJira(story, "qa", {
    role: "qa", email: "bot@example.invalid", token: "fixture", accountId: "qa-bot",
  });
  await jira.qaComment({ title: "QA queued" }, marker, "queued");
  await jira.qaComment({ title: "QA queued" }, marker, "queued");
  await jira.qaComment({ title: "QA in progress" }, marker, "running");
  await jira.qaComment({ title: "QA queued" }, marker, "queued");
  await jira.qaComment(terminal, marker, "finished");
  await jira.qaComment({ title: "QA in progress" }, marker, "running");
  await jira.qaComment(terminal, marker, "finished");

  expect(writes).toEqual(["POST", "PUT", "PUT"]);
  expect(comments).toHaveLength(2);
  expect(comments[0]).toBe(human);
  expect(JSON.stringify(comments[1].body)).toContain(terminal.title);
  expect(JSON.stringify(comments[1].body)).not.toContain(marker + " running");
});
