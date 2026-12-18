import { readFileSync } from "node:fs";
import { request } from "./contracts";
import { execute, codexReview } from "./roles";

async function main() {
  const job = request.parse(JSON.parse(readFileSync(0, "utf8")));
  const model = process.env.OPENAI_MODEL;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || !model) throw Error("Missing model configuration");
  const review =
    job.role === "automation" && process.env.USE_CODEX === "1" ? codexReview(apiKey) : undefined;
  const usage = { inputTokens: 0, outputTokens: 0 };
  const result = await execute(job, model, review, (counts) => Object.assign(usage, counts));
  process.stdout.write(JSON.stringify({ result, usage }));
}
main().catch(() => {
  console.error("Agent request failed. Check role inputs, model access, and output schema.");
  process.exitCode = 1;
});
