# Solarity AI Coding Agent Starter Kit, by Solarity AI
© 2026 Solarity AI LLC · https://solarityai.com · Solarity AI Use License (LICENSE)

This repo is a Claude Code plugin. It is generated from Solarity AI's private source on every release, so a pull request here is read as a suggestion and is not merged as it is.

## Layout

| Path | What it is |
| --- | --- |
| `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` | the plugin and its 1-plugin marketplace |
| `skills/<skill>/SKILL.md` | a skill; its `references/` hold the steps it reads while it runs |
| `agents/*.md` | the 3 read-only agents |
| `hooks/hooks.json` | when each guard runs |
| `hooks/kit-run.js` | runs the guards for 1 event and marks their messages "Solarity AI guard:" |
| `hooks/*.js` | the 4 guards; each reads a hook event as JSON on stdin |

## Checks

- Check a guard by hand: `echo '{"tool_name":"Bash","tool_input":{"command":"sleep 300"}}' | node hooks/kit-run.js no-ai-credit wait-guard` prints a deny.
- Check the plugin: `claude plugin validate .`.
