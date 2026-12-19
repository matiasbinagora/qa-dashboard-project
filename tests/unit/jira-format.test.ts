import { expect, test } from "vitest";
import { commentDocument } from "../../agents/jira-format";

test("Jira comments render native lists and named artifact links with a stable marker", () => {
  const href = "https://github.com/matiasbinagora/qa-dashboard-project/pull/123";
  const body = commentDocument({
    title: "QA review", sections: [{heading:"Open questions",items:["Question?"],ordered:true}],
    links: [{label:"Draft pull request",href}],
  }, "Daymark report fixture");
  expect(body.content).toEqual(expect.arrayContaining([
    expect.objectContaining({type:"orderedList"}),
    expect.objectContaining({type:"paragraph",content:[{type:"text",text:"Daymark report fixture"}]}),
  ]));
  expect(JSON.stringify(body)).toContain(JSON.stringify({type:"link",attrs:{href}}));
  expect(() => commentDocument({title:"QA",links:[{label:"Bad",href:"https://github.com.evil.invalid/"}]}, "marker"))
    .toThrow("Untrusted artifact link");
});
