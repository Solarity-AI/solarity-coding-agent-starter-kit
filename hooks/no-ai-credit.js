#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
'use strict';
const { existsSync, readFileSync, statSync } = require('fs');
const { isAbsolute, join } = require('path');
const { homedir } = require('os');

const TOOLS = 'claude|anthropic|opus|sonnet|haiku|fable|codex|openai|chatgpt|gpt-?\\d+[a-z]*|cursor|copilot|gemini|devin|aider|windsurf';
const TOOL_WORD = `(?<![a-z0-9])(?:${TOOLS})(?![a-z])`;
const FIELD = String.raw`(?:-[fF]|--(?:raw-)?field)[ =]+["']?[\w.[\]-]+=`;
const HTML_TAG = '(?:sub|sup|small|i|b|em|strong)';
const HTML_OPEN = `(?:<${HTML_TAG}>){0,2}`;
const HTML_CLOSE = `(?:</${HTML_TAG}>){0,2}`;
const CREDIT = [
  ['an AI co-author trailer', new RegExp(`(?:^|[\\n"']|\\\\n|\`n|--trailer[ =]|${FIELD})[ \\t]*co-authored-by[ \\t]*[:=][^\\n]*(?:${TOOL_WORD}|noreply@anthropic\\.com|noreply@openai\\.com|cursoragent@)`, 'i')],
  ['a "Generated with" footer', /🤖[ \t]*generated (?:with|by|using|via)\b|generated (?:with|using|via) \[(?:claude|codex|cursor|chatgpt|copilot)/i],
  ['a "Generated with" footer', new RegExp(`(?:^|[\\n"']|\\\\n|\`n|${FIELD})[ \\t]*${HTML_OPEN}[*_]{0,2}generated (?:with|by|using|via) (?:github |openai )?(?:${TOOLS})(?: code| cli| agent)?[ \\t]*[.!]?[*_]{0,2}[.!]?${HTML_CLOSE}[ \\t]*(?=$|[\\r\\n"']|\\\\n|\`n)`, 'i')],
  ['an AI session link', new RegExp(`claude\\.ai/code/session|chatgpt\\.com/codex/tasks|(?:^|[\\n"']|\\\\n|\`n|${FIELD})[ \\t]*claude-session:`, 'i')],
];
const BRANCH = new RegExp(`(?:^|[\\s:'"])(?:refs/heads/)?(?:${TOOLS})/[\\w.-]`, 'i');

function creditIn(text) {
  const s = String(text || '');
  return [...new Set(CREDIT.filter(([, re]) => re.test(s)).map(([what]) => what))];
}

function stripCredit(text) {
  const lines = String(text || '').split('\n').filter((l) => !creditIn(l.trim()).length);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + (String(text || '').endsWith('\n') ? '\n' : '');
}

const GIT_OPTS = String.raw`(?:\s+(?:-[cC]\s+\S+|--(?:git-dir|work-tree|namespace|config-env|super-prefix)\s+(?!-)\S+|--[\w-]+(?:=\S+)?|-[pP]))*`;
const GIT_WRITE = new RegExp(String.raw`\bgit` + GIT_OPTS + String.raw`\s+(?:commit|merge|tag|notes)\b`, 'i');
const GH_WRITE = /\bgh\s+(?:pr\s+(?:create|edit|comment|review|merge|close|reopen)|issue\s+(?:create|edit|comment|close|reopen)|release\s+(?:create|edit)|gist\s+(?:create|edit))\b/i;
const GH_API = /\bgh\s+api\b/i;
const GET_ONLY = /(?:-X|--method)[\s=]+GET\b/i;
const BRANCH_CMD = new RegExp(String.raw`\bgit` + GIT_OPTS + String.raw`\s+(?:push|checkout\s+(?:-[bB]|--orphan)|switch\s+(?:-[cC]|--create|--force-create)|branch(?!\s+(?:-[dDlarv]|--(?:delete|list|all|remotes|verbose)\b)))\b`, 'i');
const FILE_FLAGS = /(?:^|\s)(?:(?:-F|--field)[\s=]+[\w.[\]-]+=@|(?:-F|--file|--body-file|--input|--notes-file)[\s=]+|-F(?=[^\s=-]))("[^"]+"|'[^']+'|\S+)/g;
const SHELL_READS = /(?:^|[\s;&|(`])(?:cat|type|gc|Get-Content)(?:\s+-(?:Path|LiteralPath|Raw|Encoding\s+\S+))*\s+("[^"]+"|'[^']+'|[^\s;&|()<>`]+)|(?<![<\d&])<(?![<(])\s*("[^"]+"|'[^']+'|[^\s;&|()<>`]+)/gi;

const HOME_PREFIX = /^(?:~|\$HOME|\$\{HOME\}|\$env:(?:USERPROFILE|HOME))(?=[\\/]|$)/i;
const SHELL_CD = /(?:^|[;&|\n(])\s*(?:cd|pushd|Set-Location|sl)(?:\s+-(?:Path|LiteralPath))?\s+("[^"]+"|'[^']+'|[^\s;&|()]+)/gi;
const GIT_C = /\bgit(?:\s+(?:-c\s+\S+|--[\w-]+(?:=\S+)?|-[pP]))*\s+-C\s+("[^"]+"|'[^']+'|\S+)/;

function newBranches(seg) {
  const toks = seg.trim().split(/\s+/).map((t) => t.replace(/^["']|["']$/g, ''));
  const verb = (toks[1] || '').toLowerCase();
  const rest = toks.slice(2).filter((t) => !/^\d*[<>]/.test(t));
  if (verb === 'checkout' || verb === 'switch') {
    const i = rest.findIndex((t) => /^(?:-[bBcC]|--orphan|--create|--force-create)$/.test(t));
    return i >= 0 && rest[i + 1] ? [rest[i + 1]] : [];
  }
  if (verb === 'branch') {
    const names = [];
    for (let i = 0; i < rest.length; i++) {
      if (/^(?:-u|--set-upstream-to)$/.test(rest[i])) { i++; continue; }
      if (!rest[i].startsWith('-')) names.push(rest[i]);
    }
    if (rest.some((t) => /^(?:-[mMcC]|--move|--copy)$/.test(t))) return names.slice(-1);
    return rest.some((t) => /^(?:-u|--set-upstream-to)(?:=|$)|^--unset-upstream$/.test(t)) ? [] : names.slice(0, 1);
  }
  const refs = rest.filter((t) => !t.startsWith('-')).slice(1);
  return refs.map((r) => r.replace(/^\+/, '')).filter((r) => !r.startsWith(':')).map((r) => r.slice(r.indexOf(':') + 1));
}

const READ_ONLY = new RegExp(String.raw`^\s*(?:git` + GIT_OPTS + String.raw`\s+(?:log|show|diff|shortlog|grep)|grep|egrep|rg|findstr|Select-String|sls)\b`, 'i');

const QUOTED_ARG = /"(?:\\.|[^"\\])*"|'[^']*'/g;
function verbText(cmd) {
  let runner = null;
  try { ({ CODE_RUNNER: runner } = require('./wait-guard.js')); } catch (_) { runner = null; }
  if (!runner) return cmd;
  return cmd.replace(QUOTED_ARG, (m, at, all) => {
    if (m[0] === '"' && /\$\(|`/.test(m)) return m;
    if (/[(,[]\s*$/.test(all.slice(0, at))) return m;
    const statement = all.slice(0, at).split(/[;\n|&]/).pop();
    return runner.test(statement) ? m : m[0] + m.slice(1, -1).replace(/[^\n]/g, '_') + m[m.length - 1];
  });
}

function scriptOf(cmd) {
  try { return require('./wait-guard.js').scriptData(cmd); } catch (_) { return cmd; }
}

function denied(command, cwd) {
  const cmd = String(command || '');
  const data = scriptOf(cmd);
  const verbs = verbText(data);
  for (const m of verbs.matchAll(new RegExp(BRANCH_CMD.source, 'gi'))) {
    const seg = data.slice(m.index).split(/[;&|\n]/)[0].replace(new RegExp('^git' + GIT_OPTS, 'i'), 'git');
    if (/\spush\b/i.test(seg) && /\s(?:-d|--delete)(?=\s|$)/.test(seg)) continue;
    if (newBranches(seg).some((b) => BRANCH.test(' ' + b))) return 'a branch named after an AI tool';
  }
  const HEAD = /\bgh\s+pr\s+create\b[^;&|\n]*?\s--head[\s=]+("[^"]+"|'[^']+'|\S+)/i;
  for (const m of verbs.matchAll(new RegExp(HEAD.source, 'gi'))) {
    const real = HEAD.exec(data.slice(m.index));
    if (real && BRANCH.test(' ' + real[1].replace(/^["']|["']$/g, ''))) return 'a branch named after an AI tool';
  }
  const WT = new RegExp(String.raw`\bgit` + GIT_OPTS + String.raw`\s+worktree\s+add\b[^;&|\n]*?\s-[bB]\s+("[^"]+"|'[^']+'|\S+)`, 'i');
  for (const m of verbs.matchAll(new RegExp(WT.source, 'gi'))) {
    const real = WT.exec(data.slice(m.index));
    if (real && BRANCH.test(' ' + real[1].replace(/^["']|["']$/g, ''))) return 'a branch named after an AI tool';
  }
  const apiWrite = [...data.matchAll(new RegExp(GH_API.source, 'gi'))].some((m) => !GET_ONLY.test(data.slice(m.index).split(/[;&|\n]/)[0]));
  const writes = GIT_WRITE.test(verbs) || GH_WRITE.test(verbs) || apiWrite;
  if (!writes) return '';
  const texts = [cmd.split(/[;\n]|&&|\|\|?/).filter((seg) => !READ_ONLY.test(seg)).join('\n')];
  const unquote = (v) => v.replace(/^["']|["']$/g, '');
  const expand = (v) => v.replace(HOME_PREFIX, () => homedir());
  const gitDir = cmd.match(GIT_C);
  const dir = gitDir ? expand(unquote(gitDir[1])) : '';
  const base = !dir ? cwd : isAbsolute(dir) || !cwd ? dir : join(cwd, dir);
  const bases = [base];
  let here = cwd;
  for (const m of cmd.matchAll(SHELL_CD)) {
    const d = expand(unquote(m[1]));
    here = isAbsolute(d) || !here ? d : join(here, d);
    bases.push(here);
  }
  const seen = new Set();
  for (const m of [...cmd.matchAll(FILE_FLAGS), ...cmd.matchAll(SHELL_READS)]) {
    const name = expand(unquote(m[1] || m[2]));
    if (name === '-') continue;
    for (const b of bases) {
      const p = isAbsolute(name) || !b ? name : join(b, name);
      if (seen.has(p)) continue;
      seen.add(p);
      try {
        if (existsSync(p) && statSync(p).size < 1024 * 1024) texts.push(readFileSync(p, 'utf8'));
      } catch (_) { /* unreadable: the inline text is still checked */ }
    }
  }
  const kinds = [...new Set(texts.flatMap(creditIn))];
  return kinds.join(' and ');
}

function reason(why) {
  return `Git and GitHub writes carry no AI credit: this command carries ${why}.\nFix: remove every Co-Authored-By line naming an AI tool, the "🤖 Generated with" footer and any session link (or pick a branch name without an AI tool's name), then run it again.`;
}

function run(input) {
  let data = {};
  try { data = JSON.parse(input || '{}'); } catch (_) { return ''; }
  if (!data || typeof data !== 'object') data = {};
  if (data.tool_name && !['Bash', 'PowerShell'].includes(data.tool_name)) return '';
  const why = denied(data.tool_input && data.tool_input.command, data.cwd);
  if (!why) return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: reason(why) } }) + '\n';
}

if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (input += c));
  process.stdin.on('end', () => process.stdout.write(run(input), () => process.exit(0)));
}
module.exports = { creditIn, stripCredit, denied, reason, run, TOOLS };
