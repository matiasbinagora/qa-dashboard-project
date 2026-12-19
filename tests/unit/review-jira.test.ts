import { afterEach, expect, test, vi } from "vitest";
import { example } from "../../agents/fixtures";
import { reviewJira } from "../../agents/jira";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("[SCRUM-15] only the test author comments, retries deduplicate and a changed Story stops writes", async () => {
  const site = "https://binagora-matias.atlassian.net";
  vi.stubEnv("JIRA_URL", site);
  vi.stubEnv("JIRA_PROJECT_KEY", "SCRUM");
  for (const name of ["REFINEMENT", "QA", "TEST_AUTHOR"]) {
    vi.stubEnv("JIRA_" + name + "_BOT_EMAIL", name);
    vi.stubEnv("JIRA_" + name + "_BOT_API_TOKEN", "fixture");
  }
  const comments: unknown[] = [];
  const story = { ...example, key: "SCRUM-15" };
  const fields = {
    summary: story.summary,
    labels: story.labels,
    status: { name: "QA AUTOMATION" },
    description: { type: "doc", content: [{ type: "text", text: story.description }] },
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
    expect(url).toContain("/issue/SCRUM-15");
    if (init.method === "POST") {
      expect(url.endsWith("/comment")).toBe(true);
      expect(accountId).toBe("TEST_AUTHOR");
      comments.push({ ...JSON.parse(String(init.body)), author: { accountId } });
      return Response.json({});
    }
    if (url.includes("/comment?")) return Response.json({ total: comments.length, comments });
    return Response.json({ fields });
  });
  const jira = await reviewJira(story);
  await jira.comment("Review required", "marker");
  await jira.comment("Review required", "marker");
  fields.labels = ["agent-pilot", "foundation"];
  await expect(jira.comment("Not allowed", "new marker")).rejects.toThrow("Story changed");
  expect(comments).toHaveLength(1);
});
