import { describe, expect, it } from "vitest";
import type { RbacBindingRules, RbacPolicyRule, RbacSubjectResponse } from "@shared/types";
import {
  detectBlastRadius,
  distinctRuleCount,
  inheritedBindingCount,
  rbacVerbClass,
  rulePermissivenessScore,
} from "../../src/renderer/lib/rbac";
import { toneClass } from "../../src/renderer/lib/status";

const binding = ({
  name = "binding",
  bindingKind = "ClusterRoleBinding",
  roleName = "edit",
  roleKind = "ClusterRole",
  rules = [],
  scopeNamespace,
}: {
  name?: string;
  bindingKind?: string;
  roleName?: string;
  roleKind?: string;
  rules?: RbacPolicyRule[];
  scopeNamespace?: string;
} = {}): RbacBindingRules => ({
  binding: {
    kind: bindingKind,
    name,
    roleRef: { kind: roleKind, name: roleName },
  },
  role: { kind: roleKind, name: roleName },
  rules,
  scopeNamespace,
});

const subject = (overrides: Partial<RbacSubjectResponse> = {}): RbacSubjectResponse => ({
  subject: { kind: "ServiceAccount", namespace: "default", name: "app" },
  direct: [],
  inheritedFromGroups: [],
  flat: [],
  truncated: false,
  ...overrides,
});

describe("rulePermissivenessScore", () => {
  it("orders read, write, delete and escalation verbs", () => {
    const read = rulePermissivenessScore({ verbs: ["get"] });
    const write = rulePermissivenessScore({ verbs: ["create"] });
    const remove = rulePermissivenessScore({ verbs: ["delete"] });
    const escalate = rulePermissivenessScore({ verbs: ["escalate"] });
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThan(write);
    expect(write).toBeLessThan(remove);
    expect(remove).toBeLessThan(escalate);
    expect(rulePermissivenessScore({})).toBe(0);
  });

  it("scores wildcards above concrete verbs", () => {
    const concrete = rulePermissivenessScore({ verbs: ["get", "list", "watch"] });
    expect(rulePermissivenessScore({ verbs: ["*"] })).toBeGreaterThan(concrete);
    expect(rulePermissivenessScore({ verbs: ["get"], resources: ["*"] })).toBeGreaterThan(concrete);
    expect(rulePermissivenessScore({ verbs: ["get"], apiGroups: ["*"] })).toBeGreaterThan(concrete);
  });

  it("treats 'create pods' as a lateral-movement signal", () => {
    expect(
      rulePermissivenessScore({ verbs: ["create"], resources: ["pods"] }),
    ).toBeGreaterThan(rulePermissivenessScore({ verbs: ["create"], resources: ["configmaps"] }));
  });

  it("counts only deletecollection as a delete verb", () => {
    expect(rulePermissivenessScore({ verbs: ["deletecollection"] })).toBe(
      rulePermissivenessScore({ verbs: ["delete"] }),
    );
  });
});

describe("detectBlastRadius", () => {
  it("flags a cluster-admin ClusterRole binding", () => {
    const reasons = detectBlastRadius(
      subject({ direct: [binding({ roleName: "cluster-admin", roleKind: "ClusterRole" })] }),
    );
    expect(reasons).toHaveLength(1);
    expect(reasons[0].reason).toContain("cluster-admin");
  });

  it("flags a cluster-wide verb wildcard, including inherited bindings", () => {
    const direct = binding({ name: "direct", rules: [{ verbs: ["*"], resources: ["pods"] }] });
    const inherited = binding({ name: "group", rules: [{ verbs: ["*"], resources: ["secrets"] }] });
    const reasons = detectBlastRadius(
      subject({
        direct: [direct],
        inheritedFromGroups: [{ groupName: "system:masters", bindings: [inherited] }],
      }),
    );
    expect(reasons.map((reason) => reason.binding.binding.name)).toEqual(["direct", "group"]);
  });

  it("does not flag a verb wildcard in a namespace-scoped RoleBinding", () => {
    const reasons = detectBlastRadius(
      subject({
        direct: [
          binding({
            bindingKind: "RoleBinding",
            roleKind: "Role",
            roleName: "admin",
            scopeNamespace: "default",
            rules: [{ verbs: ["*"], resources: ["*"] }],
          }),
        ],
      }),
    );
    expect(reasons).toEqual([]);
  });

  it("does not flag a resource-only wildcard: view/read roles carry them", () => {
    const reasons = detectBlastRadius(
      subject({ direct: [binding({ rules: [{ verbs: ["get", "list"], resources: ["*"] }] })] }),
    );
    expect(reasons).toEqual([]);
  });

  it("flags escalation verbs on any binding", () => {
    const reasons = detectBlastRadius(
      subject({
        direct: [
          binding({
            name: "escalate",
            bindingKind: "RoleBinding",
            roleKind: "Role",
            rules: [{ verbs: ["impersonate"], resources: ["users"] }],
          }),
        ],
      }),
    );
    expect(reasons).toHaveLength(1);
    expect(reasons[0].reason).toContain("impersonate");
  });

  it("flags cluster-wide create pods but not a namespaced RoleBinding", () => {
    const rule: RbacPolicyRule = { verbs: ["create"], resources: ["pods"] };
    expect(detectBlastRadius(subject({ direct: [binding({ rules: [rule] })] }))).toHaveLength(1);
    expect(
      detectBlastRadius(
        subject({
          direct: [binding({ bindingKind: "RoleBinding", roleKind: "Role", rules: [rule] })],
        }),
      ),
    ).toEqual([]);
  });

  it("reports each binding once even when several rules are dangerous", () => {
    const reasons = detectBlastRadius(
      subject({
        direct: [
          binding({
            name: "multi",
            rules: [
              { verbs: ["*"], resources: ["pods"] },
              { verbs: ["escalate"] },
            ],
          }),
        ],
      }),
    );
    expect(reasons).toHaveLength(1);
  });

  it("deduplicates the same binding reached through different paths", () => {
    const shared = binding({ name: "shared", rules: [{ verbs: ["escalate"] }] });
    const reasons = detectBlastRadius(
      subject({
        direct: [shared],
        inheritedFromGroups: [
          { groupName: "g1", bindings: [shared] },
          { groupName: "g2", bindings: [shared] },
        ],
      }),
    );
    expect(reasons).toHaveLength(1);
  });
});

describe("RBAC presentation helpers", () => {
  it("colours read, write and dangerous verbs differently", () => {
    expect(rbacVerbClass("get")).toBe(toneClass("success"));
    expect(rbacVerbClass("create")).toBe(toneClass("warning"));
    expect(rbacVerbClass("delete")).toBe(toneClass("error"));
    expect(rbacVerbClass("*")).toBe(toneClass("error"));
    expect(rbacVerbClass("escalate")).toBe(toneClass("error"));
    expect(rbacVerbClass("use")).toBe(toneClass("info"));
  });

  it("counts distinct questions rules and inherited bindings", () => {
    const data = subject({
      flat: [{ verbs: ["get"] }, { verbs: ["list"] }],
      inheritedFromGroups: [
        { groupName: "g1", bindings: [binding(), binding({ name: "b2" })] },
        { groupName: "g2", bindings: [binding({ name: "b3" })] },
      ],
    });
    expect(distinctRuleCount(data)).toBe(2);
    expect(inheritedBindingCount(data)).toBe(3);
    expect(inheritedBindingCount(subject())).toBe(0);
  });
});
