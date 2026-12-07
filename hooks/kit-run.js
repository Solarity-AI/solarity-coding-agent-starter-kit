#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Runs the kit's guard hooks for 1 hook event and marks every message they return with the kit's name, so the person
// and the agent see which tool spoke. Usage: node kit-run.js <hook> [<hook> ...], the hook event's JSON on stdin.
// A hook that exports run(input) (no-ai-credit, wait-guard) runs in this process; any other runs as its own process.
// The first hook that denies wins, as in Claude Code when several hooks answer 1 tool call.
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const PREFIX = 'Solarity AI guard: ';
const FIELDS = ['permissionDecisionReason', 'reason', 'systemMessage', 'stopReason', 'additionalContext'];

// <obj> with the prefix in front of each message field that lacks it, at the top level and in hookSpecificOutput.
function brand(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  for (const target of [obj, obj.hookSpecificOutput]) {
    if (!target || typeof target !== 'object') continue;
    for (const k of FIELDS) {
      if (typeof target[k] === 'string' && target[k] && !target[k].startsWith(PREFIX)) target[k] = PREFIX + target[k];
    }
  }
  return obj;
}

// A hook's stdout with each JSON line branded; any other text is kept as it is.
function brandOutput(text) {
  if (!text) return '';
  return text.split('\n').map((line) => {
    const t = line.trim();
    if (!t.startsWith('{')) return line;
    try { return JSON.stringify(brand(JSON.parse(t))); } catch (_) { return line; }
  }).join('\n');
}

const denies = (text) => /"permissionDecision"\s*:\s*"deny"|"decision"\s*:\s*"block"/.test(text || '');

function runHook(name, input) {
  if (!/^[a-z0-9-]+$/.test(name)) return '';
  const file = path.join(__dirname, name + '.js');
  let mod = null;
  try { mod = require(file); } catch (_) { mod = null; }
  if (mod && typeof mod.run === 'function') {
    try { return String(mod.run(input) || ''); } catch (_) { return ''; }
  }
  const r = spawnSync(process.execPath, [file], { input, encoding: 'utf8', timeout: 4500, windowsHide: true });
  return r.status === 0 ? String(r.stdout || '') : '';
}

function main(names, input) {
  let first = '';
  for (const name of names) {
    const out = runHook(name, input);
    if (!out.trim()) continue;
    if (denies(out)) return brandOutput(out);
    if (!first) first = out;
  }
  return brandOutput(first);
}

if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (input += c));
  process.stdin.on('end', () => process.stdout.write(main(process.argv.slice(2), input), () => process.exit(0)));
}
module.exports = { brand, brandOutput, main, PREFIX };
