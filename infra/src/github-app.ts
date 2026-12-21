import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { botLogin, remote, repo } from "./github";
import { githubApi, installationToken } from "./github-auth";

export const botEmail = "328753608+" + botLogin + "@users.noreply.github.com";

function localCredentials() {
  const appId = process.env.QA_GITHUB_APP_ID;
  const keyFile = process.env.QA_GITHUB_APP_KEY_FILE;
  if (!appId || !/^\d+$/.test(appId) || !keyFile || !isAbsolute(keyFile))
    throw Error("Set QA_GITHUB_APP_ID and the absolute QA_GITHUB_APP_KEY_FILE path to publish");

  return { appId, privateKey: readFileSync(keyFile, "utf8") };
}

export async function githubPublisher(credentials = localCredentials()) {
  const token = await installationToken(credentials, { contents: "write", pull_requests: "write" });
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
