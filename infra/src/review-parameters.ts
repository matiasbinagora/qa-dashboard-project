import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

export const reviewParameters = {
  githubApp: "/daymark/github-qa-app",
  jiraTestAuthor: "/daymark/jira-test-author",
} as const;

const ssm = new SSMClient({ region: "us-east-1" });

export async function readReviewParameter(
  name: (typeof reviewParameters)[keyof typeof reviewParameters],
  client = ssm,
): Promise<unknown> {
  const { Parameter } = await client.send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  if (Parameter?.Name !== name || Parameter.Type !== "SecureString" || !Parameter.Value)
    throw Error("Expected an encrypted QA review parameter");
  try {
    return JSON.parse(Parameter.Value);
  } catch {
    throw Error("Invalid JSON in the QA review parameter");
  }
}
