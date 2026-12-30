import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
export const region = "us-east-1";
const stackName = "DaymarkPilot";
const queueFields = ["ApproximateNumberOfMessages", "ApproximateNumberOfMessagesNotVisible", "ApproximateNumberOfMessagesDelayed"];
export const jira = "https://binagora-matias.atlassian.net";
export const github = "https://github.com/matiasbinagora/qa-dashboard-project";
export const windows = new Set([1, 3, 24]);

export class OperatorError extends Error {}

export async function aws(service, action, ...args) {
  try {
    const { stdout } = await run("aws", [
      service, action, ...args, "--region", region, "--output", "json", "--no-cli-pager", "--no-cli-auto-prompt",
    ], { timeout: 22_000, maxBuffer: 2_000_000 });
    return stdout.trim() ? JSON.parse(stdout) : {};
  } catch (error) {
    const detail = String(error.stderr ?? "");
    if (error.code === "ENOENT") throw new OperatorError("Install AWS CLI v2 to connect to the pilot.");
    if (/Operation not permitted.*[.]aws/i.test(detail))
      throw new OperatorError("This process cannot access the local AWS CLI session. Start the dashboard from your signed-in terminal.");
    if (/expired|credential|reauthenticate|login/i.test(detail))
      throw new OperatorError("AWS sign-in is required. Renew the CLI session and refresh.");
    if (/denied|not authorized/i.test(detail))
      throw new OperatorError(`The current AWS profile lacks permission for ${service} ${action}.`);
    throw new OperatorError(`AWS ${service} ${action} did not complete. Check the CLI connection and stack status.`);
  }
}

const by = (rows, key, field) => Object.fromEntries(rows.map(row => [row[key], row[field]]));
const params = response => by(response.Parameters, "ParameterKey", "ParameterValue");
const sum = values => values.reduce((total, value) => total + value, 0);

async function describe() {
  const { Stacks: [stack] } = await aws("cloudformation", "describe-stacks", "--stack-name", stackName);
  return { id: stack.StackId, status: stack.StackStatus, updated: stack.LastUpdatedTime,
    parameters: params(stack), outputs: by(stack.Outputs, "OutputKey", "OutputValue") };
}

let topologyCache;
async function topology(stack) {
  if (topologyCache?.id === stack.id && topologyCache.updated === stack.updated) return topologyCache.data;
  const { StackResourceSummaries: resources } = await aws("cloudformation", "list-stack-resources", "--stack-name", stack.id);
  const find = (prefix, type) => {
    const matches = resources.filter(r => r.ResourceType === type && r.LogicalResourceId.startsWith(prefix));
    if (matches.length !== 1) throw new OperatorError("The deployed stack does not match the Daymark resource layout.");
    return matches[0].PhysicalResourceId;
  };
  const data = {
    logGroups: ["dispatchLogs", "resultsLogs"].map(prefix => find(prefix, "AWS::Logs::LogGroup")),
    queues: ["Work", "StreamFailures", "DispatchFailures"].map(prefix => find(prefix, "AWS::SQS::Queue")),
    functions: resources.filter(r => r.ResourceType === "AWS::Lambda::Function").map(r => ({
      name: r.LogicalResourceId.slice(0, -8), physicalId: r.PhysicalResourceId,
    })),
  };
  topologyCache = { id: stack.id, updated: stack.updated, data };
  return data;
}

async function logs(groups, dates, query) {
  const { queryId } = await aws("logs", "start-query", "--log-group-names", ...groups,
    "--start-time", String(Math.floor(dates.start / 1000)), "--end-time", String(Math.ceil(dates.end / 1000)),
    "--query-string", query);
  for (let attempt = 0; attempt < 8; attempt++) {
    const result = await aws("logs", "get-query-results", "--query-id", queryId);
    if (result.status === "Complete") return result.results.map(row => by(row, "field", "value"));
    if (!["Running", "Scheduled"].includes(result.status)) break;
    await delay(1200);
  }
  await aws("logs", "stop-query", "--query-id", queryId).catch(() => {});
  throw new OperatorError("CloudWatch Logs Insights did not finish. Try a shorter time range.");
}

const jobEvent = 'filter event = "daymark.job.state"';

export function activityFilter(demoSince) {
  return demoSince === null ? jobEvent : `${jobEvent} | filter toMillis(@timestamp) >= ${demoSince}`;
}

async function jobEvents(groups, dates, demoSince) {
  const filter = activityFilter(demoSince);
  const [events, totals] = await Promise.all([
    logs(groups, dates, filter + " | fields @timestamp, issue, role, state, durationSeconds, jobId | sort @timestamp desc | limit 25"),
    logs(groups, dates, filter + " | stats count(*) as jobs, avg(durationSeconds) as avgSeconds by role, state"),
  ]);
  return {
    events: events.map(row => ({
      time: row["@timestamp"].replace(" ", "T") + "Z", issue: row.issue, role: row.role, state: row.state,
      duration: row.durationSeconds ? Number(row.durationSeconds) : null, jobId: row.jobId,
    })),
    totals: totals.map(row => ({
      role: row.role, state: row.state, jobs: Number(row.jobs), duration: row.avgSeconds ? Number(row.avgSeconds) : null,
    })),
  };
}

async function readQueue(url) {
  const { Attributes: a } = await aws("sqs", "get-queue-attributes", "--queue-url", url, "--attribute-names", ...queueFields);
  return { waiting: Number(a[queueFields[0]]), inFlight: Number(a[queueFields[1]]), delayed: Number(a[queueFields[2]]) };
}

async function metrics(resources, dates) {
  const request = (Id, Namespace, MetricName, Name, Value, Stat) => ({
    Id, MetricStat: { Metric: { Namespace, MetricName, Dimensions: [{ Name, Value }] }, Period: 300, Stat },
  });
  const queries = resources.functions.map((fn, index) =>
    request(`errors${index}`, "AWS/Lambda", "Errors", "FunctionName", fn.physicalId, "Sum"));
  queries.push(request("age", "AWS/SQS", "ApproximateAgeOfOldestMessage", "QueueName", resources.queues[0].split("/").at(-1), "Maximum"));
  const { MetricDataResults } = await aws("cloudwatch", "get-metric-data", "--start-time", new Date(dates.start).toISOString(),
    "--end-time", new Date(dates.end).toISOString(), "--metric-data-queries", JSON.stringify(queries));
  const results = Object.fromEntries(MetricDataResults.map(metric => [metric.Id, metric]));
  const usable = (key) => results[key]?.StatusCode === "Complete" ? results[key].Values : null;
  const errors = resources.functions.map((fn, index) => {
    const values = usable(`errors${index}`);
    return { name: fn.name, count: values === null ? null : sum(values) };
  });
  const ages = usable("age") ?? [];
  return { oldest: ages.length ? Math.max(...ages) : null, errors };
}

async function capacity(stack) {
  const { Item } = await aws("dynamodb", "get-item", "--table-name", stack.outputs.JournalTable,
    "--key", '{"id":{"S":"meter"}}', "--projection-expression", "launches", "--consistent-read");
  const used = Number(Item?.launches?.N ?? 0);
  const limit = Number(stack.parameters.LaunchLimit);
  return { used, limit, available: Math.max(0, limit - used) };
}

/**
 * @param {number} hours
 * @param {number | null} [demoSince]
 */
export async function readPilot(hours, demoSince = null) {
  const stack = await describe();
  const resources = await topology(stack);
  const end = Date.now();
  const dates = { end, start: end - hours * 3600_000 };
  const activityDates = { ...dates, start: Math.max(dates.start, demoSince ?? dates.start) };
  const [activity, queues, usage, infrastructure] = await Promise.allSettled([
    jobEvents(resources.logGroups, activityDates, demoSince), Promise.all(resources.queues.map(readQueue)),
    capacity(stack), metrics(resources, dates),
  ]);
  const value = result => result.status === "fulfilled" ? result.value : null;
  const errors = [["Job activity", activity], ["Queues", queues], ["Launch capacity", usage], ["Infrastructure metrics", infrastructure]]
    .filter(([, result]) => result.status === "rejected").map(([name, result]) =>
      `${name}: ${result.reason instanceof OperatorError ? result.reason.message : "Data unavailable."}`);
  return { source: "live", observedAt: new Date(end).toISOString(), hours, demoSince, issue: stack.parameters.PilotIssue,
    qaByLabel: stack.parameters.QaByLabel === "ON",
    revision: stack.parameters.Revision, stackStatus: stack.status, dashboard: stack.outputs.OperationsDashboard,
    activity: value(activity), queues: value(queues), capacity: value(usage), infrastructure: value(infrastructure), errors };
}

export function verifyLimitPreview(changes, resources) {
  const lambdas = new Set(resources);
  const changed = new Set();
  if (!changes?.length) return false;
  for (const { ResourceChange: r } of changes) {
    if (!r || r.Action !== "Modify" || !r.Details?.length) return false;
    const id = r.LogicalResourceId;
    if (lambdas.has(id)) {
      if (r.ResourceType !== "AWS::Lambda::Function" || r.Replacement !== "False"
        || r.Details.some(detail => detail.Target.Name !== "Environment")) return false;
      changed.add(id);
    } else if (!/^(Stopped|Reconcile)/.test(id) ||
      !((r.ResourceType === "AWS::Events::Rule" && r.Replacement === "False") ||
        (r.ResourceType === "AWS::Lambda::Permission" && ["False", "Conditional"].includes(r.Replacement))) ||
      r.Details.some(detail => detail.Evaluation !== "Dynamic" || detail.ChangeSource !== "ResourceAttribute"
        || !/^(results|Stopped|Reconcile)\w*\.Arn$/.test(detail.CausingEntity ?? "")
        || !["Targets", "FunctionName", "SourceArn"].includes(detail.Target.Name))) return false;
  }
  return changed.size === lambdas.size;
}

async function assertIdle(stack) {
  const { queues } = await topology(stack);
  const [{ Items }, ...counts] = await Promise.all([
    aws("dynamodb", "scan", "--table-name", stack.outputs.JournalTable, "--consistent-read", "--projection-expression", "#s",
      "--filter-expression", "#s IN (:pending,:launching,:running)", "--expression-attribute-names", '{"#s":"state"}',
      "--expression-attribute-values", '{":pending":{"S":"pending"},":launching":{"S":"launching"},":running":{"S":"running"}}'),
    ...queues.map(readQueue),
  ]);
  if (Items.length !== 0 || sum(Object.values(counts[0])) !== 0 || counts.slice(1).some(q => q.inFlight || q.delayed))
    throw new OperatorError("Wait for pending work or a queue replay to finish before increasing the limit.");
  for (const queue of queues.slice(1)) {
    const { Attributes } = await aws("sqs", "get-queue-attributes", "--queue-url", queue, "--attribute-names", "QueueArn");
    const { Results = [] } = await aws("sqs", "list-message-move-tasks", "--source-arn", Attributes.QueueArn);
    if (Results.some(task => ["RUNNING", "CANCELLING"].includes(task.Status)))
      throw new OperatorError("Wait for the dead-letter replay to finish before increasing the limit.");
  }
}

export async function increaseLaunchLimit(value, expected, notify) {
  if (!Number.isSafeInteger(value) || !Number.isSafeInteger(expected) || value <= expected)
    throw new OperatorError("Enter a whole number above the current limit.");
  const stack = await describe();
  if (!["CREATE_COMPLETE", "UPDATE_COMPLETE"].includes(stack.status) || Number(stack.parameters.LaunchLimit) !== expected)
    throw new OperatorError("The stack changed or is updating. Refresh and check the current limit.");
  const { TemplateBody } = await aws("cloudformation", "get-template", "--stack-name", stack.id, "--template-stage", "Original");
  const template = typeof TemplateBody === "string" ? JSON.parse(TemplateBody) : TemplateBody;
  const ceiling = template.Parameters.LaunchLimit.MaxValue;
  if (!Number.isSafeInteger(ceiling) || value > ceiling)
    throw new OperatorError(`The deployed template allows a launch limit up to ${ceiling}.`);
  const lambdas = Object.keys(template.Resources).filter(id =>
    ["index.dispatch", "index.results"].includes(template.Resources[id].Properties?.Handler));
  if (lambdas.length !== 2) throw new OperatorError("The deployed stack does not have the expected limit consumers.");
  await assertIdle(stack);
  const options = Object.keys(stack.parameters).map(ParameterKey => ParameterKey === "LaunchLimit"
    ? { ParameterKey, ParameterValue: String(value) } : { ParameterKey, UsePreviousValue: true });
  const { Id } = await aws("cloudformation", "create-change-set", "--stack-name", stack.id, "--change-set-type", "UPDATE",
    "--change-set-name", `daymark-local-limit-${randomUUID()}`, "--use-previous-template",
    "--parameters", JSON.stringify(options), "--capabilities", "CAPABILITY_IAM", "CAPABILITY_NAMED_IAM");
  let preview;
  for (let i = 0; i < 24; i++) {
    preview = await aws("cloudformation", "describe-change-set", "--change-set-name", Id);
    if (!["CREATE_PENDING", "CREATE_IN_PROGRESS"].includes(preview.Status)) break;
    await delay(2500);
  }
  const actual = params(preview);
  if (preview.Status !== "CREATE_COMPLETE" || preview.ExecutionStatus !== "AVAILABLE"
    || Object.entries(stack.parameters).some(([key, previous]) => actual[key] !== (key === "LaunchLimit" ? String(value) : previous))
    || !verifyLimitPreview(preview.Changes, lambdas))
    throw new OperatorError("The change set could not be verified. Review it in CloudFormation.");
  const current = await describe();
  if (current.status !== stack.status || current.updated !== stack.updated
    || Object.entries(stack.parameters).some(([key, previous]) => current.parameters[key] !== previous))
    throw new OperatorError("Another operator updated the stack. Refresh before retrying.");
  await assertIdle(current);
  await aws("cloudformation", "execute-change-set", "--change-set-name", Id);
  notify("Applying the verified CloudFormation change set…");
  for (let i = 0; i < 30; i++) {
    await delay(4000);
    const after = await describe();
    if (after.status === "UPDATE_COMPLETE" && Number(after.parameters.LaunchLimit) === value) return;
    if (after.status.includes("ROLLBACK") || after.status.endsWith("FAILED"))
      throw new OperatorError(`CloudFormation reports ${after.status}. Open the stack events to inspect it.`);
  }
  throw new OperatorError("CloudFormation is still processing the change. Check the stack before retrying.");
}
