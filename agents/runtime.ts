import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { request, type Request } from "./contracts";

// Trusted caller owns the job. Workers get no Git checkout, Docker socket or publishing credentials.
export async function runModel(input: Request) {
  const job = request.parse(input);
  if (!process.env.OPENAI_MODEL || !process.env.OPENAI_API_KEY)
    throw Error("Missing OpenAI configuration");
  const name = "daymark-model-" + randomUUID();
  try {
    const output = execFileSync(
      "docker",
      [
        "run",
        "--rm",
        "-i",
        "--name",
        name,
        "--read-only",
        "--tmpfs",
        "/tmp:rw,size=96m",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--pids-limit=128",
        "--memory=1g",
        "-e",
        "OPENAI_MODEL",
        "-e",
        "OPENAI_API_KEY",
        ...(job.role === "automation" ? ["-e", "USE_CODEX"] : []),
        "daymark-agent:phase4",
      ],
      { input: JSON.stringify(job), encoding: "utf8", timeout: 150_000 },
    );
    return JSON.parse(output) as {
      result: unknown;
      usage: { inputTokens: number; outputTokens: number };
    };
  } catch {
    try {
      execFileSync("docker", ["rm", "-f", name], { stdio: "ignore", timeout: 10_000 });
    } catch {
      /* Already removed. */
    }
    throw Error("Worker failed for " + job.role);
  }
}

export async function dockerAgent(input: Request) {
  return (await runModel(input)).result;
}
