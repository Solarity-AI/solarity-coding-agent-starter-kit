#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
'use strict';
const ASSIGN = String.raw`(?:(?:\$\{[^}]*\}|\$[\w:]+)(?:\[[^\]]*\]|\.\w+)*\s*|\s)(?:[-+*/%]|\?\?)?=|\breturn\s`;
const PLAIN = new RegExp(String.raw`(?:^|[;|&({]|\bcall\s|` + ASSIGN + String.raw`)\s*(?:(?:&|\.(?=\s))\s*(["']?))?(npm|npx)(?:\.ps1)?\1(?=\s|$|[;|)}>&]|` + '`' + String.raw`\r?\n)`, 'im');

const STRINGS = /@'[\s\S]*?\n'@|@"[\s\S]*?\n"@|'(?:[^']|'')*'|"(?:`[\s\S]|[^"`])*"|<#[\s\S]*?#>|(?<![^\s;|&({])#[^\n]*/g;
const blank = (s) => s.replace(/[^\n]/g, ' ');
const NESTED = String.raw`(?:pwsh|powershell)(?:\.exe)?(?:\s+-(?!c\b|command\b)\w+)*\s+-(?:c|command)`;
const RUNS_TEXT = new RegExp(String.raw`(?:^|[\s;|&({])(?:(?:iex|Invoke-Expression)(?:\s+-Command)?\s*(?:\(\s*)?|` + NESTED + String.raw`\s*)$`, 'i');
const NESTED_UNQUOTED = new RegExp(String.raw`(^|[\s;|&({])` + NESTED + String.raw`\s+`, 'gi');
const START_VALUE = String.raw`(?:ArgumentList|Args|WorkingDirectory|Verb|WindowStyle|RedirectStandard(?:Input|Output|Error)|Credential|Environment)\b`;
const START = new RegExp(String.raw`(?:^|[;|&({]|` + ASSIGN + String.raw`)\s*(?:Start-Process|start|saps)(?:\s+-(?:` + START_VALUE + String.raw`\s+[^\s;|&)}]+|(?!FilePath\b|` + START_VALUE + String.raw`)\w+))*\s+(?:-FilePath\s+)?(["']?)(npm|npx)(?:\.ps1)?\1(?=\s|$|[;|)}])`, 'im');
function code(command) {
  return command.replace(STRINGS, (s, at, all) => {
    if (/^["'](npm|npx)(\.ps1)?["']$/i.test(s)) return s;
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
