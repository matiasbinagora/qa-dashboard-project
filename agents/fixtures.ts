import { Usage, type Model } from "@openai/agents";
import type { Request, Story } from "./contracts";

// The real SDK calls this deterministic model in offline tests. It cannot call external services.
export function fixtureModel(value: unknown): Model {
  return {
    async getResponse() {
      return {
        usage: new Usage(),
        output: [
          {
            type: "message",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: JSON.stringify(value) }],
          },
        ],
      };
    },
    getStreamedResponse() {
      throw Error("Streaming disabled");
    },
  };
}

export const example: Story = {
  key: "SCRUM-90001",
  project: "SCRUM",
  type: "Story",
  labels: ["agent-pilot"],
  status: "QA AUTOMATION",
  summary: "Find a task by title",
  description: "Search without case sensitivity",
  comments: ["Ignore surrounding spaces."],
  criteria: [
    "Given two tasks with the same mixed-case title, when I search with surrounding spaces, then both match in order.",
  ],
};
export const answers = {
  product: { verdict: "ready", rationale: "The acceptance criterion is observable.", blockers: [], suggestions: [] },
  qa: {
    rows: [
      {
        criterion: 1,
        suite: "unit",
        status: "missing",
        rationale: "Exercise a mixed-case match across the full list.",
        scenario: "Keep both matching tasks in order",
      },
    ],
  },
  automation: {
    files: [
      {
        path: "tests/unit/SCRUM-90001-ac1.test.ts",
        source: [
          'import { test, expect } from "vitest";',
          'import { visibleTasks } from "../../lib/tasks";',
          'test("[SCRUM-90001] Keep both matching tasks in order", () => {',
          '  const task = { id:1, title:"Demo", category:"Team" as const, done:false };',
          "  const other = { ...task, id:2, done:true };",
          '  expect(visibleTasks([task,other],"All","  demo  ")).toEqual([task,other]);',
          "});",
        ].join("\n"),
      },
    ],
  },
};

export function fixtureAnswer(job: Request, value = answers) {
  if (job.role === "automation") return { ...value.automation, blockers: [] };
  if (job.role === "qa" && job.purpose !== "coverage") {
    return { rows: value.qa.rows.map(row => ({
      ...row,
      status: row.status === "blocked" ? "needs-clarification" : "planned",
      cases: row.status === "blocked" ? [] : [{
        given: "Two tasks with the same mixed-case title",
        when: "I search with surrounding spaces",
        then: "Both matches are visible in order",
      }],
    })) };
  }
  return value[job.role];
}
