# Daymark demo dashboard

The dashboard is a local presenter view for the DaymarkPilot stack. It reads the deployed pilot issue, analyzed revision, journal launch meter, SQS queue counts, and the same agent events and Lambda metrics used by the CloudWatch operations dashboard. The recent table lists up to 25 events in the selected period. Individual agent details link to Jira. GitHub Actions, pull requests, and CloudWatch each open in a separate tab.

## Start the dashboard

Use Node 22 and, for live readings, AWS CLI v2 configured with a signed-in profile that can read DaymarkPilot in `us-east-1`.

```bash
nvm use
npm ci
npm run ops:dashboard
```

Open [the local dashboard](http://127.0.0.1:4174). Assign `DAYMARK_DASHBOARD_PORT` if the default port is occupied. Start the dashboard from the same shell as the signed-in AWS profile. The server listens on loopback and uses the CLI's existing credential chain. The browser receives presentation data only. Grant the presenter read access to the designated stack, its job log groups, CloudWatch metrics, the journal meter and queue attributes. Jira and GitHub shortcuts use the presenter's browser session.

For a rehearsal without AWS, run `npm run ops:dashboard -- --sample`. The dashboard marks those numbers as sample data. A live connection failure stays visible and keeps the last successful result for the selected window, when available.

## Start with an empty activity view

Click **Start demo session** before creating the demo Story in Jira. The activity counts, chart, and recent job events show events from that moment within the selected time range. The session survives a reload in the same tab. **Show history** restores the normal time range view. This filter leaves AWS logs, queue counts, and launch capacity intact.

## Open Daymark during the demo

Start Docker, then click **Start Daymark**. The dashboard starts an isolated PostgreSQL container on loopback port 55434, seeds it on first use, builds and starts the Next.js app on [port 3100](http://127.0.0.1:3100). When the app responds, it opens in a new tab. If the browser blocks this tab, click **Open Daymark** once the app is ready.

The temporary database keeps its rehearsal state while the container runs and loses it when the container stops. The dashboard stops its own Next.js process when it shuts down. To stop the rehearsal database from the repository root, use `docker compose --project-name daymark-presenter --file ops/dashboard/compose.yaml stop db`. The default Daymark and test databases use separate ports and volumes.

## Increase launch capacity as an operator

The overview shows the remaining launches in green above five, yellow at five, and red below five. An authorized operator can start `npm run ops:dashboard -- --operator`, click **Add 5** on the launch counter, and confirm the increase. **Operator details** also accepts a custom cumulative limit.

The dashboard checks the deployed template ceiling, idle journal and work queue, and dead-letter replay status. It prepares a change set using the existing stack template, verifies that only the expected Lambda environment settings and dynamic EventBridge references are affected, and then applies it. The counter refreshes after CloudFormation confirms the update.

Use operator mode with a dedicated AWS profile that can review and execute this update on DaymarkPilot. This path additionally needs to read the deployed template, check the journal for pending jobs, and inspect message move tasks. The presenter can use the default read-only mode during screen sharing. The Story and snapshot can be prepared separately with the existing [AWS operator guide](../../infra/README.md).

## Design sources

The UI follows the Binagora design brief for dashboard layouts. It uses the original Binagora symbol with its transparent padding, the verified Signika Negative and Source Sans Pro fonts, and amber `#F59E2B` for emphasis. The unmodified font license notices are in [LICENSES.txt](public/assets/LICENSES.txt).
