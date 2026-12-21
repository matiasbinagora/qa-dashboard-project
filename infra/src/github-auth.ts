import { sign } from "node:crypto";
import { z } from "zod";
import { repo } from "./github";

export const githubAppCredentials = z.strictObject({
  appId: z.string().regex(/^\d+$/),
  privateKey: z.string().min(1),
});

export async function githubApi(token: string, path: string, body?: object): Promise<unknown> {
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
  if (!response.ok) throw Error("GitHub API request failed (HTTP " + response.status + ")");
  return response.status === 204 ? undefined : response.json();
}

export async function installationToken(
  { appId, privateKey }: z.infer<typeof githubAppCredentials>,
  permissions: { actions: "write" } | { contents: "write"; pull_requests: "write" },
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
