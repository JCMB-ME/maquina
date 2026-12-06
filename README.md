<div align="center">

<img src=".github/logo.png" alt="Maquina logo" width="160" />

# Maquina

A desktop workspace for Windows: terminals, an infinite canvas, a browser, Git and CLI coding agents in one window.

[![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat-square&logo=windows&logoColor=white)](#download)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/backend-Rust-000000?style=flat-square&logo=rust&logoColor=white)](src-tauri)
[![React](https://img.shields.io/badge/frontend-React%2019-61DAFB?style=flat-square&logo=react&logoColor=black)](src)
[![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/JCMB-ME/maquina?style=flat-square&color=8b5cf6)](https://github.com/JCMB-ME/maquina/releases/latest)

[Installer](https://github.com/JCMB-ME/maquina/releases/latest/download/SetUp-Maquina.exe) ·
[Portable](https://github.com/JCMB-ME/maquina/releases/latest/download/Maquina.exe) ·
[Releases](https://github.com/JCMB-ME/maquina/releases)

</div>

---

## Overview

Maquina is a [Tauri 2](https://tauri.app) app with a Rust backend and a React 19 + TypeScript frontend running in WebView2.
Terminal sessions live in a separate host process on top of ConPTY, so they keep running when you switch views or close
the window. Everything else (Git, file system, browser, voice, agents) is handled natively in Rust and exposed to the UI
through Tauri commands.

## Features

**Terminal**
- Tabs and split panes for PowerShell, CMD, Git Bash, WSL and SSH, rendered with xterm.js (WebGL).
- Persistent sessions: the PTY host outlives the UI and restores scrollback on reconnect.
- Command blocks, history search (`Ctrl+R`), inline images (Kitty graphics protocol) and image paste.
- Agent launcher for Claude Code, Codex, Gemini CLI, OpenCode and others, with per-agent worktrees, turn history with undo and session resume.

**Workspaces**
- Each workspace is an infinite canvas or an auto-tiled grid over the same set of widgets.
- Widgets: terminal, browser, notes, Mermaid diagrams, code editor, Android apps (scrcpy) and Linux apps (WSL).

**Agents**
- Persistent agents with their own role, instructions, model, permissions, working folder and memory.
- A local MCP server gives agents tools to message each other, ask the user and store memories.
- Built-in marketplace of agents, skills and MCP integrations.

**Project panel**
- File tree with live updates, CodeMirror editor and project-wide search.
- Git: staging, commits, branches, diffs, history and worktrees.
- Vault for logins, TOTP codes, API keys and notes, locked with its own PIN.

**Other**
- Offline dictation (Whisper via `whisper-rs`, ONNX models via `sherpa-onnx`, or Hex) and voice conversations with agents.
- Screen recorder (Windows Graphics Capture, H.264) with an editor that exports MP4 or GIF.
- Memory cleaner, AI usage meters, several UI styles and color themes.
- English, Spanish and Simplified Chinese UI.

## Download

Get both files from the [latest release](https://github.com/JCMB-ME/maquina/releases/latest).

| File | Description |
| --- | --- |
| `SetUp-Maquina.exe` | Installer. Lets you pick the install folder, creates shortcuts and an uninstall entry, and updates a running copy. |
| `Maquina.exe` | Portable build. Single executable, no installation. |

Requires Windows 10 or 11 (x64) with WebView2, which ships with Windows 11.

> [!NOTE]
> The executables are not code-signed, so SmartScreen may warn on first run. Choose **More info → Run anyway**.

## Building from source

Requirements: Node.js 20+, [pnpm](https://pnpm.io), stable [Rust](https://rustup.rs), Visual Studio C++ Build Tools and
[CMake](https://cmake.org). The voice engine needs `libclang`: run `pnpm setup:voice` to install it locally, or install
LLVM and set `LIBCLANG_PATH`.

```bash
pnpm install            # install frontend dependencies
pnpm tauri dev          # run the app in development mode
pnpm tauri build        # production build
pnpm release:portable   # build Maquina.exe and the installer into release/
```

## Project layout

```
src/          React frontend (TypeScript, Tailwind CSS, Zustand)
src-tauri/    Rust backend: PTY host, Git, file system, browser, voice, agents, MCP
public/       Static assets and the generated marketplace catalog
marketplace/  Marketplace catalog sources, built by scripts/buildMarketplaceCatalog.mjs
installer/    The installer, a separate Tauri app that embeds the compressed Maquina.exe
scripts/      Build tools
linux/        .desktop entry and integration script for Linux
```

## Security

- Every Rust command is declared in `src-tauri/build.rs` and granted only to the main window, so pages loaded in the embedded browser cannot call them.
- Strict Content Security Policy in production builds.
- Secrets are kept in the Windows Credential Manager and app settings, never in workspace files.
- The vault uses its own PIN or password, separate from the rest of the app.

## License

Maquina's source code is released under the [MIT License](LICENSE).

Third-party components keep their own licenses: bundled fonts are under the SIL Open Font License (each
font folder in `src/assets/fonts/` includes its license), icon sets are listed with their licenses in
`public/licenses/` and the `SOURCES.md` files under `src/assets/`, and dependencies are covered by their
respective packages. Product names and logos are trademarks of their owners.
