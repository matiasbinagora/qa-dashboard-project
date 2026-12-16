import { connect } from "../lib/db.mjs";

const target = process.argv[2] ?? "demo";
if (!["test", "demo"].includes(target)) throw Error("Expected demo or test");
const sql = connect(target);
try {
  await sql.begin(async (tx) => {
    await tx`CREATE TABLE IF NOT EXISTS tasks (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
      category text NOT NULL,
      done boolean NOT NULL DEFAULT false
    )`;
    await tx`TRUNCATE tasks RESTART IDENTITY`;
    await tx`INSERT INTO tasks (title, category, done) VALUES
      ('Share weekly progress with the team', 'Team', true),
      ('Update the onboarding checklist', 'Product', true),
      ('Plan Friday’s team retrospective', 'Team', false),
      ('Fix the mobile navigation layout', 'Engineering', false),
      ('Draft release notes for the next sprint', 'Product', false),
      ('Review the new dashboard designs', 'Design', false)`;
  });
  console.log("Reset six tasks in " + target);
} finally {
  await sql.end();
}
