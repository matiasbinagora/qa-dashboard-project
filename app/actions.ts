"use server";

import { taskStore } from "../lib/store";
import type { Change } from "../lib/tasks";

const store = taskStore(process.env.DAYMARK_TEST === "1" ? "test" : "demo");

export async function getTasks() {
  return Array.from(await store.list());
}

export async function updateTask(change: Change) {
  const error = await store.apply(change);
  if (error) return { error };
  return { tasks: await getTasks() };
}
