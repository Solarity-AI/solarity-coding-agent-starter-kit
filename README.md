<p align="center"><a href="https://solarityai.com"><img src="docs/assets/solarity-ai-logo.png" alt="Solarity AI" height="64"></a></p>
<p align="center"><b>by <a href="https://solarityai.com">Solarity AI</a>™</b> · Always Better.</p>

# Solarity AI Coding Agent Starter Kit

**Live demo:** https://solarity-ai.github.io/solarity-coding-agent-starter-kit/

A Claude Code plugin with 11 skills, 4 guard hooks and 3 agents without an edit tool, by Solarity AI.

It is a starter. See [what else Solarity AI builds](https://solarityai.com/platform/).

## Install

In Claude Code:

```text
/plugin marketplace add Solarity-AI/solarity-coding-agent-starter-kit
/plugin install solarity-ai-starter@solarity-ai
```

Needs Claude Code and Node.js 20 or later, and a shell with git (on Windows, Git Bash). The skills use the GitHub CLI (`gh`) when it is installed. In the Claude desktop app they also read past sessions and draw visuals; in the terminal they skip those parts and say so.

## Try the guards with 1 command

```bash
node --test test/guards.test.mjs
```

On a fresh clone it sends allowed, blocked and broken input to all 4 guards and shows that each one answers as described below. It needs only Node.js 20 or later.

[What is proven, and what is not](docs/what-is-proven.md): each claim with its test or check.

## What you get

### Skills

Each one runs as `/solarity-ai-starter:<skill>`.

| Skill | What it gives you |
| --- | --- |
| `recap-answer` | the last answer as 1 clear picture |
| `recap-24h` | what happened in a recent time window |
| `recap-week` | this week against last week |
| `recap-diff` | your pending changes, mapped before you ship |
| `recap-pr` | 1 pull request, explained |
| `recap-history` | the project's whole history and milestones |
| `recap-overview` | the architecture and its health |
| `recap-gaps` | everything unfinished, by impact and effort |
| `recap-decisions` | why the code is built the way it is |
| `recap-next-steps` | the next steps, ranked |
| `brief-stakeholder` | a truthful 1-page brief for someone outside the team |

### Guard hooks

| Hook | What it stops |
| --- | --- |
| `no-ai-credit` | git and gh writes that carry an AI co-author line, a "Generated with" footer or an AI-named branch |
| `wait-guard` | foreground waits on CI, sleeps over 60 s and the same CI read repeated within 3 min, with the background way to do it instead |
| `powershell-npm` | plain `npm` and `npx` in the PowerShell tool (Windows), where their .ps1 shims can fail; it points to `npm.cmd` or the Bash tool |
| `agent-model` | Opus on read-only agents: an Explore, Plan or read-only general agent call with no model runs on Sonnet, and the guard approves that call |

Every message a guard shows starts with "Solarity AI guard:".

### Agents

| Agent | Model | Use |
| --- | --- | --- |
| `checker` | Sonnet | read-only searches and checks that need judgment |
| `fast-reader` | Haiku | broad reads and simple lookups |
| `test-runner` | Opus | runs the smallest check that covers a change and reports only failures |

## Uninstall

```text
/plugin uninstall solarity-ai-starter@solarity-ai
```

The guards keep small state files in `~/.claude/hook-state/solarity-ai-starter/`; delete that folder to remove them. They keep no log of your commands.

## Questions

Open an issue in this repo, or see [solarityai.com](https://solarityai.com).

## License

Free to download and use, personally or inside your organization, under the [Solarity AI Use License](LICENSE). Selling, redistributing or publishing modified versions needs written permission from Solarity AI LLC.

---
Made by [Solarity AI](https://solarityai.com) · Always Better.
© 2026 Solarity AI LLC. Solarity AI™ and the Solarity AI logo are trademarks of Solarity AI LLC. Free to use under the [Solarity AI Use License](LICENSE); see [TRADEMARKS.md](TRADEMARKS.md).
