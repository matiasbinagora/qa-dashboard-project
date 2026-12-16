# Jira MCP with Docker Desktop

In **MCP Toolkit → Profiles → Default Profile**, the Atlassian server should show **Authenticated**. The profile reference is `default`.

## Check the profile

```bash
docker mcp profile list
docker mcp profile show default
```

If the server is missing, open **MCP Toolkit → Catalog**, search for Jira or Atlassian, and add the Docker-published Atlassian server to `default`. Return to the profile settings and configure `atlassian.jira.url`, `atlassian.jira.username`, and the `atlassian.jira.api_token` secret.

## OpenCode

The archived `opencode.json` starts `docker mcp gateway run --profile default` using standard input and output. The gateway requires no port, ngrok tunnel, or separate HTTP server. Restart OpenCode after changes.

## Verification

Run `opencode mcp list` and try a read-only query for `SCRUM-1`. If the server is missing, check Docker Desktop 4.62+ and the lowercase profile name `default`, then restart OpenCode.

## Security

- Store the main token in Docker Desktop. Keep it out of the repository.
- Store bot tokens in the local `.env` file.
- Use dedicated bot identities for automated writes.
- Revoke any accidentally shared token through Atlassian.
