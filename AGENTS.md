# Solarity AI Coding Agent Starter Kit, by Solarity AI
© 2026 Solarity AI LLC · https://solarityai.com · Solarity AI Use License (LICENSE)

This repo is a Claude Code plugin, generated from Solarity AI's private source on every release. Send suggestions as issues; pull requests are not accepted.

## Layout

| Path | What it is |
| --- | --- |
| `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` | the plugin and its 1-plugin marketplace |
| `skills/<skill>/SKILL.md` | a skill; its `references/` hold the steps it reads while it runs |
| `agents/*.md` | the 3 read-only agents |
| `hooks/hooks.json` | when each guard runs |
| `hooks/kit-run.js` | runs the guards for 1 event and marks their messages "Solarity AI guard:" |
| `hooks/no-ai-credit.js`, `hooks/wait-guard.js`, `hooks/powershell-npm.js`, `hooks/agent-model.js` | the 4 guards; each reads a hook event as JSON on stdin |
| `hooks/paths.js` | where the guards keep state: `~/.claude/hook-state/solarity-ai-starter/` |

## Checks

- Check a guard by hand: `echo '{"tool_name":"Bash","tool_input":{"command":"sleep 300"}}' | node hooks/kit-run.js no-ai-credit wait-guard` prints a deny.
- Check the plugin: `claude plugin validate .`.

## Work tracking

Every piece of this repo's work is a GitHub issue in this repo, and every issue lives in exactly 1 of its 2 projects; no other repo's work goes there.

- **[Coding� Agent� Starter� Kit · Product](https://github.com/orgs/Solarity-AI/projects/106)**: Epic → Feature → User Story → Task or Bug. **[Coding� Agent� Starter� Kit · Testing](https://github.com/orgs/Solarity-AI/projects/107)**: Test Plan → Test Suite → Test Case, and Test Plan → Test Run → Test Execution. Each project's README explains its fields and views.
- Type is the org issue type, and every title starts with it ("Bug - Login fails"; a job on Chariot adds it within 15 min). Priority, Severity, Effort, Start date and Target date are org issue fields; Status, Area, Worked by, Hours and Week are project fields.
- Code: `node ~/.local/bin/ai-ship.mjs` files the issue, branch and PR. Work outside the repo for this product (servers, cloud, configs) is still filed here as an issue and closed with what was done.
- Set Priority (Urgent, High, Medium, Low, Later) and a parent on every new issue; an issue with neither lands in the 📥 Inbox view.
