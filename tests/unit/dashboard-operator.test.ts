import { describe, expect, it } from "vitest";
import { verifyLimitPreview } from "../../ops/dashboard/aws.mjs";

const ids = ["dispatch123", "results123"];
const parameterTarget = { Target: { Name: "Environment" }, ChangeSource: "ParameterReference" };
function functionChange(id: string, details = [parameterTarget]) {
  return { ResourceChange: { LogicalResourceId: id, ResourceType: "AWS::Lambda::Function", Action: "Modify",
    Replacement: "False", Details: details } };
}
const direct = ids.map(id => functionChange(id));

describe("dashboard launch limit preview", () => {
  it("accepts the expected Lambda updates and their EventBridge references", () => {
    expect(verifyLimitPreview([...direct, { ResourceChange: {
      LogicalResourceId: "Reconcile123", ResourceType: "AWS::Events::Rule", Action: "Modify", Replacement: "False",
      Details: [{ Target: { Name: "Targets" }, ChangeSource: "ResourceAttribute", Evaluation: "Dynamic", CausingEntity: "results123.Arn" }],
    } }], ids)).toBe(true);
  });

  it("rejects code changes, replacements, unexpected resources and incomplete previews", () => {
    const code = { Target: { Name: "Code" }, ChangeSource: "DirectModification" };
    expect(verifyLimitPreview([functionChange(ids[0], [code]), direct[1]], ids)).toBe(false);
    expect(verifyLimitPreview([direct[0]], ids)).toBe(false);
    expect(verifyLimitPreview([...direct, functionChange("ingress123")], ids)).toBe(false);
    const replacement = { ResourceChange: { ...direct[1].ResourceChange, Replacement: "True" } };
    expect(verifyLimitPreview([direct[0], replacement], ids)).toBe(false);
  });
});
