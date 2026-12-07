#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// PreToolUse hook on Bash and PowerShell: on GitHub only the owner shows, never an AI tool. It denies a git commit,
// merge or tag, or a gh pr, issue, release or api write, whose message or body (inline, or in a -F/--body-file/--input
// file) carries AI credit: a Co-Authored-By trailer naming an AI tool, a "🤖 Generated with" footer, a session link,
// or a branch named after an AI tool (claude/, codex/, ...). Anything else passes untouched. ai-ship.mjs and the daily
// check (ai-credit-check.mjs) use the same patterns from here.
'use strict';
const { existsSync, readFileSync, statSync } = require('fs');
const { isAbsolute, join } = require('path');
const { homedir } = require('os');

const TOOLS = 'claude|anthropic|opus|sonnet|haiku|fable|codex|openai|chatgpt|gpt-?\\d+[a-z]*|cursor|copilot|gemini|devin|aider|windsurf';
// A tool name in a trailer only as a whole word: inside a longer name (Octopus, Haikuo, Cursoro) it is a person.
const TOOL_WORD = `(?<![a-z0-9])(?:${TOOLS})(?![a-z])`;
// Each pattern names one kind of AI credit. A trailer counts only at the start of a line (or right after the quote
// that opens a -m message, an escaped \n in a $'…', printf or echo -e message, or PowerShell's `n, or git's --trailer, which takes token=value too), so prose about
// trailers ("drop the Co-Authored-By line") passes. A gh api field's value starts a line too, after its key, when the
// quote opens before the key: -f "body=Co-authored-by: …" (QA-NC-FIELD).
const FIELD = String.raw`(?:-[fF]|--(?:raw-)?field)[ =]+["']?[\w.[\]-]+=`;
// Up to 2 small-text or emphasis HTML tags a footer line may sit in (QA-NC-HTML).
const HTML_TAG = '(?:sub|sup|small|i|b|em|strong)';
const HTML_OPEN = `(?:<${HTML_TAG}>){0,2}`;
const HTML_CLOSE = `(?:</${HTML_TAG}>){0,2}`;
const CREDIT = [
  ['an AI co-author trailer', new RegExp(`(?:^|[\\n"']|\\\\n|\`n|--trailer[ =]|${FIELD})[ \\t]*co-authored-by[ \\t]*[:=][^\\n]*(?:${TOOL_WORD}|noreply@anthropic\\.com|noreply@openai\\.com|cursoragent@)`, 'i')],
  ['a "Generated with" footer', /🤖[ \t]*generated (?:with|by|using|via)\b|generated (?:with|using|via) \[(?:claude|codex|cursor|chatgpt|copilot)/i],
  // The plain footer: a whole line that is only "Generated with/by/using/via <tool>[ Code|CLI|Agent]", so prose that names
  // the footer ("Generated with Claude Code footers are removed") passes. Markdown bold or italics around it
  // (_Generated with Claude Code_) count too (QA-NC-EMPH), and so do up to 2 HTML tags around it
  // (<sub>Generated with Claude Code</sub>, QA-NC-HTML).
  ['a "Generated with" footer', new RegExp(`(?:^|[\\n"']|\\\\n|\`n|${FIELD})[ \\t]*${HTML_OPEN}[*_]{0,2}generated (?:with|by|using|via) (?:github |openai )?(?:${TOOLS})(?: code| cli| agent)?[ \\t]*[.!]?[*_]{0,2}[.!]?${HTML_CLOSE}[ \\t]*(?=$|[\\r\\n"']|\\\\n|\`n)`, 'i')],
  ['an AI session link', new RegExp(`claude\\.ai/code/session|chatgpt\\.com/codex/tasks|(?:^|[\\n"']|\\\\n|\`n|${FIELD})[ \\t]*claude-session:`, 'i')],
];
const BRANCH = new RegExp(`(?:^|[\\s:'"])(?:refs/heads/)?(?:${TOOLS})/[\\w.-]`, 'i');

// Every kind of AI credit in the text, [] for none.
function creditIn(text) {
  const s = String(text || '');
  return [...new Set(CREDIT.filter(([, re]) => re.test(s)).map(([what]) => what))];
}

// The text without AI credit: trailer, footer and session-link lines removed, extra blank lines at the end dropped.
function stripCredit(text) {
  const lines = String(text || '').split('\n').filter((l) => !creditIn(l.trim()).length);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + (String(text || '').endsWith('\n') ? '\n' : '');
}

// A command that writes to git history or GitHub: git commit/merge/tag/notes, gh pr/issue/release/gist writes, or a
// gh api call that is not a plain GET. GIT_OPTS: git's global options before the verb (-c k=v, -C dir, --no-pager,
// --git-dir=x, -p), so `git --no-pager commit` counts too. The options that take a value may give it after a space
// (--git-dir x, --work-tree x, --namespace x, --config-env k=v, --super-prefix x).
const GIT_OPTS = String.raw`(?:\s+(?:-[cC]\s+\S+|--(?:git-dir|work-tree|namespace|config-env|super-prefix)\s+(?!-)\S+|--[\w-]+(?:=\S+)?|-[pP]))*`;
const GIT_WRITE = new RegExp(String.raw`\bgit` + GIT_OPTS + String.raw`\s+(?:commit|merge|tag|notes)\b`, 'i');
// A close or reopen takes a --comment too (QA-NC-CLOSE).
const GH_WRITE = /\bgh\s+(?:pr\s+(?:create|edit|comment|review|merge|close|reopen)|issue\s+(?:create|edit|comment|close|reopen)|release\s+(?:create|edit)|gist\s+(?:create|edit))\b/i;
const GH_API = /\bgh\s+api\b/i;
const GET_ONLY = /(?:-X|--method)[\s=]+GET\b/i;
const BRANCH_CMD = new RegExp(String.raw`\bgit` + GIT_OPTS + String.raw`\s+(?:push|checkout\s+(?:-[bB]|--orphan)|switch\s+(?:-[cC]|--create|--force-create)|branch(?!\s+(?:-[dDlarv]|--(?:delete|list|all|remotes|verbose)\b)))\b`, 'i');
// A file the command reads its message or body from: -F <file> or -F<file> (git), --body-file, --input, and a gh api
// field read from a file (`-F body=@pr.md`, `--field body=@pr.md`).
const FILE_FLAGS = /(?:^|\s)(?:(?:-F|--field)[\s=]+[\w.[\]-]+=@|(?:-F|--file|--body-file|--input|--notes-file)[\s=]+|-F(?=[^\s=-]))("[^"]+"|'[^']+'|\S+)/g;
// A file the shell reads into the message: `-m "$(cat msg.txt)"`, `$(< msg.txt)`, `-F - < msg.txt`, `cat msg.txt | git
// commit -F -` and PowerShell's `Get-Content msg.txt | …` (QA-NC-READ). A heredoc (<<) is inline text, already checked.
const SHELL_READS = /(?:^|[\s;&|(`])(?:cat|type|gc|Get-Content)(?:\s+-(?:Path|LiteralPath|Raw|Encoding\s+\S+))*\s+("[^"]+"|'[^']+'|[^\s;&|()<>`]+)|(?<![<\d&])<(?![<(])\s*("[^"]+"|'[^']+'|[^\s;&|()<>`]+)/gi;

// A file path that starts in the home folder (~/x, $HOME/x, ${HOME}/x, $env:USERPROFILE\x), and git's -C <dir>.
const HOME_PREFIX = /^(?:~|\$HOME|\$\{HOME\}|\$env:(?:USERPROFILE|HOME))(?=[\\/]|$)/i;
const SHELL_CD = /(?:^|[;&|\n(])\s*(?:cd|pushd|Set-Location|sl)(?:\s+-(?:Path|LiteralPath))?\s+("[^"]+"|'[^']+'|[^\s;&|()]+)/gi;
const GIT_C = /\bgit(?:\s+(?:-c\s+\S+|--[\w-]+(?:=\S+)?|-[pP]))*\s+-C\s+("[^"]+"|'[^']+'|\S+)/;

// The branches one git branch command (`git <verb> …`, git's own options already dropped) makes or pushes to: the
// new name of checkout -b, switch -c and branch (the last name of branch -m/-c), and a push's destinations. An old
// name or a start point never counts, so renaming away from claude/x or branching from it passes (QA-NC-RENAME).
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
  // push: each refspec's destination (after the colon), or the whole ref when it has none; the remote is no branch.
  const refs = rest.filter((t) => !t.startsWith('-')).slice(1);
  return refs.map((r) => r.replace(/^\+/, '')).filter((r) => !r.startsWith(':')).map((r) => r.slice(r.indexOf(':') + 1));
}

// A chain segment that only searches or shows text: git log/show/diff/shortlog/grep, grep, rg, findstr, Select-String.
const READ_ONLY = new RegExp(String.raw`^\s*(?:git` + GIT_OPTS + String.raw`\s+(?:log|show|diff|shortlog|grep)|grep|egrep|rg|findstr|Select-String|sls)\b`, 'i');

// The command with each quoted argument blanked (filled with _, so a quoted git -C folder stays 1 word) that is only text (a work-hours note, an echo, a script's argument), so a
// write verb named inside one is no write (QA-NAC-QUOTEDNOTE). A quoted string stays when its statement runs text as a
// command (bash -c, ssh, eval, node -e: wait-guard's CODE_RUNNER), when it is double-quoted and holds $( or a
// backtick, or when it sits in a call or list. Without wait-guard.js nothing is blanked.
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

// What the command would put on GitHub with AI credit: '' for nothing, else the reason.
// The command with what only sits in a script as data blanked: a heredoc body written to a file, and the strings of a
// node -e or python -c script that never run. Branch names and write verbs are looked for here; the credit
// lines are still read from the whole command, so a heredoc that a later commit reads as its message stays checked.
function scriptOf(cmd) {
  try { return require('./wait-guard.js').scriptData(cmd); } catch (_) { return cmd; }
}

function denied(command, cwd) {
  const cmd = String(command || '');
  const data = scriptOf(cmd);
  // Every branch command of a chain, not only the first ("git switch -c x && git push origin codex/y", QA-NC1).
  for (const m of data.matchAll(new RegExp(BRANCH_CMD.source, 'gi'))) {
    // git's own options before the verb (-C <dir>, --git-dir <dir>) name folders, never a branch (QA-NC-GITOPT).
    const seg = data.slice(m.index).split(/[;&|\n]/)[0].replace(new RegExp('^git' + GIT_OPTS, 'i'), 'git');
    // A push that deletes (--delete, -d, or an empty source as in ":claude/old") removes the branch, like `git branch -d`
    // (QA-NC2); a new branch named after an AI tool is still denied.
    if (/\spush\b/i.test(seg) && /\s(?:-d|--delete)(?=\s|$)/.test(seg)) continue;
    if (newBranches(seg).some((b) => BRANCH.test(' ' + b))) return 'a branch named after an AI tool';
  }
  // gh pr create --head <tool>/x names the branch too (QA-NC-CLOSE).
  for (const m of data.matchAll(/\bgh\s+pr\s+create\b[^;&|\n]*?\s--head[\s=]+("[^"]+"|'[^']+'|\S+)/gi)) {
    if (BRANCH.test(' ' + m[1].replace(/^["']|["']$/g, ''))) return 'a branch named after an AI tool';
  }
  // git worktree add -b/-B <tool>/x makes the branch as checkout -b does; its path and start point are never the new
  // branch (QA-NC-WT).
  for (const m of data.matchAll(new RegExp(String.raw`\bgit` + GIT_OPTS + String.raw`\s+worktree\s+add\b[^;&|\n]*?\s-[bB]\s+("[^"]+"|'[^']+'|\S+)`, 'gi'))) {
    if (BRANCH.test(' ' + m[1].replace(/^["']|["']$/g, ''))) return 'a branch named after an AI tool';
  }
  // Each gh api call on its own: a -X GET in one never makes another in the chain a read (QA-NC-CLOSE).
  const apiWrite = [...data.matchAll(new RegExp(GH_API.source, 'gi'))].some((m) => !GET_ONLY.test(data.slice(m.index).split(/[;&|\n]/)[0]));
  // The verb is looked for outside quoted text; the credit lines below are still read from the whole command.
  const verbs = verbText(data);
  const writes = GIT_WRITE.test(verbs) || GH_WRITE.test(verbs) || apiWrite;
  if (!writes) return '';
  // The inline text without the chain's read-only searches: `git log --grep <trailer>`, grep, rg or Select-String beside
  // a clean commit only look for the text, they never write it (QA-NAC-READONLY).
  const texts = [cmd.split(/[;\n]|&&|\|\|?/).filter((seg) => !READ_ONLY.test(seg)).join('\n')];
  const unquote = (v) => v.replace(/^["']|["']$/g, '');
  // A home folder the shell expands (~, $HOME, ${HOME}, PowerShell's $env:USERPROFILE), and git -C <dir> as the folder
  // a relative file is read from (QA-NC5).
  const expand = (v) => v.replace(HOME_PREFIX, () => homedir());
  const gitDir = cmd.match(GIT_C);
  const dir = gitDir ? expand(unquote(gitDir[1])) : '';
  const base = !dir ? cwd : isAbsolute(dir) || !cwd ? dir : join(cwd, dir);
  // A `cd` (pushd, Set-Location) earlier in the chain moves the folder a relative file is read from: each folder the
  // chain passes through is tried, so `cd d && git commit -F m.txt` reads d/m.txt (QA-NAC-CDFILE).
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

// The deny text for <why> (denied's result); Codex and Antigravity show the same (tool-guards.js).
function reason(why) {
  return `On GitHub only the owner shows, never an AI tool: this command carries ${why}.\nFix: remove every Co-Authored-By line naming an AI tool, the "🤖 Generated with" footer and any session link (or pick a branch name without an AI tool's name), then run it again.`;
}

// What the hook prints for a PreToolUse input (raw JSON text): the deny line, or '' to let the call run. dispatch.js
// calls it with the Bash and PowerShell guards of one tool call in 1 process.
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
