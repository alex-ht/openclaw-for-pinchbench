import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createAgentSessionServices } from "./agent-session-services.js";

describe("createAgentSessionServices", () => {
  const cleanupDirs: string[] = [];

  afterEach(() => {
    for (const dir of cleanupDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves a relative cwd to an absolute path", async () => {
    const services = await createAgentSessionServices({ cwd: "." });
    expect(isAbsolute(services.cwd)).toBe(true);
    expect(services.cwd).toBe(process.cwd());
  });

  it("finds AGENTS.md from a relative cwd, resolved against the caller's cwd rather than a workspace-relative guess", async () => {
    const workspaceDir = mkdtempSync(join(tmpdir(), "openclaw-agents-md-"));
    cleanupDirs.push(workspaceDir);
    writeFileSync(join(workspaceDir, "AGENTS.md"), "test workspace instructions");

    const relativeCwd = relative(process.cwd(), workspaceDir);

    const services = await createAgentSessionServices({ cwd: relativeCwd });
    expect(services.cwd).toBe(workspaceDir);

    const { agentsFiles } = services.resourceLoader.getAgentsFiles();
    expect(agentsFiles.some((file) => file.content.includes("test workspace instructions"))).toBe(
      true,
    );
  });
});
