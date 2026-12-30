import { expect, it } from "vitest";
import { activityFilter } from "../../ops/dashboard/aws.mjs";
import { samplePilot } from "../../ops/dashboard/sample.mjs";

it("applies the exact session cutoff to both live job queries", () => {
  expect(activityFilter(null)).toBe('filter event = "daymark.job.state"');
  expect(activityFilter(1_800_000_000_125)).toContain("toMillis(@timestamp) >= 1800000000125");
});

it("hides prior job counts and events without resetting capacity or queues", () => {
  const history = samplePilot(3);
  const demo = samplePilot(3, Date.now());
  expect(history.activity.events.length).toBeGreaterThan(0);
  expect(demo.activity).toEqual({ events: [], totals: [] });
  expect(demo.capacity).toEqual(history.capacity);
  expect(demo.queues).toEqual(history.queues);
  expect(samplePilot(3).activity).toEqual(history.activity);
});
