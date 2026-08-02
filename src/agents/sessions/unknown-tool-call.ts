import type { Skill } from "../../skills/loading/session.js";

/**
 * Builds a corrective message for a tool call naming a tool that doesn't exist.
 *
 * The most common real cause is the model treating a skill name (from the
 * `<available_skills>` system-prompt listing) or a bare executable/script name as if it
 * were a callable tool, when it should call the `exec` tool to run it. Returns `undefined`
 * when neither applies, leaving the agent loop's plain default message in place.
 */
export function buildUnknownToolCallMessage(
  toolName: string,
  skills: Skill[],
  execAvailable: boolean,
): string | undefined {
  const normalized = toolName.trim().toLowerCase();
  const matchedSkill = skills.find(
    (skill) => !skill.disableModelInvocation && skill.name.toLowerCase() === normalized,
  );

  if (matchedSkill) {
    return execAvailable
      ? `"${toolName}" is a skill, not a callable tool. Use the read tool to load its instructions from ${matchedSkill.filePath}, then use the exec tool to run any commands it specifies.`
      : `"${toolName}" is a skill, not a callable tool. Use the read tool to load its instructions from ${matchedSkill.filePath} and follow them directly.`;
  }

  if (execAvailable) {
    return `Tool ${toolName} not found. If "${toolName}" is meant to be an executable, script, or shell command, use the exec tool to run it instead of calling it directly as a tool.`;
  }

  return undefined;
}
