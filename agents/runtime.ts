import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { request, type Request } from "./contracts";

// Trusted caller owns the job. Workers get no Git checkout, Docker socket or publishing credentials.
type ModelConfig = { model?: string; apiKey?: string; useCodex?: boolean };

export async function runModel(input: Request, config: ModelConfig = {
  model: process.env.OPENAI_MODEL,
  apiKey: process.env.OPENAI_API_KEY,
  useCodex: process.env.USE_CODEX === "1",
}) {
  const job = request.parse(input);
  if (!config.model || !config.apiKey)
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
        ...(job.role === "automation" && config.useCodex ? ["-e", "USE_CODEX"] : []),
        "daymark-agent:phase4",
      ],
      {
        input: JSON.stringify(job),
        encoding: "utf8",
        timeout: 150_000,
        env: { ...process.env, OPENAI_MODEL: config.model, OPENAI_API_KEY: config.apiKey,
          USE_CODEX: config.useCodex ? "1" : undefined },
      },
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

export async function dockerAgent(input: Request, config?: ModelConfig) {
  return (await runModel(input, config)).result;
}
