import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { App } from "aws-cdk-lib";
import { Template, Match } from "aws-cdk-lib/assertions";
import { Pilot } from "../src/stack";
import { stage } from "../src/assets";

test("isolated CDK synthesis, bounded resources and least privilege", (t) => {
  const assets = stage();
  t.after(() => rmSync(assets.dir, { recursive: true, force: true }));
  for (const dir of [assets.demo, assets.agent]) {
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).join("\n");
    assert.doesNotMatch(files, /\.env|node_modules|\.git|\.aws|\.phase1|old\/|snapshots|cdk.out|\.worktrees/);
    assert.ok(!files.includes("live.ts"));
  }
  const template = Template.fromStack(new Pilot(new App({ autoSynth: false }), assets));
  template.hasParameter("PilotIssue", { Default: "OFF" });
  template.hasParameter("LaunchLimit", { Default: 9, MaxValue: 30 });
  template.resourceCountIs("AWS::Lambda::Function", 4);
  template.resourceCountIs("AWS::ECS::TaskDefinition", 4);
  for (const type of [
    "AWS::ECS::Service",
    "AWS::EC2::NatGateway",
    "AWS::EC2::SecurityGroupIngress",
    "AWS::RDS::DBInstance",
  ])
    template.resourceCountIs(type, 0);
  template.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey: "POST /api/jira/webhook" });
  template.hasResource("AWS::DynamoDB::Table", {
    DeletionPolicy: "Retain",
    Properties: {
      StreamSpecification: { StreamViewType: "NEW_IMAGE" },
      BillingMode: "PAY_PER_REQUEST",
      TimeToLiveSpecification: { AttributeName: "expires", Enabled: true },
    },
  });
  template.hasResource("AWS::S3::Bucket", {
    DeletionPolicy: "Retain",
    Properties: {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      BucketEncryption: Match.anyValue(),
      LifecycleConfiguration: Match.anyValue(),
    },
  });
  template.hasResourceProperties("AWS::SQS::Queue", {
    FifoQueue: true,
    SqsManagedSseEnabled: true,
    RedrivePolicy: { maxReceiveCount: 10 },
  });
  template.resourceCountIs("AWS::Lambda::EventSourceMapping", 2);
  template.hasResourceProperties("AWS::Events::Rule", {
    EventPattern: { detail: { lastStatus: ["STOPPED"] } },
  });
  template.hasResourceProperties("AWS::Events::Rule", { ScheduleExpression: "rate(5 minutes)" });
  const policies = Object.entries(template.findResources("AWS::IAM::Policy"));
  for (const role of ["product", "qa", "automation"]) {
    const policy = JSON.stringify(policies.find(([id]) => id.startsWith(role + "TaskRole"))?.[1]);
    assert.ok(policy.includes("/inputs/" + role + "/*"));
    assert.ok(policy.includes("/reports/" + role + "/*"));
    assert.equal(policy.includes("/snapshots/*"), role !== "product");
    assert.doesNotMatch(policy, /secretsmanager|dynamodb|ecs:RunTask|s3:Delete/);
  }
  const dispatcher = JSON.stringify(policies.find(([id]) => id.startsWith("dispatch"))?.[1]);
  assert.match(dispatcher, /iam:PassedToService/);
  assert.doesNotMatch(dispatcher, /DemoTask|secretsmanager/);
  assert.doesNotMatch(JSON.stringify(template.toJSON()), /sk-proj-|ghp_|ngrok|\.env|localhost:5543/);
});
