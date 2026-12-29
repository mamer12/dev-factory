/** The AI tools whose agents can be shown. */
export const TOOL_IDS = ['claude-code', 'codex', 'opencode'] as const;
export type ToolId = (typeof TOOL_IDS)[number];
const NAMES: Readonly<Record<ToolId, string>> = { 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
export const toolName = (id: ToolId): string => NAMES[id];
/** The ones you can talk to from here. */
export const CHAT_TOOLS = ['claude-code', 'opencode'] as const;
export type ChatTool = (typeof CHAT_TOOLS)[number];
