import {
  App,
  ArnFormat,
  CfnCondition,
  CfnOutput,
  CfnParameter,
  DefaultStackSynthesizer,
  Duration,
  Fn,
  RemovalPolicy,
  Stack,
  Tags,
  aws_apigatewayv2 as api,
  aws_apigatewayv2_integrations as integrations,
  aws_cloudwatch as cw,
  aws_dynamodb as ddb,
  aws_ec2 as ec2,
  aws_ecs as ecs,
  aws_ecr_assets as ecr,
  aws_events as events,
  aws_events_targets as targets,
  aws_iam as iam,
  aws_lambda as lambda,
  aws_lambda_event_sources as sources,
  aws_logs as logs,
  aws_s3 as s3,
  aws_secretsmanager as secrets,
  aws_sqs as sqs,
} from "aws-cdk-lib";
import { project, roles } from "./protocol";
import type { stage } from "./assets";
import { reviewParameters } from "./review-parameters";

export class Pilot extends Stack {
  constructor(app: App, assets: ReturnType<typeof stage>) {
    super(app, "DaymarkPilot", {
      synthesizer: new DefaultStackSynthesizer({
        dockerTagPrefix: project + "-",
        bucketPrefix: project + "/",
      }),
    });
    const requiredTags: Record<string, string> = {
      Project: project,
      Account: this.node.tryGetContext("accountTag"),
      STAGE: this.node.tryGetContext("stageTag"),
    };
    for (const [key, value] of Object.entries(requiredTags)) {
      if (typeof value !== "string" || !/^[a-zA-Z0-9_.-]{1,128}$/.test(value)) {
        throw Error("Missing or invalid deployment tag " + key);
      }
      Tags.of(this).add(key, value);
    }
    const requestTags = Object.fromEntries(
      Object.entries(requiredTags).map(([key, value]) => ["aws:RequestTag/" + key, value]),
    );
    const param = (id: string, pattern: string, initial = "") =>
      new CfnParameter(this, id, {
        type: "String",
        allowedPattern: pattern,
        default: initial,
      }).valueAsString;
    const issue = param("PilotIssue", "OFF|SCRUM-[1-9][0-9]*", "OFF");
    const refinementByLabel = param("RefinementByLabel", "OFF|ON", "OFF");
    const qaByLabel = param("QaByLabel", "OFF|ON", "OFF");
    const jiraFeedback = param("JiraFeedback", "OFF|ON", "OFF");
    const autoPublish = param("AutoPublish", "OFF|ON", "OFF");
    const githubProvider = param("GitHubOidcProviderArn", "^$|arn:aws:iam::[0-9]{12}:oidc-provider/token.actions.githubusercontent.com");
    const hasProvider = new CfnCondition(this, "HasGitHubOidcProvider", {
      expression: Fn.conditionNot(Fn.conditionEquals(githubProvider, "")),
    });
    const bots = param("BotIds", "^$|[^, ]+,[^, ]+,[^, ]+");
    const revision = param("Revision", "^$|[a-f0-9]{40}");
    const snapshotHash = param("SnapshotHash", "^$|[a-f0-9]{64}");
    const model = param("Model", "[a-zA-Z0-9._-]+", "gpt-5.4-mini");
    const max = new CfnParameter(this, "LaunchLimit", {
      type: "Number",
      default: 9,
      minValue: 1,
      maxValue: 150,
    });
    const webhook = secrets.Secret.fromSecretNameV2(this, "Signature", "daymark/jira-webhook");
    const openai = secrets.Secret.fromSecretNameV2(this, "OpenAI", "daymark/openai");
    const table = new ddb.Table(this, "Journal", {
      partitionKey: { name: "id", type: ddb.AttributeType.STRING },
      billingMode: ddb.BillingMode.PAY_PER_REQUEST,
      encryption: ddb.TableEncryption.AWS_MANAGED,
      stream: ddb.StreamViewType.NEW_IMAGE,
      timeToLiveAttribute: "expires",
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const bucket = new s3.Bucket(this, "Evidence", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [
        { expiration: Duration.days(30), abortIncompleteMultipartUploadAfter: Duration.days(1) },
      ],
    });
    const alarm = (name: string, metric: cw.IMetric) =>
      new cw.Alarm(this, name, {
        metric,
        threshold: 1,
        evaluationPeriods: 1,
        treatMissingData: cw.TreatMissingData.NOT_BREACHING,
        comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      });
    const dead = (name: string, fifo: boolean) => {
      const queue = new sqs.Queue(this, name, {
        fifo,
        encryption: sqs.QueueEncryption.SQS_MANAGED,
        enforceSSL: true,
        retentionPeriod: Duration.days(14),
      });
      alarm(name + "Alarm", queue.metricApproximateNumberOfMessagesVisible({ statistic: "Maximum" }));
      return queue;
    };
    const failures = dead("StreamFailures", false);
    const dispatchFailures = dead("DispatchFailures", true);
    const queue = new sqs.Queue(this, "Work", {
      fifo: true,
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
      visibilityTimeout: Duration.seconds(180),
      retentionPeriod: Duration.days(4),
      deadLetterQueue: { queue: dispatchFailures, maxReceiveCount: 10 },
    });
    const vpc = new ec2.Vpc(this, "Network", {
      maxAzs: 2,
      natGateways: 0,
      subnetConfiguration: [{ name: "Tasks", subnetType: ec2.SubnetType.PUBLIC }],
    });
    const sg = new ec2.SecurityGroup(this, "Outbound", { vpc, allowAllOutbound: false });
    sg.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), "TLS for AWS and OpenAI");
    const cluster = new ecs.Cluster(this, "Cluster", { vpc });
    const group = (id: string) =>
      new logs.LogGroup(this, id + "Logs", {
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: RemovalPolicy.DESTROY,
      });
    const image = (id: string, directory: string) =>
      ecs.ContainerImage.fromDockerImageAsset(
        new ecr.DockerImageAsset(this, id, { directory, platform: ecr.Platform.LINUX_AMD64 }),
      );
    const agentImage = image("AgentImage", assets.agent);
    const tasks = roles.map((role) => {
      const task = new ecs.FargateTaskDefinition(this, role, { cpu: 256, memoryLimitMiB: 1024 });
      task.addContainer("agent", {
        image: agentImage,
        containerName: "agent",
        readonlyRootFilesystem: true,
        logging: ecs.LogDrivers.awsLogs({ logGroup: group(role), streamPrefix: role }),
        environment: { ROLE: role, BUCKET: bucket.bucketName, OPENAI_MODEL: model, TSX_DISABLE_CACHE: "1" },
        secrets: { OPENAI_API_KEY: ecs.Secret.fromSecretsManager(openai) },
      });
      const access = (action: string, path: string) =>
        task.addToTaskRolePolicy(
          new iam.PolicyStatement({ actions: [action], resources: [bucket.arnForObjects(path)] }),
        );
      access("s3:GetObject", "inputs/" + role + "/*");
      access("s3:PutObject", "reports/" + role + "/*");
      access("s3:PutObjectTagging", "reports/" + role + "/*");
      if (role === "automation") access("s3:GetObject", "snapshots/*");
      return task;
    });
    const demo = new ecs.FargateTaskDefinition(this, "Demo", { cpu: 512, memoryLimitMiB: 2048 });
    const demoLog = ecs.LogDrivers.awsLogs({ logGroup: group("Demo"), streamPrefix: "demo" });
    const database = demo.addContainer("db", {
      image: ecs.ContainerImage.fromRegistry("public.ecr.aws/docker/library/postgres:16-alpine"),
      logging: demoLog,
      command: ["postgres", "-c", "listen_addresses=127.0.0.1"],
      environment: { POSTGRES_USER: "daymark", POSTGRES_DB: "daymark", POSTGRES_HOST_AUTH_METHOD: "trust" },
      healthCheck: {
        command: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U daymark"],
        interval: Duration.seconds(5),
        retries: 8,
      },
    });
    const web = demo.addContainer("web", {
      containerName: "web",
      image: image("DemoImage", assets.demo),
      logging: demoLog,
    });
    web.addContainerDependencies({
      container: database,
      condition: ecs.ContainerDependencyCondition.HEALTHY,
    });
    demo.addToTaskRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "ssmmessages:CreateControlChannel",
          "ssmmessages:CreateDataChannel",
          "ssmmessages:OpenControlChannel",
          "ssmmessages:OpenDataChannel",
        ],
        resources: ["*"],
      }),
    );
    const subnets = vpc.publicSubnets.map((s) => s.subnetId).join(",");
    const code = lambda.Code.fromAsset(assets.lambda);
    const fn = (
      name: string, environment: Record<string, string>, limit: number,
      entry = "index." + name, seconds = 30,
    ) => {
      const handler = new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        code,
        handler: entry,
        environment,
        memorySize: 512,
        timeout: Duration.seconds(seconds),
        reservedConcurrentExecutions: limit,
        logGroup: group(name),
      });
      alarm(name + "Errors", handler.metricErrors({ statistic: "Sum" }));
      return handler;
    };
    const refinementBot = secrets.Secret.fromSecretNameV2(this, "JiraRefinementBot", "daymark/jira-refinement");
    const qaBot = secrets.Secret.fromSecretNameV2(this, "JiraQaBot", "daymark/jira-qa");
    const ingress = fn(
      "ingress",
      {
        TABLE: table.tableName,
        ISSUE: issue,
        REFINEMENT_BY_LABEL: refinementByLabel,
        QA_BY_LABEL: qaByLabel,
        BOT_IDS: bots,
        REVISION: revision,
        SNAPSHOT_HASH: snapshotHash,
        WEBHOOK_SECRET: webhook.secretName,
        REFINEMENT_SECRET: refinementBot.secretArn, QA_SECRET: qaBot.secretArn,
      },
      2,
    );
    webhook.grantRead(ingress);
    refinementBot.grantRead(ingress);
    qaBot.grantRead(ingress);
    table.grant(ingress, "dynamodb:GetItem", "dynamodb:PutItem");
    const http = new api.HttpApi(this, "Jira");
    const path = "/api/jira/webhook";
    http.addRoutes({
      path,
      methods: [api.HttpMethod.POST],
      integration: new integrations.HttpLambdaIntegration("Receive", ingress),
    });
    const defaultStage = http.defaultStage!.node.defaultChild as api.CfnStage;
    defaultStage.defaultRouteSettings = { throttlingBurstLimit: 5, throttlingRateLimit: 2 };

    const forward = fn("forward", { QUEUE: queue.queueUrl }, 1);
    queue.grantSendMessages(forward);
    forward.addEventSource(
      new sources.DynamoEventSource(table, {
        startingPosition: lambda.StartingPosition.TRIM_HORIZON,
        batchSize: 1,
        retryAttempts: 8,
        onFailure: new sources.SqsDlq(failures),
        filters: [
          lambda.FilterCriteria.filter({
            eventName: ["INSERT"],
            dynamodb: { NewImage: { state: { S: ["pending"] } } },
          }),
        ],
      }),
    );
    const common = { TABLE: table.tableName, CLUSTER: cluster.clusterArn, BUCKET: bucket.bucketName };
    const publisher = fn("jiraFeedback", {
      TABLE: table.tableName, BUCKET: bucket.bucketName, ISSUE: issue, BOT_IDS: bots,
      REFINEMENT_BY_LABEL: refinementByLabel, QA_BY_LABEL: qaByLabel,
      JIRA_FEEDBACK: jiraFeedback, REVISION: revision, SNAPSHOT_HASH: snapshotHash,
      REFINEMENT_SECRET: refinementBot.secretArn, QA_SECRET: qaBot.secretArn,
    }, 1, "jira-publisher.publish", 120);
    refinementBot.grantRead(publisher);
    qaBot.grantRead(publisher);
    table.grant(publisher, "dynamodb:GetItem");
    bucket.grantRead(publisher, "reports/product/*");
    bucket.grantRead(publisher, "reports/qa/*");
    publisher.addEventSource(new sources.DynamoEventSource(table, {
      startingPosition: lambda.StartingPosition.LATEST,
      batchSize: 1,
      retryAttempts: 5,
      onFailure: new sources.SqsDlq(failures),
      filters: [
        lambda.FilterCriteria.filter({
          eventName: ["MODIFY"],
          dynamodb: { NewImage: { role: { S: ["product", "qa"] }, state: { S: ["completed"] } } },
        }),
        lambda.FilterCriteria.filter({
          eventName: ["MODIFY"],
          dynamodb: { NewImage: { role: { S: ["qa"] }, state: { S: ["running", "blocked", "failed"] } } },
        }),
        lambda.FilterCriteria.filter({
          eventName: ["INSERT"],
          dynamodb: { NewImage: { role: { S: ["qa"] }, state: { S: ["pending"] } } },
        }),
      ],
    }));
    const reviewParameterArn = (path: string) => this.formatArn({
      service: "ssm", resource: "parameter", resourceName: path.slice(1), arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    });
    const githubAppArn = reviewParameterArn(reviewParameters.githubApp);
    const testAuthorArn = reviewParameterArn(reviewParameters.jiraTestAuthor);
    const automationPublisher = fn("automationReview", {
      TABLE: table.tableName, BUCKET: bucket.bucketName, ISSUE: issue, REVISION: revision, SNAPSHOT_HASH: snapshotHash,
      QA_BY_LABEL: qaByLabel, BOT_IDS: bots, JIRA_FEEDBACK: jiraFeedback, AUTO_PUBLISH: autoPublish,
    }, 1, "automation-publisher.publish", 120);
    table.grant(automationPublisher, "dynamodb:GetItem");
    bucket.grantRead(automationPublisher, "reports/automation/*");
    automationPublisher.addToRolePolicy(new iam.PolicyStatement({
      actions: ["ssm:GetParameter"], resources: [githubAppArn, testAuthorArn],
    }));
    automationPublisher.addEventSource(new sources.DynamoEventSource(table, {
      startingPosition: lambda.StartingPosition.LATEST,
      batchSize: 1,
      retryAttempts: 5,
      onFailure: new sources.SqsDlq(failures),
      filters: [lambda.FilterCriteria.filter({
        eventName: ["MODIFY"],
        dynamodb: { NewImage: { role: { S: ["automation"] }, state: { S: ["completed", "blocked"] } } },
      })],
    }));

    const runner = new iam.Role(this, "AutomationReviewRunner", {
      assumedBy: new iam.WebIdentityPrincipal(githubProvider, {
        StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub":
            "repo:matiasbinagora@20525266/qa-dashboard-project@1499645261:environment:daymark-publish",
        },
      }),
      maxSessionDuration: Duration.hours(1),
      inlinePolicies: {
        ReviewInputs: new iam.PolicyDocument({ statements: [
          new iam.PolicyStatement({ actions: ["cloudformation:DescribeStacks"], resources: [this.stackId] }),
          new iam.PolicyStatement({ actions: ["dynamodb:GetItem"], resources: [table.tableArn] }),
          new iam.PolicyStatement({ actions: ["s3:GetObject"], resources: [
            bucket.arnForObjects("reports/qa/*"), bucket.arnForObjects("reports/automation/*"),
          ] }),
          new iam.PolicyStatement({
            actions: ["ssm:GetParameter"], resources: [githubAppArn, testAuthorArn],
          }),
          new iam.PolicyStatement({
            actions: ["secretsmanager:GetSecretValue"],
            resources: [openai.secretArn + "-??????"],
          }),
        ] }),
      },
    });
    (runner.node.defaultChild as iam.CfnRole).cfnOptions.condition = hasProvider;
    new CfnOutput(this, "AutomationReviewRoleArn", { value: runner.roleArn, condition: hasProvider });

    const dispatcher = fn(
      "dispatch",
      {
        ...common,
        ACCOUNT_TAG: requiredTags.Account,
        STAGE_TAG: requiredTags.STAGE,
        SG: sg.securityGroupId,
        SUBNETS: subnets,
        MAX_LAUNCHES: max.valueAsString,
        ...Object.fromEntries(tasks.map((t, i) => ["TASK_" + roles[i], t.taskDefinitionArn])),
      },
      1,
    );
    dispatcher.addEventSource(new sources.SqsEventSource(queue, { batchSize: 1 }));
    table.grant(
      dispatcher,
      "dynamodb:GetItem",
      "dynamodb:UpdateItem",
      "dynamodb:PutItem",
      "dynamodb:DeleteItem",
    );
    bucket.grantPut(dispatcher, "inputs/*");
    dispatcher.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["ecs:RunTask"],
        resources: tasks.map((t) => t.taskDefinitionArn),
        conditions: {
          ArnEquals: { "ecs:cluster": cluster.clusterArn },
          StringEquals: requestTags,
        },
      }),
    );
    dispatcher.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["ecs:TagResource"],
        resources: [
          this.formatArn({ service: "ecs", resource: "task", resourceName: cluster.clusterName + "/*" }),
        ],
        conditions: {
          StringEquals: { "ecs:CreateAction": "RunTask", ...requestTags },
          "ForAllValues:StringEquals": { "aws:TagKeys": Object.keys(requiredTags) },
        },
      }),
    );
    dispatcher.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["iam:PassRole"],
        resources: tasks.flatMap((t) => [t.taskRole.roleArn, t.obtainExecutionRole().roleArn]),
        conditions: { StringEquals: { "iam:PassedToService": "ecs-tasks.amazonaws.com" } },
      }),
    );
    const results = fn("results", { ...common, MAX_LAUNCHES: max.valueAsString }, 2);
    table.grant(
      results,
      "dynamodb:GetItem",
      "dynamodb:Scan",
      "dynamodb:UpdateItem",
      "dynamodb:PutItem",
      "dynamodb:DeleteItem",
    );
    bucket.grantRead(results, "reports/*");
    results.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["ecs:DescribeTasks", "ecs:StopTask"],
        resources: [
          this.formatArn({ service: "ecs", resource: "task", resourceName: cluster.clusterName + "/*" }),
        ],
      }),
    );
    const target = new targets.LambdaFunction(results, { retryAttempts: 3 });
    new events.Rule(this, "Stopped", {
      eventPattern: {
        source: ["aws.ecs"],
        detailType: ["ECS Task State Change"],
        detail: { clusterArn: [cluster.clusterArn], lastStatus: ["STOPPED"] },
      },
      targets: [target],
    });
    new events.Rule(this, "Reconcile", {
      schedule: events.Schedule.rate(Duration.minutes(5)),
      targets: [target],
    });
    const dashboardName = `${this.stackName}-${this.region}-Operations`;
    const dashboard = new cw.Dashboard(this, "Operations", { dashboardName, start: "-PT3H" });
    const resultsLog = results.logGroup.logGroupName;
    const jobLogs = [dispatcher.logGroup.logGroupName, resultsLog];
    const logTable = (title: string, logGroupNames: string[], queryLines: string[], width = 12) =>
      new cw.LogQueryWidget({
        title, logGroupNames, queryLines, width, height: 6,
        view: cw.LogQueryVisualizationType.TABLE,
      });
    const jobEvents = 'filter event = "daymark.job.state"';
    const depth = { statistic: "Maximum", period: Duration.minutes(1) };
    dashboard.addWidgets(
      logTable("Launch capacity (updated every 5 minutes)", [resultsLog], [
        'filter event = "daymark.pilot.capacity"',
        "fields @timestamp, launchesUsed, launchLimit, launchesAvailable, meterStatus",
        "sort @timestamp desc",
        "limit 1",
      ]),
      logTable("Jobs by role and state", jobLogs, [
        jobEvents,
        "stats count(*) as jobs, avg(durationSeconds) as avgSeconds by role, state",
        "sort role asc",
      ]),
    );
    dashboard.addWidgets(logTable("Recent job events", jobLogs, [
      jobEvents,
      "fields @timestamp, issue, role, state, durationSeconds, jobId",
      "sort @timestamp desc",
      "limit 25",
    ], 24));
    dashboard.addWidgets(
      new cw.GraphWidget({ title: "Work queue depth", width: 8, left: [
        queue.metricApproximateNumberOfMessagesVisible({ ...depth, label: "Waiting" }),
        queue.metricApproximateNumberOfMessagesNotVisible({ ...depth, label: "In flight" }),
      ] }),
      new cw.GraphWidget({ title: "Oldest waiting job (seconds)", width: 8, left: [
        queue.metricApproximateAgeOfOldestMessage(depth),
      ] }),
      new cw.GraphWidget({ title: "Dead-letter queue depth", width: 8, left: [
        failures.metricApproximateNumberOfMessagesVisible({ ...depth, label: "Stream failures" }),
        dispatchFailures.metricApproximateNumberOfMessagesVisible({ ...depth, label: "Dispatch failures" }),
      ] }),
    );
    dashboard.addWidgets(new cw.GraphWidget({
      title: "Lambda errors", width: 24,
      left: [ingress, forward, dispatcher, results, publisher, automationPublisher].map(
        fn => fn.metricErrors({ statistic: "Sum", period: Duration.minutes(1) }),
      ),
    }));

    for (const [name, value] of Object.entries({
      OperationsDashboard: dashboardName,
      Webhook: http.apiEndpoint + path,
      EvidenceBucket: bucket.bucketName,
      JournalTable: table.tableName,
      DemoTask: demo.taskDefinitionArn,
      ClusterName: cluster.clusterName,
      Subnets: subnets,
      SecurityGroup: sg.securityGroupId,
    }))
      new CfnOutput(this, name, { value });
  }
}
