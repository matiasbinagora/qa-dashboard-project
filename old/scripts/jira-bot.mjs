const role = process.env.JIRA_BOT_ROLE;
const credentials = {
  refinement: [process.env.JIRA_REFINEMENT_BOT_EMAIL, process.env.JIRA_REFINEMENT_BOT_API_TOKEN],
  qa: [process.env.JIRA_QA_BOT_EMAIL, process.env.JIRA_QA_BOT_API_TOKEN],
  "test-author": [process.env.JIRA_TEST_AUTHOR_BOT_EMAIL, process.env.JIRA_TEST_AUTHOR_BOT_API_TOKEN],
};
const [email, token] = credentials[role] ?? [];
if (!email || !token || !process.env.JIRA_URL) throw new Error(`Missing credentials for JIRA_BOT_ROLE=${role}`);
const [action, issueKey] = process.argv.slice(2);
const input = JSON.parse(await new Response(process.stdin).text());
const isComment = action === "comment";
const isLabel = action === "label";
if (!isComment && !isLabel && action !== "update-description") throw new Error(`Unsupported Jira bot action: ${action}`);
const response = await fetch(`${process.env.JIRA_URL}/rest/api/3/issue/${encodeURIComponent(issueKey)}${isComment ? "/comment" : ""}`, {
  method: isComment ? "POST" : "PUT",
  headers: { Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`, "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify(isComment ? { body: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: input.body }] }] } } : isLabel ? { update: { labels: [{ add: input.label }] } } : { fields: { description: input.description } }),
});
if (!response.ok) throw new Error(`Jira ${response.status}: ${await response.text()}`);
console.log(`${action} completed for ${issueKey} as ${role}`);
