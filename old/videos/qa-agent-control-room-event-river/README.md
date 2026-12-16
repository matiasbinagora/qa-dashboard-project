# QA Control Room / Event River

Final selection from the three-alternative dashboard concept. This composition follows one Jira Story through trusted checkpoints: creation, discovery, authoring, evidence, and closure.

## Validate and render

```bash
nvm use
npm run check
npx hyperframes snapshot --frames 3
npx hyperframes render --quality high --output renders/event-river.mp4
test -s renders/event-river.mp4
ffprobe -v error -show_format renders/event-river.mp4
```
