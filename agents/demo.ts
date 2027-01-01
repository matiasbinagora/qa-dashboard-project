import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolatedChecks } from "./checks";
import { example, fixtureAnswer, fixtureModel } from "./fixtures";
import { branch, git, snapshot } from "./repository";
import { execute } from "./roles";
import { handle, type Ports } from "./workflow";

async function demo() {
  const revision = git(["rev-parse", "HEAD"]);
  const objects = git(["rev-parse", "--path-format=absolute", "--git-path", "objects"]);
  const dir = mkdtempSync(join(tmpdir(), "daymark-demo-"));
  try {
    // All new refs and objects live in a disposable bare repository. No checkout or remotes.
    git(["init", "--bare", "--quiet", dir]);
    Object.assign(process.env, {
      GIT_DIR: dir,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
      GIT_AUTHOR_NAME: "QA Demo",
      GIT_COMMITTER_NAME: "QA Demo",
      GIT_AUTHOR_EMAIL: "demo@example.invalid",
      GIT_COMMITTER_EMAIL: "demo@example.invalid",
    });
    const story = { ...example, status: "To Do" };
    const ports: Ports = {
      story: async () => story,
      ready: async (_, ready) => {
        story.labels = story.labels.filter(label => label !== "ai-ready").concat(ready ? ["ai-ready"] : []);
      },
      comment: async (issue, role, body) => console.log(issue, role, body),
      agent: (job) => execute(job, fixtureModel(fixtureAnswer(job))),
      branch,
      snapshot,
      checks: isolatedChecks,
      pullRequest: async (_, head) => {
        console.log(git(["diff", "--name-status", revision, head]));
        return "fixture:review/" + head;
      },
      finalRevision: async () => {
        throw Error("No merge in this demo");
      },
      done: async () => {
        throw Error("Review must precede closure");
      },
    };
    console.log(
      "Offline demo. Synthetic Story, model responses and pull request. Real SDK, Git and Docker checks.",
    );
    if ((await handle(story.key, { type: "created" }, ports)) !== "refined")
      throw Error("Refinement failed");
    story.status = "QA AUTOMATION";
    const result = await handle(
      story.key,
      { type: "updated", from: "In Progress", to: story.status, revision },
      ports,
    );
    if (result !== "review") throw Error("Expected a review, got " + result);
    console.log("Story remains open for review. Discarding temporary repository.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

demo().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
