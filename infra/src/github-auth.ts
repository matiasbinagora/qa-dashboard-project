import { sign } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { sha } from "../../agents/contracts";
import { repo } from "./github";

export const githubAppCredentials = z.strictObject({
  appId: z.string().regex(/^\d+$/),
  privateKey: z.string().min(1),
});

export async function githubApi(token: string, path: string, body?: object, allowMissing = false): Promise<unknown> {
  const method = body ? "POST" : "GET";
  const response = await fetch("https://api.github.com/" + path, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: "Bearer " + token,
      "content-type": "application/json",
      "x-github-api-version": "2022-11-28",
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  }).catch(cause => {
    throw Error("GitHub API transport failed for " + method + " " + path.split("?")[0], { cause });
  });
  if (allowMissing && response.status === 404) return undefined;
  if (!response.ok) throw Error("GitHub API request failed (HTTP " + response.status + ")");
  return response.status === 204 ? undefined : response.json();
}

export async function githubMainHead(token: string) {
  const read = async () => z.object({ object: z.object({ sha }) }).parse(
    await githubApi(token, "repos/" + repo + "/git/ref/heads/main"),
  ).object.sha;

  for (const delay of [250, 750]) {
    try {
      return await read();
    } catch (error) {
      const transport = error instanceof Error ? error.cause : undefined;
      const code = transport instanceof Error
        ? (transport.cause as NodeJS.ErrnoException | undefined)?.code
        : undefined;
      const timeout = transport instanceof Error && transport.name === "TimeoutError";
      if (!timeout && !["UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN"].includes(code ?? ""))
        throw error;
      console.warn("Retrying GitHub main ref read after a transport failure");
      await sleep(delay);
    }
  }
  return read();
}

export async function installationToken(
  { appId, privateKey }: z.infer<typeof githubAppCredentials>,
  permissions: { contents: "write"; pull_requests: "write" },
) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = encode({ alg: "RS256", typ: "JWT" }) + "." +
    encode({ iss: appId, iat: now - 60, exp: now + 540 });
  const jwt = claims + "." + sign("RSA-SHA256", Buffer.from(claims), privateKey).toString("base64url");

  const installation = z.object({
    id: z.number().int().positive(),
    app_slug: z.literal("cli-qa-agent"),
    target_type: z.literal("User"),
    account: z.object({ login: z.literal("matiasbinagora") }),
  }).parse(await githubApi(jwt, "repos/" + repo + "/installation"));
  const granted = z.object({
    token: z.string().min(1),
    permissions: z.record(z.string(), z.string()),
    repositories: z.tuple([z.object({ full_name: z.literal(repo) })]),
  }).parse(await githubApi(jwt, "app/installations/" + installation.id + "/access_tokens", {
    repositories: [repo.split("/")[1]],
    permissions,
  }));
  const { metadata = "read", ...grantedPermissions } = granted.permissions;
  if (metadata !== "read" || Object.keys(grantedPermissions).length !== Object.keys(permissions).length ||
    Object.entries(permissions).some(([key, value]) => grantedPermissions[key] !== value))
    throw Error("Unexpected GitHub installation token permissions");
  return granted.token;
}
