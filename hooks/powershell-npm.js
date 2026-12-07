#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// PreToolUse hook on the PowerShell tool: blocks plain npm and npx, which fail there on Windows (the npm.ps1 shims
// stop on the script policy). npm.cmd and npx.cmd, or the Bash tool, work. Anything else passes untouched.
'use strict';
// npm or npx as a command word: at the start, after a separator (; | & ( {) or the call operator &, not followed by
// .cmd and not part of a longer name (pnpm, npm-run-all) or a path or argument (./npm, --npm).
// A backtick at the end of a line continues the command on the next (`npm` + "`" + new line + `test`).
// An assignment runs its right side too: to a variable ($v, ${v}, $env:X) or an element or member of one ($a[0],
// $o.p), with any operator (=, +=, ??=), or a hashtable value (@{a = npm}); so does return (QA-PN-ASSIGN). An argument
// such as key=npm stays a word.
// Dot-sourcing (. npm, QA-PN2) runs the shim like the call operator does.
// A quoted name runs only after the call operator (& "npm"); anywhere else ($t = 'npm', ('npx')) it is a string.
// A redirect or && right after the name (npm>out.txt, npm&&x) ends the command word too (QA-PN4).
const ASSIGN = String.raw`(?:(?:\$\{[^}]*\}|\$[\w:]+)(?:\[[^\]]*\]|\.\w+)*\s*|\s)(?:[-+*/%]|\?\?)?=|\breturn\s`;
const PLAIN = new RegExp(String.raw`(?:^|[;|&({]|\bcall\s|` + ASSIGN + String.raw`)\s*(?:(?:&|\.(?=\s))\s*(["']?))?(npm|npx)(?:\.ps1)?\1(?=\s|$|[;|)}>&]|` + '`' + String.raw`\r?\n)`, 'im');

// Text in quotes, here-strings and comments is data (a commit message, a search pattern, a note), not a command, so it
// is blanked before matching: single-quoted text and comments wholly, double-quoted text except its $
// subexpressions, which PowerShell runs (nested parentheses included). A quoted name on its own (& "npm") is the
// command itself and stays. A comment is `<# … #>`, or `#` to the end of the line at the start of a token.
const STRINGS = /@'[\s\S]*?\n'@|@"[\s\S]*?\n"@|'(?:[^']|'')*'|"(?:`[\s\S]|[^"`])*"|<#[\s\S]*?#>|(?<![^\s;|&({])#[^\n]*/g;
const blank = (s) => s.replace(/[^\n]/g, ' ');
// A quoted argument to Invoke-Expression (iex) is a command it runs, never data: iex 'npm test' runs the shim.
// A nested PowerShell (pwsh or powershell with -Command or -c) runs its command text under the same script policy,
// quoted or not (QA-PN-NESTED). iex ("npm test") runs its text the same as iex "npm test" (QA-PN-IEXPAREN).
const NESTED = String.raw`(?:pwsh|powershell)(?:\.exe)?(?:\s+-(?!c\b|command\b)\w+)*\s+-(?:c|command)`;
const RUNS_TEXT = new RegExp(String.raw`(?:^|[\s;|&({])(?:(?:iex|Invoke-Expression)(?:\s+-Command)?\s*(?:\(\s*)?|` + NESTED + String.raw`\s*)$`, 'i');
const NESTED_UNQUOTED = new RegExp(String.raw`(^|[\s;|&({])` + NESTED + String.raw`\s+`, 'gi');
// Start-Process npm finds the extensionless npm shell script and fails ("%1 is not a valid Win32 application").
// A parameter that takes a value (-WorkingDirectory C:/x) may come before the positional program (QA-PN-STARTVAL).
const START_VALUE = String.raw`(?:ArgumentList|Args|WorkingDirectory|Verb|WindowStyle|RedirectStandard(?:Input|Output|Error)|Credential|Environment)\b`;
const START = new RegExp(String.raw`(?:^|[;|&({]|` + ASSIGN + String.raw`)\s*(?:Start-Process|start|saps)(?:\s+-(?:` + START_VALUE + String.raw`\s+[^\s;|&)}]+|(?!FilePath\b|` + START_VALUE + String.raw`)\w+))*\s+(?:-FilePath\s+)?(["']?)(npm|npx)(?:\.ps1)?\1(?=\s|$|[;|)}])`, 'im');
function code(command) {
  return command.replace(STRINGS, (s, at, all) => {
    if (/^["'](npm|npx)(\.ps1)?["']$/i.test(s)) return s;
    // Its text, quote marks blanked, is matched as code (; keeps it a statement of its own).
    if (/^['"]/.test(s) && RUNS_TEXT.test(all.slice(0, at))) return ';' + code(s.slice(1, -1)) + ' ';
    if (s[0] !== '"' && !s.startsWith('@"')) return blank(s);
    const out = blank(s).split('');
    for (let at = s.indexOf('$('); at >= 0; at = s.indexOf('$(', at + 1)) {
      let depth = 0;
      for (let i = at + 1; i < s.length; i++) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')' && --depth === 0) { for (let k = at + 1; k <= i; k++) out[k] = s[k]; break; }
      }
    }
    return out.join('');
  });
}

function blocked(command) {
  const text = code(String(command || '')).replace(NESTED_UNQUOTED, '$1; ');
  const m = PLAIN.exec(text) || START.exec(text);
  return m ? m[2] : '';
}

// The deny text for plain <tool> (blocked's result); it ends with 1 line naming its exact fix. Codex and
// Antigravity show the same (tool-guards.js).
function reason(tool) {
  return `Plain ${tool} fails in PowerShell on Windows (its .ps1 shim does not run there).\nFix: run it with the Bash tool, or as ${tool}.cmd here.`;
}

if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (input += c));
  process.stdin.on('end', () => {
    let data = {};
    try { data = JSON.parse(input || '{}'); } catch (_) { process.exit(0); }
    if (!data || typeof data !== 'object') data = {};
    if (data.tool_name && data.tool_name !== 'PowerShell') process.exit(0);
    const tool = blocked(data.tool_input && data.tool_input.command);
    if (tool) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: reason(tool) } }) + '\n');
    }
    process.exit(0);
  });
}
module.exports = { blocked, reason };
