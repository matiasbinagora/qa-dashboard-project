import assert from "node:assert/strict";
import { test } from "node:test";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { readReviewParameter, reviewParameters } from "../src/review-parameters";

test("reads only the requested encrypted review parameter with decryption enabled", async (t) => {
  const name = reviewParameters.githubApp;
  const client = new SSMClient({ region: "us-east-1" });
  const credential = { appId: "123", privateKey: "example key" };
  t.mock.method(client, "send", async (command: GetParameterCommand) => {
    assert.ok(command instanceof GetParameterCommand);
    assert.deepEqual(command.input, { Name: name, WithDecryption: true });
    return { Parameter: { Name: name, Type: "SecureString", Value: JSON.stringify(credential) } };
  });
  assert.deepEqual(await readReviewParameter(name, client), credential);
});

test("rejects unchecked review parameter types and keeps invalid values out of errors", async (t) => {
  const name = reviewParameters.jiraTestAuthor;
  const client = new SSMClient({ region: "us-east-1" });
  let type = "String";
  const value = "example invalid credential value";
  t.mock.method(client, "send", async () => ({ Parameter: { Name: name, Type: type, Value: value } }));
  await assert.rejects(readReviewParameter(name, client), /Expected an encrypted QA review parameter/);
  type = "SecureString";
  await assert.rejects(readReviewParameter(name, client), {
    message: "Invalid JSON in the QA review parameter",
  });
});
