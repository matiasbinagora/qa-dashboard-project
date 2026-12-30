const sampleStartedAt = Date.now();

/**
 * @param {number} hours
 * @param {number | null} [demoSince]
 */
export function samplePilot(hours, demoSince = null) {
  const now = Date.now();
  const cutoff = Math.max(now - hours * 3600_000, demoSince ?? 0);
  const events = [
    [3, "automation", "completed", 44], [4, "automation", "admitted", null],
    [4.5, "qa", "completed", 38], [5.2, "qa", "admitted", null],
    [8, "product", "completed", 23], [8.4, "product", "admitted", null],
  ].map(([minutes, role, state, duration], i) => ({
    time: new Date(sampleStartedAt - minutes * 60_000).toISOString(), issue: "SCRUM-22", role, state, duration,
    jobId: `example-${Math.floor(i / 2) + 1}`,
  })).filter(event => Date.parse(event.time) >= cutoff);
  return {
    source: "sample", observedAt: new Date(now).toISOString(), hours, demoSince, issue: "SCRUM-22",
    revision: "c012100", stackStatus: "UPDATE_COMPLETE", dashboard: null,
    activity: { events, totals: events.map(({ role, state, duration }) => ({ role, state, duration, jobs: 1 })) },
    queues: [{ waiting: 0, inFlight: 0, delayed: 0 }, { waiting: 0, inFlight: 0, delayed: 0 }, { waiting: 2, inFlight: 0, delayed: 0 }],
    infrastructure: { oldest: null, errors: ["ingress", "forward", "dispatch", "results", "jiraFeedback", "automationReview"]
      .map(name => ({ name, count: name === "dispatch" ? 1 : 0 })) },
    capacity: { used: 29, limit: 33, available: 4 }, errors: [],
  };
}
