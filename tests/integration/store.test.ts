import { execFileSync } from "node:child_process";
import { beforeEach, afterAll, test, expect } from "vitest";
import { taskStore } from "../../lib/store";

const store = taskStore("test");
beforeEach(() => { execFileSync(process.execPath, ["scripts/reset.mjs", "test"]); });
afterAll(() => store.close());

test("[SCRUM-10] [F01] reject blanks without inserting and persist a trimmed task", async () => {
  const before = await store.list();
  expect(await store.apply({ type:"create", draft:{title:" ",category:"Team"} })).toBeTruthy();
  expect(await store.list()).toEqual(before);
  await store.apply({type:"create",draft:{title:"  Team's standup ",category:"Team"}});
  expect((await store.list())[0]).toMatchObject({title:"Team's standup",done:false});
});

test("[SCRUM-11] [F02] preserve identity, status, and unrelated records on edit", async () => {
  const before = await store.list();
  const selected = before.find(task => task.done)!;
  const draft = {title:"Revised",category:"Team"} as const;
  await store.apply({type:"edit", id:selected.id, draft});
  expect(await store.list()).toEqual(before.map(task =>
    task.id === selected.id ? {...task,...draft} : task));
});

test("[SCRUM-12] [F03] persist both status transitions and reject missing tasks", async () => {
  const [first] = await store.list();
  for (const done of [true,false]) {
    await store.apply({type:"status",id:first.id,done});
    expect((await store.list())[0]).toEqual({...first,done});
  }
  expect(await store.apply({type:"status",id:-1,done:true})).toBeTruthy();
});
