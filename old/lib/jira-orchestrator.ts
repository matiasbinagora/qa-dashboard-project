import { spawn } from "node:child_process";
import { moveToStatus } from "./jira";

const seen = new Set<string>();
const issueQueues = new Map<string, Promise<void>>();

export function enqueueJiraEvent(eventId: string, payload: Record<string, unknown>) {
  if (seen.has(eventId)) return false;
  seen.add(eventId);
  const issue = payload.issue as { key?: string; fields?: { project?: { key?: string }; issuetype?: { name?: string }; status?: { name?: string } } } | undefined;
  const key = issue?.key;
  if (!key || issue.fields?.project?.key !== (process.env.JIRA_PROJECT_KEY ?? "SCRUM") || issue.fields?.issuetype?.name !== "Story") return true;
  const event = String(payload.webhookEvent ?? "");
  const status = issue.fields?.status?.name;
  const changelog = payload.changelog as { items?: Array<{ field?: string; toString?: string }> } | undefined;
  const statusChangedTo = changelog?.items?.find((item) => item.field === "status")?.toString;
  const previous = issueQueues.get(key) ?? Promise.resolve();
  const task = previous.then(() => runForEvent(key, event, status, statusChangedTo)).catch((error) => console.error(`[jira:${key}]`, error));
  issueQueues.set(key, task);
  return true;
}

async function runForEvent(key: string, event: string, status?: string, statusChangedTo?: string) {
  if (event === "jira:issue_created") return runAgent("local-story-refiner", key, "A new Story was created. Refine its description from the issue and comments, then update Jira.");
  if (event !== "jira:issue_updated") return;
  if (statusChangedTo === "In Progress" && status === "In Progress") {
    await runAgent("local-qa-test-discovery", key, "The Story is now In Progress. Analyze existing Playwright coverage and comment missing automation scenarios.");
    await moveToStatus("qa", key, "QA AUTOMATION");
    return;
  }
  if (statusChangedTo === "QA AUTOMATION" && status === "QA AUTOMATION") {
    await runAgent("local-test-author", key, "The Story is now in QA AUTOMATION. Author the missing Playwright tests from the discovery comment, run them, and report results.");
    await moveToStatus("test-author", key, "Done");
  }
}

function runAgent(agent: string, key: string, prompt: string) {
  return new Promise<void>((resolve, reject) => {
    const botRole = agent === "local-story-refiner" ? "refinement" : agent === "local-qa-test-discovery" ? "qa" : "test-author";
    const child = spawn("opencode", ["run", "--agent", agent, "--dir", process.cwd(), `${prompt} Jira issue ${key}. Use scripts/jira-bot.mjs for every Jira write so the operation is authored by the assigned bot identity.`], { cwd: process.cwd(), stdio: "inherit", env: { ...process.env, JIRA_BOT_ROLE: botRole } });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`Agent ${agent} exited with ${code}`)));
  });
}
