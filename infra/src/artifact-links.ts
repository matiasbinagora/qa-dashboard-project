import { key, sha, type Role } from "../../agents/contracts";
import type { ArtifactLink } from "../../agents/jira-format";
import { repo } from "./github";
import { hash } from "./protocol";

export function revisionLink(revision: string): ArtifactLink {
  const commit = sha.parse(revision);
  return { label: "Analyzed revision " + commit.slice(0, 7), href: "https://github.com/" + repo + "/commit/" + commit };
}

export function reportLink(bucket: string, role: Role, id: string): ArtifactLink {
  if (!/^daymarkpilot-evidence[a-z0-9-]{1,42}$/.test(bucket)) throw Error("Unexpected evidence bucket");
  const url = new URL("https://s3.console.aws.amazon.com/s3/object/" + bucket);
  url.search = new URLSearchParams({ region: "us-east-1", prefix: "reports/" + role + "/" + hash.parse(id) + ".json" }).toString();
  const label = { product: "Refinement report", qa: "QA report", automation: "Automation proposal" }[role];
  return { label, href: url.href };
}

export function replyLink(issue: string, id: string): ArtifactLink {
  if (!/^\d{1,20}$/.test(id)) throw Error("Invalid Jira comment ID");
  return { label: "Human reply", href: "https://binagora-matias.atlassian.net/browse/" + key.parse(issue) + "?focusedCommentId=" + id };
}
