import { readFile } from "node:fs/promises";

const env = process.env;
const base = new URL(env.JIRA_URL);
const email = env.JIRA_REFINEMENT_BOT_EMAIL;
const token = env.JIRA_REFINEMENT_BOT_API_TOKEN;
if (env.JIRA_PROJECT_KEY !== "SCRUM" || base.protocol !== "https:" ||
    !base.hostname.endsWith(".atlassian.net") || base.port || !email || !token) {
  throw Error("Check the SCRUM project, Jira site and refinement bot configuration.");
}
const tenant = await fetch(base.origin + "/_edge/tenant_info", {redirect:"error"});
if ((await tenant.json()).cloudId !== "55630bf8-9fbf-4bab-bf46-7df60196d267") {
  throw Error("Unexpected Jira tenant.");
}

async function jira(path, body) {
  const response = await fetch(base.origin + "/rest/api/3" + path, {
    redirect: "error",
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Basic " + Buffer.from(email + ":" + token).toString("base64"),
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw Error("Jira returned HTTP " + response.status);
  return response.json();
}

const markdown = await readFile(new URL("../FOUNDATION.md", import.meta.url), "utf8");
const stories = markdown.split(/^## /m).filter(section => /^F\d\d · /.test(section));
if (stories.map(s => s.slice(0,3)).join() !== "F01,F02,F03,F04") {
  throw Error("Expected exactly four founding Stories.");
}

const issues = [];
let nextPageToken;
do {
  const query = new URLSearchParams({
    jql: "project = SCRUM AND issuetype = Story ORDER BY key",
    fields: "summary,labels,status", maxResults: "100",
  });
  if (nextPageToken) query.set("nextPageToken", nextPageToken);
  const page = await jira("/search/jql?" + query);
  issues.push(...page.issues);
  nextPageToken = page.nextPageToken;
} while (nextPageToken);

const repo = "https://github.com/matiasbinagora/qa-dashboard-project";
const revision = "accdcdb5fef153424b7ec35fff0e92173bb4b0de";
const text = (value, href) => ({
  type: "paragraph", content: [{type:"text", text:value,
    ...(href ? {marks:[{type:"link",attrs:{href}}]} : {})}],
});

for (const section of stories) {
  const [heading, story, ...criteria] = section.trim().split("\n").filter(Boolean);
  const [ref, title] = heading.split(" · ");
  const label = "daymark-" + ref.toLowerCase();
  const summary = "[Daymark " + ref + "] " + title;
  const matches = issues.filter(({fields}) =>
    fields.labels.includes(label) || fields.summary.includes("[Daymark " + ref + "]"));
  const mapped = markdown.match(new RegExp("^[|] " + ref + " [|] (SCRUM-\\d+) [|]", "m"))?.[1];
  if (matches.length > 1 || (mapped && matches[0]?.key !== mapped)) {
    throw Error("Conflicting or missing Jira reference for " + ref + ". Verify before retrying.");
  }
  if (matches.length) {
    const {key,fields} = matches[0];
    if (!fields.labels.includes("foundation") || !fields.labels.includes(label)) {
      throw Error("Review labels on " + key);
    }
    console.log(ref, "existing", key, fields.status.name);
    continue;
  }
  if (!process.argv.includes("--apply")) {
    console.log(ref, "would create", summary);
    continue;
  }
  const description = {type:"doc",version:1,content:[
    text(story), text("Acceptance criteria"),
    ...criteria.map((line,index) => text((index+1)+". "+line.replace(/^- /,""))),
    text("Historical record of Daymark foundation work completed before this import. The bot created this Jira record only. Original authorship and dates are recorded in Git."),
    text("Implementation · accdcdb",repo+"/commit/"+revision),
    text("Founding Stories and evidence matrix",repo+"/blob/d9f0ad4abd41f520b827b8e430e387a0c06a35fc/FOUNDATION.md"),
    text("Playwright scenarios · "+ref,repo+"/blob/"+revision+"/e2e/tasks.spec.ts"),
  ]};
  const created = await jira("/issue", {fields:{
    project:{key:"SCRUM"},issuetype:{name:"Story"},summary,description,
    labels:["foundation",label],
  }});
  console.log(ref, "created", created.key);
}
