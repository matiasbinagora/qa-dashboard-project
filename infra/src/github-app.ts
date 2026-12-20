import { execFileSync } from "node:child_process";
import { sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { botLogin, remote, repo } from "./github";

const slug = "cli-qa-agent";
export const botEmail = "328753608+" + botLogin + "@users.noreply.github.com";

const permissions = { contents: "write", pull_requests: "write" } as const;
const writeToken = z.object({
  token: z.string().min(1),
  permissions: z.strictObject({
    contents: z.literal(permissions.contents),
    pull_requests: z.literal(permissions.pull_requests),
    metadata: z.literal("read").optional(),
  }),
  repositories: z.tuple([z.object({ full_name: z.literal(repo) })]),
});

async function githubApi(token: string, path: string, body?: object): Promise<unknown> {
  const response = await fetch("https://api.github.com/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      accept: "application/vnd.github+json",
      authorization: "Bearer " + token,
      "content-type": "application/json",
      "x-github-api-version": "2022-11-28",
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw Error("GitHub API request failed (HTTP " + response.status + ")");
  return response.json();
}

export async function githubPublisher() {
  const appId = process.env.QA_GITHUB_APP_ID;
  const keyFile = process.env.QA_GITHUB_APP_KEY_FILE;
  if (!appId || !/^\d+$/.test(appId) || !keyFile || !isAbsolute(keyFile))
    throw Error("Set QA_GITHUB_APP_ID and the absolute QA_GITHUB_APP_KEY_FILE path to publish");

  // GitHub App authentication uses an RS256 JWT to exchange for an installation token.
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = encode({ alg: "RS256", typ: "JWT" }) + "." +
    encode({ iss: appId, iat: now - 60, exp: now + 540 });
  const jwt = claims + "." + sign("RSA-SHA256", Buffer.from(claims), readFileSync(keyFile)).toString("base64url");

  const installation = z.object({
    id: z.number().int().positive(),
    app_slug: z.literal(slug),
    target_type: z.literal("User"),
    account: z.object({ login: z.literal("matiasbinagora") }),
  }).parse(await githubApi(jwt, "repos/" + repo + "/installation"));
  const { token } = writeToken.parse(await githubApi(jwt, "app/installations/" + installation.id + "/access_tokens", {
    repositories: [repo.split("/")[1]],
    permissions,
  }));
  const credential = Buffer.from("x-access-token:" + token).toString("base64");
  return {
    api: (path: string, body?: object) => githubApi(token, "repos/" + repo + "/" + path, body),
    gitRemote: (args: string[]) => execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
      env: {
        PATH: process.env.PATH,
        GIT_DIR: process.env.GIT_DIR,
        GIT_ALTERNATE_OBJECT_DIRECTORIES: process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES,
        GIT_NO_REPLACE_OBJECTS: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
        GIT_CONFIG_COUNT: "2",
        GIT_CONFIG_KEY_0: "http." + remote + ".extraHeader",
        GIT_CONFIG_VALUE_0: "Authorization: Basic " + credential,
        GIT_CONFIG_KEY_1: "http.followRedirects",
        GIT_CONFIG_VALUE_1: "false",
      },
    }).trimEnd(),
  };
}
