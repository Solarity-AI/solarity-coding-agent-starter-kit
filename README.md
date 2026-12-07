<p align="center"><a href="https://solarityai.com"><img src="docs/assets/solarity-ai-logo.png" alt="Solarity AI" height="64"></a></p>
<p align="center"><b>by <a href="https://solarityai.com">Solarity AI</a>™</b> · Always Better.</p>

# Solarity AI Coding Agent Starter Kit

A Claude Code plugin with 11 recap skills, 4 guard hooks and 3 read-only agents, taken from the coding agent setup Solarity AI uses every day.

It is a starter: the full setup, with audits that fix what they find, QA runs and more, is part of Solarity AI's [Engineering Max](https://solarityai.com/platform/#engineering-max).

## Install

In Claude Code:

```text
/plugin marketplace add Solarity-AI/solarity-coding-agent-starter-kit
/plugin install solarity-ai-starter@solarity-ai
```

Needs Claude Code and Node.js 20 or later. The skills read your repo with git, and use the GitHub CLI (`gh`) when it is installed.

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
| `wait-guard` | foreground waits on CI and sleeps over 60 s, with the background command to use instead |
| `powershell-npm` | plain `npm` and `npx` in PowerShell on Windows, where their .ps1 shims fail |
| `agent-model` | Opus on read-only agents: they run on Sonnet unless the call names a model |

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

The guards keep small state files in `~/.claude/hook-state/`; delete that folder to remove them.

## Questions

Open an issue in this repo, or see [solarityai.com](https://solarityai.com).

---
Made by [Solarity AI](https://solarityai.com) · Always Better.

© 2026 Solarity AI LLC. Solarity AI™ and the Solarity AI logo are trademarks of Solarity AI LLC. Free to use under the [Solarity AI Use License](LICENSE).
