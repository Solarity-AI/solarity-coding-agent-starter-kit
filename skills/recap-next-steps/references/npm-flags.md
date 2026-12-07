<!-- SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com> -->
<!-- SPDX-License-Identifier: LicenseRef-Solarity-AI-Use -->
# npm flags

Read before the first npm or npx command.

**npm flags**: when `npm_config_cache` is not set in the environment, or that can't be checked, add `--cache=<scratchpad>/npm-cache --logs-dir=<scratchpad>/npm-logs` to every npm and npx command this skill runs: at the end of an npm command but before any ` -- `, and right after `npx` (after the tool's name they reach the tool, not npm), so a project `.npmrc` that sets `cache=` never gets npm's cache or debug logs written into the repo. Claude Code with the shared settings sets `npm_config_cache` and `npm_config_logs_dir` already, so there the commands run as printed.
