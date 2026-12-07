// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Where the kit's hooks keep their small state files (wait-guard's recent CI reads, kept 1 day):
// ~/.claude/hook-state/solarity-ai-starter, a folder of the kit's own.
'use strict';
const path = require('path');
const os = require('os');

const CLAUDE = path.join(os.homedir(), '.claude');
const STATE_DIR = path.join(CLAUDE, 'hook-state', 'solarity-ai-starter');

module.exports = { CLAUDE, STATE_DIR };
