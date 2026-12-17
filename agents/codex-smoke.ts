// Run only in the network-disabled worker container. The Responses endpoint is a local fixture.
import { createServer } from "node:http";
import { RunContext } from "@openai/agents";
import { codexReview } from "./roles";

const server = createServer((req, res) => {
  if (!req.url?.endsWith("/responses")) {
    res.writeHead(404).end();
    return;
  }
  req.resume();
  const message = {
    type: "message",
    id: "msg_test",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text: "review-ok", annotations: [] }],
  };
  const response = {
    id: "resp_test",
    object: "response",
    created_at: 1,
    model: "fixture",
    status: "completed",
    output: [message],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
  };
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const events = [
    { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
    { type: "response.output_item.added", output_index: 0, item: { ...message, content: [] } },
    {
      type: "response.output_text.delta",
      output_index: 0,
      content_index: 0,
      delta: "review-ok",
      item_id: message.id,
    },
    { type: "response.output_item.done", output_index: 0, item: message },
    { type: "response.completed", response },
  ];
  for (const event of events)
    res.write("event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n");
  res.end();
});

server.on("upgrade", (_req, socket) =>
  socket.end("HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\n\r\n"),
);
server.listen(9781, "127.0.0.1", async () => {
  try {
    const review = codexReview("fixture-only", "http://127.0.0.1:9781/v1");
    const result = await review.invoke(
      new RunContext({}),
      JSON.stringify({
        inputs: [{ type: "text", text: "Review this test scenario." }],
      }),
    );
    if (typeof result !== "object" || result.response !== "review-ok")
      throw Error("Unexpected response: " + String(result).slice(0, 350));
    console.log("codexTool → Codex CLI → local Responses fixture passed (no live inference)");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
