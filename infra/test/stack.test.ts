import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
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
  const app = new App({ autoSynth: false, context: { accountTag: "Example", stageTag: "dev" } });
  const stack = new Pilot(app, assets);
  const template = Template.fromStack(stack);
  const assembly = app.synth();
  const required = { Project: "qa-dashboard", Account: "Example", STAGE: "dev" };
  assert.deepEqual(assembly.getStackByName(stack.stackName).tags, required);
  const manifest = JSON.parse(
    readFileSync(join(assembly.directory, stack.stackName + ".assets.json"), "utf8"),
  );
  for (const [group, key, prefix] of [
    ["dockerImages", "imageTag", "qa-dashboard-"],
    ["files", "objectKey", "qa-dashboard/"],
  ]) {
    const entries = Object.values<{ destinations: Record<string, Record<string, string>> }>(manifest[group]);
    assert.ok(entries.length);
    for (const asset of entries) {
      for (const dest of Object.values(asset.destinations)) assert.ok(dest[key].startsWith(prefix));
    }
  }
  // These CloudFormation resource types have no Tags property. New types must
  // either carry Project or be explicitly reviewed here.
  const untaggable = new Set([
    "AWS::ApiGatewayV2::Integration",
    "AWS::ApiGatewayV2::Route",
    "AWS::EC2::Route",
    "AWS::EC2::SubnetRouteTableAssociation",
    "AWS::EC2::VPCGatewayAttachment",
    "AWS::IAM::Policy",
    "AWS::Lambda::Permission",
    "AWS::S3::BucketPolicy",
    "AWS::SQS::QueuePolicy",
  ]);
  type TagList = Record<string, string> | { Key: string; Value: string }[];
  type Resource = { Type: string; Properties?: { Tags?: TagList } };
  for (const [id, resource] of Object.entries<Resource>(template.toJSON().Resources)) {
    if (untaggable.has(resource.Type)) continue;
    const tags = resource.Properties?.Tags;
    for (const [key, value] of Object.entries(required)) {
      const values = Array.isArray(tags)
        ? tags.filter((tag) => tag.Key === key).map((tag) => tag.Value)
        : [tags?.[key]];
      assert.deepEqual(values, [value], id + " " + key);
    }
  }
  template.hasParameter("PilotIssue", { Default: "OFF" });
  template.hasParameter("RefinementByLabel", { Default: "OFF", AllowedPattern: "OFF|ON" });
  template.hasParameter("QaByLabel", { Default: "OFF", AllowedPattern: "OFF|ON" });
  template.hasResourceProperties("AWS::Lambda::Function", {
    Handler: "index.ingress",
    Environment: { Variables: {
      REFINEMENT_BY_LABEL: { Ref: "RefinementByLabel" }, QA_BY_LABEL: { Ref: "QaByLabel" },
    } },
  });
  template.hasParameter("LaunchLimit", { Default: 9, MinValue: 1, MaxValue: 150 });
  template.hasParameter("JiraFeedback", { Default: "OFF" });
  template.hasParameter("AutoPublish", { Default: "OFF" });
  template.hasParameter("GitHubOidcProviderArn", { Default: "" });
  template.resourceCountIs("AWS::Lambda::Function", 6);
  template.hasResourceProperties("AWS::Lambda::Function", {
    Handler: "index.results",
    Environment: { Variables: { MAX_LAUNCHES: { Ref: "LaunchLimit" } } },
  });
  const dashboards = Object.values(template.findResources("AWS::CloudWatch::Dashboard"));
  assert.equal(dashboards.length, 1);
  const dashboard = JSON.stringify(dashboards[0].Properties.DashboardBody);
  const logGroups = template.findResources("AWS::Logs::LogGroup");
  for (const prefix of ["dispatchLogs", "resultsLogs"]) {
    const groupId = Object.keys(logGroups).find(id => id.startsWith(prefix));
    assert.ok(groupId);
    assert.ok(dashboard.includes(groupId));
  }
  for (const field of [
    "daymark.pilot.capacity", "launchesAvailable", "daymark.job.state", "jobId", "avg(durationSeconds)",
    "ApproximateNumberOfMessagesVisible", "ApproximateNumberOfMessagesNotVisible",
    "ApproximateAgeOfOldestMessage", "StreamFailures", "DispatchFailures", "AWS/Lambda",
  ]) assert.ok(dashboard.includes(field), field);
  template.hasOutput("OperationsDashboard", { Value: dashboards[0].Properties.DashboardName });

  template.hasResourceProperties("AWS::Lambda::Function", {
    Handler: "jira-publisher.publish",
    ReservedConcurrentExecutions: 1,
    Environment: { Variables: {
      JIRA_FEEDBACK: { Ref: "JiraFeedback" },
      REFINEMENT_BY_LABEL: { Ref: "RefinementByLabel" },
      QA_BY_LABEL: { Ref: "QaByLabel" },
    } },
  });
  template.hasResourceProperties("AWS::Lambda::Function", {
    Handler: "automation-publisher.publish",
    ReservedConcurrentExecutions: 1,
    Environment: { Variables: {
      REFINEMENT_BY_LABEL: Match.absent(),
      QA_BY_LABEL: { Ref: "QaByLabel" },
      AUTO_PUBLISH: { Ref: "AutoPublish" },
      JIRA_FEEDBACK: { Ref: "JiraFeedback" },
    } },
  });
  template.hasResource("AWS::IAM::Role", {
    Condition: "HasGitHubOidcProvider",
    Properties: {
      AssumeRolePolicyDocument: { Statement: [Match.objectLike({
        Action: "sts:AssumeRoleWithWebIdentity",
        Principal: { Federated: { Ref: "GitHubOidcProviderArn" } },
        Condition: { StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub":
            "repo:matiasbinagora@20525266/qa-dashboard-project@1499645261:environment:daymark-publish",
        } },
      })] },
    },
  });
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
  template.resourceCountIs("AWS::Lambda::EventSourceMapping", 4);
  template.hasResourceProperties("AWS::Events::Rule", {
    EventPattern: { detail: { lastStatus: ["STOPPED"] } },
  });
  template.hasResourceProperties("AWS::Events::Rule", { ScheduleExpression: "rate(5 minutes)" });
  const policies = Object.entries(template.findResources("AWS::IAM::Policy"));
  for (const role of ["product", "qa", "automation"]) {
    const policy = JSON.stringify(policies.find(([id]) => id.startsWith(role + "TaskRole"))?.[1]);
    assert.ok(policy.includes("/inputs/" + role + "/*"));
    assert.ok(policy.includes("/reports/" + role + "/*"));
    assert.match(policy, /s3:PutObjectTagging/);
    assert.equal(policy.includes("/snapshots/*"), role === "automation");
    assert.doesNotMatch(policy, /secretsmanager|dynamodb|ecs:RunTask|s3:Delete/);
  }
  const dispatcher = JSON.stringify(policies.find(([id]) => id.startsWith("dispatch"))?.[1]);
  assert.match(dispatcher, /iam:PassedToService/);
  assert.match(dispatcher, /ecs:TagResource/);
  assert.match(dispatcher, /"ecs:CreateAction":"RunTask"/);
  assert.match(dispatcher, /"aws:RequestTag\/Project":"qa-dashboard"/);
  assert.match(dispatcher, /"aws:RequestTag\/Account":"Example"/);
  assert.match(dispatcher, /"aws:RequestTag\/STAGE":"dev"/);
  template.hasResourceProperties("AWS::Lambda::Function", {
    Handler: "index.dispatch",
    Environment: { Variables: { ACCOUNT_TAG: "Example", STAGE_TAG: "dev" } },
  });
  assert.doesNotMatch(dispatcher, /DemoTask|secretsmanager/);
  const reviewPublisher = JSON.stringify(policies.find(([id]) => id.startsWith("automationReviewServiceRole"))?.[1]);
  const runnerRole = template.findResources("AWS::IAM::Role").AutomationReviewRunner15688E51;
  const runner = JSON.stringify(runnerRole);
  assert.match(reviewPublisher, /"Action":"ssm:GetParameter"/);
  assert.match(reviewPublisher, /:parameter\/daymark\/github-qa-app"/);
  assert.match(reviewPublisher, /:parameter\/daymark\/jira-test-author"/);
  assert.match(reviewPublisher, /reports\/automation\/\*/);
  assert.doesNotMatch(reviewPublisher, /reports\/qa|snapshots|secretsmanager|ssm:PutParameter/);
  assert.match(runner, /"Action":"ssm:GetParameter"/);
  assert.match(runner, /:parameter\/daymark\/github-qa-app"/);
  assert.match(runner, /:parameter\/daymark\/jira-test-author"/);
  assert.doesNotMatch(runner, /ssm:PutParameter/);
  const runnerStatements: { Action: string | string[]; Resource: unknown }[] =
    runnerRole.Properties.Policies.flatMap(
      (policy: { PolicyDocument: { Statement: unknown[] } }) => policy.PolicyDocument.Statement,
    );
  assert.deepEqual(
    runnerStatements.filter(statement => JSON.stringify(statement.Action).includes("secretsmanager:")),
    [{
      Action: "secretsmanager:GetSecretValue",
      Effect: "Allow",
      Resource: { "Fn::Join": ["", [
        "arn:", { Ref: "AWS::Partition" }, ":secretsmanager:", { Ref: "AWS::Region" },
        ":", { Ref: "AWS::AccountId" }, ":secret:daymark/openai-??????",
      ]] },
    }],
  );
  assert.doesNotMatch(JSON.stringify(template.toJSON()), /sk-proj-|ghp_|ngrok|\.env|localhost:5543/);
});
