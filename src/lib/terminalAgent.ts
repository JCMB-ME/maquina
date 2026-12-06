export interface TerminalAgentProgram { id: string; name: string; icon: string }

const programs: TerminalAgentProgram[] = [
  { id: "claude", name: "Claude Code", icon: "anthropic" },
  { id: "codex", name: "Codex", icon: "openai" },
  { id: "gemini", name: "Gemini CLI", icon: "gemini" },
  { id: "opencode", name: "OpenCode", icon: "opencode" },
  { id: "aider", name: "Aider", icon: "aider" },
  { id: "agy", name: "Antigravity", icon: "google-antigravity" },
  { id: "pi", name: "Pi", icon: "pi" },
  { id: "vibe", name: "Mistral Vibe", icon: "mistral" },
  { id: "qwen", name: "Qwen Code", icon: "qwen" },
  { id: "copilot", name: "GitHub Copilot CLI", icon: "copilot" },
  { id: "cn", name: "Continue CLI", icon: "continue" },
  { id: "cline", name: "Cline CLI", icon: "cline" },
  { id: "kilo", name: "Kilo CLI", icon: "kilo" },
  { id: "amp", name: "Amp", icon: "amp" },
  { id: "crush", name: "Crush", icon: "crush" },
  { id: "openclaw", name: "OpenClaw", icon: "openclaw" },
  { id: "openhands", name: "OpenHands CLI", icon: "openhands" },
  { id: "kimi", name: "Kimi CLI", icon: "kimi" },
  { id: "hermes", name: "Hermes Agent", icon: "hermes" },
  { id: "nanobot", name: "Nanobot", icon: "nanobot" },
  { id: "interpreter", name: "Open Interpreter", icon: "interpreter" },
  { id: "goose", name: "Goose", icon: "goose" },
  { id: "cursor-agent", name: "Cursor Agent", icon: "cursor" },
  { id: "kiro-cli", name: "Kiro CLI", icon: "kiro" },
  { id: "dsh", name: "DeepSeek Harness", icon: "deepseek-harness" },
];

/** Identify the launched executable, never a mention in its arguments or cwd. */
export function identifyTerminalAgent(value: string, title = false): TerminalAgentProgram | undefined {
  const clean = value.trim().replace(/^[✳✻✽✶✢⠂⠐\u2800-\u28ff\s]+/u, "");
  if (!clean) return undefined;
  if (title) {
    if (/^(?:OpenAI\s+Codex|Codex(?:\s+CLI)?)(?:$|\s*[:|·—]|\s+-)/i.test(clean)) return programs[1];
    if (/^OC\s*[|·—:-]/.test(clean)) return programs.find(program => program.id === "opencode");
    if (/^(?:Mistral\s+)?Vibe(?:$|\s*[:|·—]|\s+-)/i.test(clean)) return programs.find(program => program.id === "vibe");
    if (/^Antigravity(?:\s+CLI)?(?:$|\s*[:|·—]|\s+-)/i.test(clean)) return programs.find(program => program.id === "agy");
    if (/^π(?:$|\s*[:|·—]|\s+-)/u.test(clean)) return programs.find(program => program.id === "pi");
    return programs.find(program => new RegExp(`^${program.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|\\s*[:|·—]|\\s+-)`, "i").test(clean));
  }
  const match = /^(?:&\s*)?(?:"([^"]+)"|'([^']+)'|([^\s]+))/.exec(clean);
  const executable = (match?.[1] || match?.[2] || match?.[3] || "").split(/[\\/]/).pop()?.replace(/\.(?:exe|cmd|bat|ps1)$/i, "").toLowerCase();
  return programs.find(program => program.id === executable);
}

export interface TerminalBufferView {
  active: {
    type: string;
    baseY: number;
    cursorY: number;
    length: number;
    getLine(y: number): { translateToString(trimRight?: boolean): string } | undefined;
  };
  normal: {
    baseY: number;
    cursorY: number;
    length: number;
    getLine(y: number): { translateToString(trimRight?: boolean): string } | undefined;
  };
}

const SHELL_PROMPT_PATTERNS: RegExp[] = [
  /^(?:PS [A-Za-z]:[^>\r\n]*|[A-Za-z]:\\[^>\r\n]*)>\s*(.*)$/,
  /^[^\s@]+@[^\s:]+:[^$#%\r\n]*[$#%]\s*(.*)$/,
  /^(?:~|\/[\w./-]*)\s+[$#%]\s*(.*)$/,
];

/** Extracts the command after a recognizable shell prompt (PowerShell, CMD, Bash/Zsh/WSL), or null if the line is not a shell prompt. */
export function extractShellPromptCommand(line: string): string | null {
  for (const pattern of SHELL_PROMPT_PATTERNS) {
    const match = pattern.exec(line);
    if (match) return match[1].trim();
  }
  return null;
}

const BANNERS: Array<[RegExp, string]> = [
  [/\bOpenAI Codex\b/i, "codex"],
  [/\bMistral Vibe\b/i, "vibe"],
  [/\bAntigravity CLI\b/i, "agy"],
  [/\bClaude Code\b/i, "claude"],
  [/\bOpenCode\b/i, "opencode"],
  [/\bGemini CLI\b/i, "gemini"],
  [/\bQwen Code\b/i, "qwen"],
  [/\bKiro CLI\b/i, "kiro-cli"],
  [/\bKilo CLI\b/i, "kilo"],
  [/\bCline CLI\b/i, "cline"],
  [/\bOpenHands CLI\b/i, "openhands"],
  [/\bDeepSeek Harness\b/i, "dsh"],
];

function matchBanner(text: string): TerminalAgentProgram | undefined {
  for (const [pattern, id] of BANNERS) {
    if (pattern.test(text)) return programs.find(p => p.id === id);
  }
  return undefined;
}

/** Recover an already-running agent from the live terminal buffer after reattach or hot-reload. */
export function recoverTerminalAgent(
  buffer: TerminalBufferView,
  initCommand?: string,
  nodeTitle?: string
): TerminalAgentProgram | undefined {
  const isAlt = buffer.active.type === "alternate";
  if (isAlt) {
    // 1. Live alternate screen content wins over any stale title or initial launch command
    const activeEnd = Math.min(buffer.active.length - 1, buffer.active.baseY + buffer.active.cursorY + 20);
    for (let y = activeEnd; y >= Math.max(0, activeEnd - 50); y--) {
      const text = buffer.active.getLine(y)?.translateToString(true) ?? "";
      const fromBanner = matchBanner(text);
      if (fromBanner) return fromBanner;
    }
  }

  // 2. Most recent command/banner on the normal buffer (stops at an empty shell prompt when not in alternate screen)
  const normalEnd = Math.min(buffer.normal.length - 1, buffer.normal.baseY + buffer.normal.cursorY + 10);
  let sawPrompt = false;
  for (let y = normalEnd; y >= Math.max(0, normalEnd - 80); y--) {
    const text = buffer.normal.getLine(y)?.translateToString(true) ?? "";
    if (!text.trim()) continue;
    const cmd = extractShellPromptCommand(text);
    if (cmd !== null) {
      sawPrompt = true;
      if (!cmd) {
        if (!isAlt) return undefined;
        continue;
      }
      const prog = identifyTerminalAgent(cmd) ?? (/^([a-z0-9-]+)\1$/i.test(cmd) ? identifyTerminalAgent(cmd.slice(0, cmd.length / 2)) : undefined);
      if (prog) return prog;
      // On the normal buffer, a different non-agent command ran last: stop scanning older history
      if (!isAlt) return undefined;
      break;
    }
    const fromBanner = matchBanner(text);
    if (fromBanner) return fromBanner;
  }

  // 3. Explicit terminal title (when no idle shell prompt contradicted it)
  const fromTitle = (!sawPrompt || isAlt) && nodeTitle ? identifyTerminalAgent(nodeTitle, true) : undefined;
  if (fromTitle) return fromTitle;

  // 4. Initial command fallback only while an alternate-screen TUI is visibly open
  return isAlt && initCommand ? identifyTerminalAgent(initCommand) : undefined;
}

export function terminalAgentDuration(since: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - since) / 60000));
  return minutes < 1 ? "<1m" : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
}
