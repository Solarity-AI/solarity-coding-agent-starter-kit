// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Offline behavior checks for all 4 starter-kit guards via hooks/kit-run.js:
// 12 outcomes (allowed, blocked/enforced, malformed) plus zero child-command execution.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KIT_RUN = path.join(ROOT, 'hooks', 'kit-run.js');
const HOOKS_JSON = path.join(ROOT, 'hooks', 'hooks.json');

function runKit(guards, payload, envExtra = {}) {
  const input = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const env = { ...process.env, ...envExtra };
  delete env.COMPUTE_POOL_AGENT_MODEL;
  if ('COMPUTE_POOL_AGENT_MODEL' in envExtra) {
    env.COMPUTE_POOL_AGENT_MODEL = envExtra.COMPUTE_POOL_AGENT_MODEL;
  }
  const result = spawnSync(process.execPath, [KIT_RUN, ...guards], {
    input,
    encoding: 'utf8',
    timeout: 5000,
    env,
  });
  assert.equal(result.error, undefined, `kit-run error: ${result.error}`);
  assert.equal(result.status, 0, `kit-run exited ${result.status}: ${result.stderr}`);
  const stdout = (result.stdout || '').trim();
  const parsed = stdout ? JSON.parse(stdout) : null;
  return { stdout, parsed };
}

test('hooks.json wires all 4 guards through kit-run.js', () => {
  const doc = JSON.parse(fs.readFileSync(HOOKS_JSON, 'utf8'));
  const commands = doc.hooks.PreToolUse.flatMap((entry) =>
    entry.hooks.map((h) => h.command)
  ).join('\n');
  for (const guard of ['no-ai-credit', 'wait-guard', 'powershell-npm', 'agent-model']) {
    assert.match(commands, new RegExp(`kit-run\\.js"\\s+[^\\n]*\\b${guard}\\b`));
  }
});

test('no-ai-credit: allowed, blocked, and malformed inputs (3 outcomes)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-guard-'));
  const canary = path.join(tmpDir, 'must-not-exist');
  try {
    // 1. Allowed: normal commit command with a canary side-effect string must not execute.
    const allowed = runKit(['no-ai-credit'], {
      tool_name: 'Bash',
      tool_input: { command: `touch ${canary} && git commit -m "fix: tighten guard checks"` },
    });
    assert.equal(allowed.stdout, '');
    assert.equal(fs.existsSync(canary), false, 'guard must never execute tool commands');

    // 2. Blocked: AI co-author trailer is denied with branded prefix.
    const blocked = runKit(['no-ai-credit'], {
      tool_name: 'Bash',
      tool_input: {
        command: 'git commit -m "fix: test\n\nCo-Authored-By: Claude <noreply@anthropic.com>"',
      },
    });
    assert.equal(blocked.parsed?.hookSpecificOutput?.permissionDecision, 'deny');
    assert.match(
      blocked.parsed?.hookSpecificOutput?.permissionDecisionReason || '',
      /^Solarity AI guard: /
    );

    // 3. Malformed: broken JSON fails open with exit 0 and no output.
    const malformed = runKit(['no-ai-credit'], '{not-valid-json');
    assert.equal(malformed.stdout, '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('wait-guard: allowed, blocked, and malformed inputs (3 outcomes)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-wait-'));
  const canary = path.join(tmpDir, 'must-not-exist');
  try {
    // 4. Allowed: short non-waiting command passes through without executing.
    const allowed = runKit(['wait-guard'], {
      tool_name: 'Bash',
      tool_input: { command: `echo ready > ${canary}` },
    });
    assert.equal(allowed.stdout, '');
    assert.equal(fs.existsSync(canary), false, 'guard must never execute tool commands');

    // 5. Blocked: long foreground sleep is denied with branded prefix.
    const blocked = runKit(['wait-guard'], {
      tool_name: 'Bash',
      tool_input: { command: 'sleep 300' },
    });
    assert.equal(blocked.parsed?.hookSpecificOutput?.permissionDecision, 'deny');
    assert.match(
      blocked.parsed?.hookSpecificOutput?.permissionDecisionReason || '',
      /^Solarity AI guard: /
    );

    // 6. Malformed: truncated JSON fails open cleanly.
    const malformed = runKit(['wait-guard'], '{"tool_name":');
    assert.equal(malformed.stdout, '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('powershell-npm: allowed, blocked, and malformed inputs (3 outcomes)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-ps-'));
  const canary = path.join(tmpDir, 'must-not-exist');
  try {
    // 7. Allowed: npm.cmd in PowerShell passes without executing.
    const allowed = runKit(['powershell-npm'], {
      tool_name: 'PowerShell',
      tool_input: { command: `npm.cmd test; touch ${canary}` },
    });
    assert.equal(allowed.stdout, '');
    assert.equal(fs.existsSync(canary), false, 'guard must never execute tool commands');

    // 8. Blocked: bare npm in PowerShell is denied with branded prefix.
    const blocked = runKit(['powershell-npm'], {
      tool_name: 'PowerShell',
      tool_input: { command: 'npm test' },
    });
    assert.equal(blocked.parsed?.hookSpecificOutput?.permissionDecision, 'deny');
    assert.match(
      blocked.parsed?.hookSpecificOutput?.permissionDecisionReason || '',
      /^Solarity AI guard: /
    );

    // 9. Malformed: invalid JSON fails open cleanly.
    const malformed = runKit(['powershell-npm'], 'null');
    assert.equal(malformed.stdout, '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('agent-model: allowed, enforced read-only override, and malformed inputs (3 outcomes)', () => {
  // 10. Allowed untouched: write task leaves model unset (no override emitted).
  const allowed = runKit(['agent-model'], {
    tool_name: 'Agent',
    tool_input: {
      subagent_type: 'general-purpose',
      prompt: 'Fix the parser bug, edit the file, and commit the change',
    },
  });
  assert.equal(allowed.stdout, '');

  // 11. Enforced: read-only Explore agent without model is steered to sonnet with branded prefix.
  const enforced = runKit(['agent-model'], {
    tool_name: 'Agent',
    tool_input: {
      subagent_type: 'Explore',
      prompt: 'Inspect the repository layout and report findings',
    },
  });
  assert.equal(enforced.parsed?.hookSpecificOutput?.permissionDecision, 'allow');
  assert.equal(enforced.parsed?.hookSpecificOutput?.updatedInput?.model, 'sonnet');
  assert.match(
    enforced.parsed?.hookSpecificOutput?.permissionDecisionReason || '',
    /^Solarity AI guard: /
  );

  // 12. Malformed: broken JSON fails open cleanly.
  const malformed = runKit(['agent-model'], '{broken');
  assert.equal(malformed.stdout, '');
});
