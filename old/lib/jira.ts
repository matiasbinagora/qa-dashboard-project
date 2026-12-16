type Bot = "refinement" | "qa" | "test-author";

const credentials: Record<Bot, [string | undefined, string | undefined]> = {
  refinement: [process.env.JIRA_REFINEMENT_BOT_EMAIL, process.env.JIRA_REFINEMENT_BOT_API_TOKEN],
  qa: [process.env.JIRA_QA_BOT_EMAIL, process.env.JIRA_QA_BOT_API_TOKEN],
  "test-author": [process.env.JIRA_TEST_AUTHOR_BOT_EMAIL, process.env.JIRA_TEST_AUTHOR_BOT_API_TOKEN],
};

function auth(bot: Bot) {
  const [email, token] = credentials[bot];
  if (!email || !token || !process.env.JIRA_URL) throw new Error(`Missing Jira credentials for ${bot}`);
  return { base: process.env.JIRA_URL, headers: { Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`, "Content-Type": "application/json", Accept: "application/json" } };
}

async function jira(bot: Bot, path: string, init: RequestInit = {}) {
  const config = auth(bot);
  const response = await fetch(`${config.base}/rest/api/3${path}`, { ...init, headers: { ...config.headers, ...init.headers }, cache: "no-store" });
  if (!response.ok) throw new Error(`Jira ${response.status}: ${await response.text()}`);
  return response.status === 204 ? null : response.json();
}

export const getIssue = (bot: Bot, key: string) => jira(bot, `/issue/${encodeURIComponent(key)}?fields=summary,description,status,issuetype,labels&expand=names`);
export const getComments = (bot: Bot, key: string) => jira(bot, `/issue/${encodeURIComponent(key)}/comment?orderBy=-created`);
export const updateIssue = (bot: Bot, key: string, fields: Record<string, unknown>) => jira(bot, `/issue/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify({ fields }) });
export const addComment = (bot: Bot, key: string, body: string) => jira(bot, `/issue/${encodeURIComponent(key)}/comment`, { method: "POST", body: JSON.stringify({ body: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: body }] }] } }) });
export const transitions = (bot: Bot, key: string) => jira(bot, `/issue/${encodeURIComponent(key)}/transitions`);
export const transition = (bot: Bot, key: string, id: string) => jira(bot, `/issue/${encodeURIComponent(key)}/transitions`, { method: "POST", body: JSON.stringify({ transition: { id } }) });

export async function moveToStatus(bot: Bot, key: string, statusName: string) {
  const result = await transitions(bot, key) as { transitions?: Array<{ id: string; name: string; to?: { name?: string } }> };
  const match = result.transitions?.find((item) => item.to?.name === statusName || item.name === statusName);
  if (!match) throw new Error(`No transition to ${statusName} is available for ${key}`);
  return transition(bot, key, match.id);
}
