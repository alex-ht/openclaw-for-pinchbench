import { describe, expect, it } from "vitest";
import { createSyntheticSourceInfo } from "./source-info.js";
import type { Skill } from "../../skills/loading/session.js";
import { buildUnknownToolCallMessage } from "./unknown-tool-call.js";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  const name = overrides.name ?? "deploy";
  return {
    name,
    description: "Deploys the app",
    filePath: `/skills/${name}/SKILL.md`,
    baseDir: `/skills/${name}`,
    source: "project",
    sourceInfo: createSyntheticSourceInfo(`/skills/${name}/SKILL.md`, { source: "project" }),
    disableModelInvocation: false,
    ...overrides,
  };
}

describe("buildUnknownToolCallMessage", () => {
  it("mentions read and exec for a matched skill when exec is available", () => {
    const skill = makeSkill({ name: "deploy" });
    const message = buildUnknownToolCallMessage("deploy", [skill], true);
    expect(message).toContain("read tool");
    expect(message).toContain("exec tool");
    expect(message).toContain(skill.filePath);
  });

  it("matches skill names case-insensitively", () => {
    const skill = makeSkill({ name: "Deploy" });
    const message = buildUnknownToolCallMessage("deploy", [skill], true);
    expect(message).toContain(skill.filePath);
  });

  it("omits the exec suggestion for a matched skill when exec is unavailable", () => {
    const skill = makeSkill({ name: "deploy" });
    const message = buildUnknownToolCallMessage("deploy", [skill], false);
    expect(message).toContain("read tool");
    expect(message).not.toContain("exec tool");
  });

  it("treats a skill with disableModelInvocation as no match", () => {
    const skill = makeSkill({ name: "deploy", disableModelInvocation: true });
    const message = buildUnknownToolCallMessage("deploy", [skill], true);
    expect(message).toBe(
      `Tool deploy not found. If "deploy" is meant to be an executable, script, or shell command, use the exec tool to run it instead of calling it directly as a tool.`,
    );
  });

  it("suggests exec generically when no skill matches and exec is available", () => {
    const message = buildUnknownToolCallMessage("gemini", [], true);
    expect(message).toContain("exec tool");
    expect(message).toContain("gemini");
  });

  it("returns undefined when no skill matches and exec is unavailable", () => {
    const message = buildUnknownToolCallMessage("gemini", [], false);
    expect(message).toBeUndefined();
  });
});
