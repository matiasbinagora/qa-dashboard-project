export const categories = ["General", "Design", "Product", "Engineering", "Team"] as const;
export const filters = ["All", "Open", "Completed"] as const;
export type Filter = typeof filters[number];
export type Draft = { title: string; category: typeof categories[number] };
export type Task = Draft & { id: number; done: boolean };
export type Change =
  | { type: "create"; draft: Draft }
  | { type: "edit"; id: number; draft: Draft }
  | { type: "status"; id: number; done: boolean };

export function validate(draft: Draft) {
  if (typeof draft?.title !== "string" || !draft.title.trim()) return "Enter a task title.";
  if (draft.title.trim().length > 120) return "Use 120 characters or fewer.";
  if (!categories.includes(draft.category)) return "Choose a category.";
}

export function visibleTasks(tasks: Task[], filter: Filter, search = "") {
  const query = search.trim().toLowerCase();
  return tasks.filter(task =>
    (filter === "All" || task.done === (filter === "Completed")) &&
    task.title.toLowerCase().includes(query)
  );
}
