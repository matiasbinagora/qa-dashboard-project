export type ArtifactLink = { label: string; href: string };
type Section = { heading?: string; items: string[]; ordered?: boolean };
export type BotComment = { title: string; sections?: Section[]; links?: ArtifactLink[] };

const trustedOrigins = new Set([
  "https://github.com",
  "https://s3.console.aws.amazon.com",
  "https://binagora-matias.atlassian.net",
]);

const paragraph = (text: string, strong = false) => ({
  type: "paragraph",
  content: [{ type: "text", text, ...(strong ? { marks: [{ type: "strong" }] } : {}) }],
});

export function commentDocument(message: string | BotComment, marker: string, progress?: string) {
  const content: object[] = [];
  if (typeof message === "string") {
    content.push(...message.split("\n").filter(Boolean).map(text => paragraph(text)));
  } else {
    content.push(paragraph(message.title, true));
    for (const section of message.sections ?? []) {
      if (!section.items.length) continue;
      if (section.heading) content.push(paragraph(section.heading, true));
      content.push({
        type: section.ordered ? "orderedList" : "bulletList",
        content: section.items.map(text => ({ type: "listItem", content: [paragraph(text)] })),
      });
    }
    if (message.links?.length) {
      content.push(paragraph("Evidence and artifacts", true));
      content.push({
        type: "bulletList",
        content: message.links.map(({label, href}) => {
          const url = new URL(href);
          if (!trustedOrigins.has(url.origin) || url.username || url.password)
            throw Error("Untrusted artifact link");
          return {
            type: "listItem",
            content: [{ type: "paragraph", content: [{
              type: "text", text: label, marks: [{ type: "link", attrs: { href: url.href } }],
            }] }],
          };
        }),
      });
    }
  }
  // A dedicated final paragraph preserves Jira retries and historical comment markers.
  if (progress) content.push(paragraph(progress));
  content.push(paragraph(marker));
  return { type: "doc", version: 1, content };
}
