const $ = id => document.getElementById(id);
const labels = { product: "Story Reviewer", qa: "QA Planner", automation: "Test Author" };
const outcomes = ["completed", "blocked", "failed"];
const states = { admitted: "Admitted", completed: "Completed", blocked: "Blocked", failed: "Failed", unknown: "Unknown" };
const time = new Intl.DateTimeFormat("en", { dateStyle: "short", timeStyle: "medium" });
const number = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const display = value => Number.isFinite(value) ? number.format(value) : "—";
const seconds = value => Number.isFinite(value) ? `${display(value)} s` : "—";
const issueKey = value => typeof value === "string" && /^SCRUM-[1-9]\d*$/.test(value);
let config, snapshot, waitingTab, confirmLimit;
let pending = false;
let refreshQueued = false;
let lastAppState;
let launchChange;
let submittingLimit = false;
let capacityFresh = false;
const demoKey = "daymark.dashboard.demoSince";
const savedDemo = Number(sessionStorage.getItem(demoKey));
let demoSince = Number.isSafeInteger(savedDemo) && savedDemo > 0 && savedDemo <= Date.now() ? savedDemo : null;

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function status(value, modifier) {
  $("source").className = `source ${modifier}`;
  $("source").textContent = value;
}

function notice(messages) {
  $("alerts").hidden = !messages.length;
  $("alerts").textContent = messages.join("\n");
}

async function api(endpoint, options) {
  const response = await fetch(endpoint, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Request failed.");
  return result;
}

function links(data) {
  const byLabel = data?.qaByLabel === true;
  const story = !byLabel && issueKey(data?.issue) ? data.issue : undefined;
  const storyBase = config.jira + "/browse/";
  $("jira").href = story ? storyBase + story : config.jira + "/jira/software/projects/SCRUM/boards";
  if (story) $("issue").href = storyBase + story;
  else $("issue").removeAttribute("href");
  $("scope-label").textContent = byLabel ? "QA scope" : "Pilot Story";
  $("issue").textContent = byLabel ? "agent-pilot" : story ?? "—";
  $("revision").textContent = /^[a-f\d]{7,40}$/.test(data?.revision ?? "") ? `Revision ${data.revision.slice(0, 7)}` : "";
  $("actions").href = config.github + "/actions" + (story ? `?query=${encodeURIComponent(story)}` : "");
  $("prs").href = config.github + "/pulls" + (story ? `?q=${encodeURIComponent("is:pr " + story)}` : "");
  const dashboard = data?.dashboard || `DaymarkPilot-${config.region}-Operations`;
  $("cloudwatch").href = `https://${config.region}.console.aws.amazon.com/cloudwatch/home?region=${config.region}#dashboards:name=${encodeURIComponent(dashboard)}`;
}

function tableMessage(body, columns, message) {
  const cell = element("td", message, "empty");
  cell.colSpan = columns;
  const row = element("tr");
  row.append(cell);
  body.replaceChildren(row);
}

function renderActivity(activity) {
  const chart = $("chart");
  if (!activity) {
    chart.replaceChildren(element("p", "Agent activity is unavailable.", "empty"));
    renderEvents(null);
    return;
  }
  const groups = Object.keys(labels).map(role => {
    const totals = activity.totals.filter(row => row.role === role && outcomes.includes(row.state));
    const count = totals.reduce((total, row) => total + row.jobs, 0);
    const timed = totals.filter(row => Number.isFinite(row.duration));
    const timedJobs = timed.reduce((total, row) => total + row.jobs, 0);
    const duration = timedJobs ? timed.reduce((total, row) => total + row.duration * row.jobs, 0) / timedJobs : null;
    return { role, totals, count, duration };
  });
  const max = Math.max(...groups.map(group => group.count), 1);
  chart.replaceChildren(...groups.map(group => {
    const row = element("div", undefined, "chart-row");
    const rail = element("div", undefined, "rail");
    const details = outcomes.map(state => {
      const count = group.totals.find(item => item.state === state)?.jobs ?? 0;
      if (count) {
        const segment = element("span", undefined, `segment ${state}`);
        segment.style.width = `${count * 100 / max}%`;
        rail.append(segment);
      }
      return `${states[state]}: ${count}`;
    });
    rail.setAttribute("role", "img");
    if (group.duration !== null) details.push(`Average duration: ${seconds(group.duration)}`);
    rail.setAttribute("aria-label", `${labels[group.role]} — ${details.join(", ")}`);
    rail.title = details.join(" · ");
    row.append(element("span", labels[group.role]), rail, element("span", display(group.count), "count"));
    return row;
  }));
  if (!groups.some(group => group.count)) chart.append(element("p", "No terminal events in this range.", "empty"));
  renderEvents(activity);
}

function renderEvents(activity) {
  const selected = $("agent-filter").value;
  const events = activity?.events.filter(event => selected === "all" || event.role === selected);
  const body = $("event-rows");
  if (!events?.length) return tableMessage(body, 5, events ? "No matching job events in this range." : "Job events are unavailable.");
  body.replaceChildren(...events.map(event => {
    const row = element("tr");
    const issue = element("td", "—");
    if (issueKey(event.issue)) {
      const link = element("a", event.issue);
      link.href = config.jira + "/browse/" + event.issue;
      link.target = "_blank";
      link.rel = "noopener";
      issue.replaceChildren(link);
    }
    const state = element("td");
    const label = Object.hasOwn(states, event.state) ? event.state : "unknown";
    state.append(element("span", states[label], `state ${label}`));
    const observed = new Date(event.time);
    const duration = element("td", seconds(event.duration));
    if (event.jobId) duration.title = "Job ID: " + event.jobId;
    row.append(element("td", Number.isNaN(observed.valueOf()) ? "—" : time.format(observed)), issue,
      element("td", labels[event.role] ?? "—"), state, duration);
    return row;
  }));
}

function renderLaunchCapacity() {
  const capacity = snapshot?.capacity;
  const button = $("add-launches");
  const busy = submittingLimit || launchChange?.state === "working";
  const awaitingCapacity = launchChange?.state === "done" && capacity?.limit < launchChange.limit;
  const ready = config.operator && capacityFresh && capacity && !busy && !awaitingCapacity;
  button.disabled = !ready;
  $("limit-form").querySelector("button").disabled = !ready;
  if (!capacity) {
    delete button.dataset.balance;
    button.textContent = "Launch capacity unavailable";
    return;
  }
  const remaining = capacity.available;
  button.dataset.balance = remaining > 5 ? "high" : remaining === 5 ? "five" : "low";
  button.textContent = `${display(remaining)} ${remaining === 1 ? "launch" : "launches"} remaining${config.operator ? " · Add 5" : ""}`;
  button.title = config.operator ? "" : "Start the dashboard in operator mode to add launches.";
}

function render(data) {
  snapshot = data;
  links(data);
  const totals = data?.activity?.totals;
  const count = (...selected) => totals?.filter(row => selected.includes(row.state)).reduce((sum, row) => sum + row.jobs, 0);
  $("admitted").textContent = display(count("admitted"));
  $("completed").textContent = display(count("completed"));
  $("attention").textContent = display(count("blocked", "failed"));
  const work = data?.queues?.[0];
  $("queue-count").textContent = display(work ? work.waiting + work.inFlight : null);
  $("queue-hint").textContent = work ? `${work.waiting} waiting · ${work.inFlight} in flight` : "Waiting + in flight now";
  const queueTable = $("queues");
  if (data?.queues) {
    const names = ["Work", "Stream failures", "Dispatch failures"];
    queueTable.replaceChildren(...data.queues.map((queue, index) => {
      const row = element("tr");
      row.append(element("td", names[index]), element("td", display(queue.waiting)), element("td", display(queue.inFlight)));
      return row;
    }));
  } else tableMessage(queueTable, 3, "Current queue counts are unavailable.");
  const oldest = data?.infrastructure?.oldest;
  $("oldest").textContent = `Oldest work item (range peak): ${seconds(oldest)}`;
  const errors = data?.infrastructure?.errors;
  $("lambda-errors").replaceChildren(...(errors ? errors.map(error => element("li", `${error.name}: ${display(error.count)}`))
    : [element("li", "Infrastructure metrics are unavailable.")]));
  const capacity = data?.capacity;
  $("capacity").textContent = capacity ? `${capacity.available} available · ${capacity.used} used of ${capacity.limit}` : "Capacity is unavailable.";
  $("limit-form").hidden = !config.operator || !capacity;
  if (capacity) $("limit").min = String(capacity.limit + 1);
  renderLaunchCapacity();
  renderActivity(data?.activity);
}

function renderDemoScope() {
  $("demo-session").textContent = demoSince === null ? "Start demo session" : "Show history";
  $("demo-scope").hidden = demoSince === null;
  $("demo-scope").textContent = demoSince === null ? ""
    : `Demo session started ${time.format(new Date(demoSince))}. Showing new job activity.`;
}

function toggleDemoSession() {
  demoSince = demoSince === null ? Date.now() : null;
  if (demoSince === null) sessionStorage.removeItem(demoKey);
  else sessionStorage.setItem(demoKey, String(demoSince));
  renderDemoScope();
  if (snapshot) {
    render({ ...snapshot, demoSince, activity: demoSince === null ? null : { events: [], totals: [] } });
  }
  $("freshness").textContent = "Refreshing job activity…";
  void refresh();
}

async function refresh() {
  if (pending) { refreshQueued = true; return; }
  const hours = $("window").value;
  const since = demoSince;
  const request = new URLSearchParams({ hours });
  if (since !== null) request.set("demoSince", String(since));
  const isCurrent = () => hours === $("window").value && since === demoSince;
  pending = true;
  $("refresh").disabled = true;
  try {
    const data = await api(`/api/pilot?${request}`);
    if (!isCurrent()) return;
    capacityFresh = Boolean(data.capacity);
    render(data);
    const partial = data.errors.length > 0;
    status(data.source === "sample" ? "Sample data" : partial ? "Partial AWS data" : "Live AWS", data.source === "sample" ? "sample" : partial ? "stale" : "live");
    $("freshness").textContent = `Updated ${time.format(new Date(data.observedAt))} · ${data.source === "sample" ? "Illustrative metrics" : data.stackStatus}`;
    notice(data.errors);
  } catch (error) {
    if (!isCurrent()) return;
    capacityFresh = false;
    if (!snapshot || snapshot.hours !== Number(hours) || snapshot.demoSince !== since) render(null);
    else renderLaunchCapacity();
    status(snapshot ? "Stale data" : "AWS unavailable", "stale");
    $("freshness").textContent = snapshot ? `Last successful refresh: ${time.format(new Date(snapshot.observedAt))}` : "Live data is unavailable.";
    notice([error.message]);
  } finally {
    pending = false;
    $("refresh").disabled = false;
    if (refreshQueued) { refreshQueued = false; void refresh(); }
  }
}

async function pollRuntime() {
  try {
    const previousChange = launchChange;
    const { daymark, change } = await api("/api/runtime");
    const wasStarting = lastAppState === "starting";
    if (daymark.state !== lastAppState) {
      $("launch").replaceChildren(document.createTextNode(
        daymark.state === "ready" ? "Open Daymark " : daymark.state === "starting" ? "Starting Daymark…" : "Start Daymark ",
      ), element("span", "↗"));
      $("launch").disabled = daymark.state === "starting";
      lastAppState = daymark.state;
    }
    $("app-status").textContent = daymark.message;
    if (daymark.state === "ready" && waitingTab && !waitingTab.closed) {
      waitingTab.location.replace(daymark.url);
      waitingTab = undefined;
    } else if ((daymark.state === "failed" || (daymark.state === "idle" && wasStarting)) && waitingTab) {
      waitingTab.close();
      waitingTab = undefined;
    }
    if (!submittingLimit && previousChange === launchChange
      && (change.state !== launchChange?.state || change.message !== launchChange?.message)) {
      launchChange = change;
      $("limit-status").textContent = change.message ?? "";
      renderLaunchCapacity();
      if (change.state === "done" || change.state === "failed") void refresh();
    }
    if (document.visibilityState === "visible" || change.state === "working" || daymark.state === "starting")
      return window.setTimeout(pollRuntime, daymark.state === "starting" || change.state === "working" ? 1000 : 3500);
  } catch {
    $("app-status").textContent = "Local dashboard connection lost.";
  }
  window.setTimeout(pollRuntime, 5000);
}

$("launch").addEventListener("click", async () => {
  if (lastAppState === "ready") {
    window.open("http://127.0.0.1:3100", "_blank", "noopener");
    return;
  }
  waitingTab = window.open("about:blank", "_blank");
  if (waitingTab) {
    waitingTab.opener = null;
    waitingTab.document.title = "Starting Daymark";
    waitingTab.document.body.textContent = "Starting Daymark…";
  }
  try {
    const result = await api("/api/daymark/start", { method: "POST" });
    $("app-status").textContent = result.message;
    $("launch").disabled = result.state === "starting";
  } catch (error) {
    waitingTab?.close();
    waitingTab = undefined;
    $("app-status").textContent = error.message;
  }
});

function reviewLimit(limit) {
  const expected = snapshot?.capacity?.limit;
  if ($("add-launches").disabled || !Number.isSafeInteger(expected) || !Number.isSafeInteger(limit) || limit <= expected) return;
  confirmLimit = { expected, limit };
  $("confirm-copy").textContent = `Add ${display(limit - expected)} launches to DaymarkPilot? CloudFormation will raise the cumulative limit from ${display(expected)} to ${display(limit)}.`;
  $("confirm").returnValue = "";
  $("confirm").showModal();
}
$("add-launches").addEventListener("click", () => reviewLimit(snapshot?.capacity?.limit + 5));
$("limit-form").addEventListener("submit", event => {
  event.preventDefault();
  reviewLimit($("limit").valueAsNumber);
});
$("confirm").addEventListener("close", async event => {
  const request = confirmLimit;
  confirmLimit = undefined;
  if (event.target.returnValue !== "apply" || !request || $("add-launches").disabled) return;
  submittingLimit = true;
  renderLaunchCapacity();
  try {
    launchChange = await api("/api/launch-limit", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
    });
    $("limit-status").textContent = launchChange.message;
  } catch (error) {
    $("limit-status").textContent = error.message;
    void refresh();
  } finally {
    submittingLimit = false;
    renderLaunchCapacity();
  }
});

$("refresh").addEventListener("click", refresh);
$("demo-session").addEventListener("click", toggleDemoSession);
$("window").addEventListener("change", refresh);
$("agent-filter").addEventListener("change", () => renderEvents(snapshot?.activity));
try {
  config = await api("/api/config");
  links(null);
  renderDemoScope();
  $("demo-session").disabled = false;
  void refresh();
  void pollRuntime();
  window.setInterval(() => { if (document.visibilityState === "visible" && !pending) void refresh(); }, 30_000);
} catch (error) {
  status("Unavailable", "stale");
  notice([error.message]);
}
