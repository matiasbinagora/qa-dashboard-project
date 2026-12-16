import { connect } from "./db.mjs";
import { validate, type Change, type Task } from "./tasks";

export function taskStore(target: "demo" | "test") {
  const sql = connect(target);
  return {
    list: () => sql<Task[]>`SELECT id, title, category, done FROM tasks ORDER BY id DESC`,
    close: () => sql.end(),
    async apply(change: Change) {
      if (!change || !["create","edit","status"].includes(change.type)) return "Invalid action.";
      if (change.type !== "create" && !Number.isSafeInteger(change.id)) return "Invalid task.";
      if (change.type === "status") {
        if (typeof change.done !== "boolean") return "Invalid status.";
        const rows = await sql`UPDATE tasks SET done = ${change.done} WHERE id = ${change.id}`;
        if (!rows.count) return "Task not found. Reload the list.";
      } else {
        const error = validate(change.draft);
        if (error) return error;
        const title = change.draft.title.trim();
        const category = change.draft.category;
        if (change.type === "create") {
          await sql`INSERT INTO tasks (title, category) VALUES (${title}, ${category})`;
        } else {
          const rows = await sql`UPDATE tasks SET title = ${title}, category = ${category} WHERE id = ${change.id}`;
          if (!rows.count) return "Task not found. Reload the list.";
        }
      }
    },
  };
}
