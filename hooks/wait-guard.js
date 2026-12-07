#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
'use strict';
const LIMIT = 60;
const LIST_GUESS = 10;

const blank = (s) => s.replace(/[^\n]/g, ' ');
const QUOTED = String.raw`("(?:\\.|[^"\\])*"|'[^']*')`;
const MESSAGE = new RegExp(String.raw`(--?(?:m|message|body|title|subject|notes)\s*=?\s*)` + QUOTED, 'g');
const TEXT_ARG = new RegExp(String.raw`\b(?:grep|egrep|rg|Select-String|echo|printf|Write-Host|Write-Output|sed|g?awk)\b(?:[^\n;|&'"]|"(?:\\.|[^"\\])*"|'[^']*')*`, 'gi');
const QUOTED_ARG = new RegExp(QUOTED, 'g');
const textArgs = (m) => m.replace(QUOTED_ARG, (q) => (q[0] === '"' && /\$\(|`/.test(q) ? q : q[0] + blank(q.slice(1, -1)) + q[q.length - 1]));
const GREP_WORD = /(\b(?:grep|egrep|rg|Select-String)\b(?:\s+-\S+)*\s+)([^\s'";|&<>]+)/gi;
const INTERPRETER = /(?:^|[\s/\\])(?:python[\d.]*|py|node|bash|sh|zsh|pwsh|powershell)(?:\.exe)?(?:\s|$)/i;
const NODE = /(?:^|[\s/\\])node(?:\.exe)?(?:\s|$)/i;
const NODE_TOKEN = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|(^|[ \t;])\/\/.*$|(^|[=(,:[!&|?{};+\-*%<>~^][ \t]*|\breturn[ \t]+)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[dgimsuyv]*/gm;
const CHILD_CALL = /\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync)\s*$/;
const PY_CHILD_CALL = /\b(?:run|call|check_call|check_output|getoutput|getstatusoutput|Popen|system|popen)\s*$/;
function inChildCall(src, at, runner = CHILD_CALL) {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    const ch = src[i];
    if (ch === ')') depth++;
    else if (ch === '(' && depth-- === 0) {
      if (runner.test(src.slice(Math.max(0, i - 40), i))) return true;
      depth = 0;
    }
  }
  return false;
}
const LIST_ITEM = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const argv = (q, words) => q + words.map((w) => (/\s/.test(w) ? (q === "'" ? `"${w}"` : `'${w}'`) : w)).join(' ') + q;
const NODE_ARGV = /\b((?:execFile|execFileSync|spawn|spawnSync)\s*\(\s*)(['"`])((?:\\.|(?!\2)[^\\\n])*)\2\s*,\s*\[([^\]]*)\]/g;
const nodeArgv = (src) => src.replace(NODE_ARGV, (m, head, q, cmd, list) =>
  head + argv(q, [cmd, ...[...list.matchAll(LIST_ITEM)].map((x) => x[2])]));
const PY_ARGV = /\b((?:run|call|check_call|check_output|Popen)\s*\(\s*)\[([^\]]*)\]/g;
const pyArgv = (src) => src.replace(PY_ARGV, (m, head, list) => {
  const items = [...list.matchAll(LIST_ITEM)];
  return items.length ? head + argv(items[0][1], items.map((x) => x[2])) : m;
});
const nodeCode = (raw) => {
  const src = nodeArgv(raw);
  return src.replace(NODE_TOKEN, (c, lead, before, at) => {
    if (/^['"`]/.test(c)) return inChildCall(src, at) ? c : c[0] + blank(c.slice(1, -1)) + c[c.length - 1];
    if (before !== undefined) {
      const end = c.lastIndexOf('/');
      return before + '/' + blank(c.slice(before.length + 1, end)) + c.slice(end);
    }
    return lead === undefined ? blank(c) : lead + blank(c.slice(lead.length));
  });
};
const NODE_EVAL = new RegExp(String.raw`((?:^|[\s/\\])node(?:\.exe)?\s(?:[^\n;|&]*?\s)?(?:-e|-p|--eval|--print)\s+)` + QUOTED, 'gi');
const PYTHON = /(?:^|[\s/\\])(?:python[\d.]*|py)(?:\.exe)?(?:\s|$)/i;
const PY_TOKEN = /'''[\s\S]*?'''|"""[\s\S]*?"""|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|#.*$/gm;
const pythonCode = (raw) => {
  const src = pyArgv(raw);
  return src.replace(PY_TOKEN, (c, at) => {
    if (c[0] === '#') return blank(c);
    const q = /^('''|""")/.test(c) ? 3 : 1;
    return inChildCall(src, at, PY_CHILD_CALL) ? c : c.slice(0, q) + blank(c.slice(q, -q)) + c.slice(-q);
  });
};
const shellScript = (q, read) => (q[0] !== '"' ? q[0] + read(q.slice(1, -1)) + q[q.length - 1]
  : '"' + read(q.slice(1, -1).replace(/\\([\\"])/g, '$1')).replace(/[\\"]/g, '\\$&') + '"');
const PY_EVAL = new RegExp(String.raw`((?:^|[\s/\\])(?:python[\d.]*|py)(?:\.exe)?\s(?:[^\n;|&]*?\s)?-c\s+)` + QUOTED, 'gi');
function scriptData(command) {
  let s = String(command || '');
  s = s.replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\s*(?=\n|$)/g, (m, tag, at, all) => {
    const header = m.slice(0, m.indexOf('\n'));
    const before = all.slice(0, at).split(/[\n;|&]/).pop();
    const tail = /(?<!\|)\|(?!\|)/.test(header) ? ' ' + header.split('|').pop() : '';
    const runner = INTERPRETER.test(before) ? before : INTERPRETER.test(tail) ? tail : '';
    if (!runner) return m.replace(/\n[\s\S]*$/, blank);
    const nl = m.indexOf('\n');
    if (PYTHON.test(runner)) return m.slice(0, nl) + pythonCode(m.slice(nl));
    if (!NODE.test(runner)) return m;
    return m.slice(0, nl) + nodeCode(m.slice(nl));
  });
  s = s.replace(NODE_EVAL, (m, head, q) => head + shellScript(q, nodeCode));
  s = s.replace(PY_EVAL, (m, head, q) => head + shellScript(q, pythonCode));
  return s;
}
function code(command) {
  let s = scriptData(command);
  s = s.replace(/@'[\s\S]*?\n'@|@"[\s\S]*?\n"@/g, blank);
  s = comments(s);
  s = detached(s);
  s = s.replace(MESSAGE, (m, flag, val) => flag + blank(val));
  s = s.replace(TEXT_ARG, textArgs);
  s = s.replace(GREP_WORD, (m, head, val) => head + blank(val));
  s = quotedText(s);
  if (!/\bWait-Job\b|\bReceive-Job\b[^;\n|]*\s-Wait\b/i.test(s)) s = s.replace(/\bStart-(?:Thread)?Job\b[^{;\n|]*\{[^{}]*\}/gi, blank);
  s = s.replace(START_PROCESS, (m) => (/\s-Wait\b/i.test(m) ? m : blank(m)));
  return s;
}
const CODE_RUNNER = /(?:^|[\s/\\(])(?:ssh|eval|wsl|watch|tmux|screen|iex|Invoke-Expression)(?:\.exe)?(?=[\s"']|$)|(?:^|[\s/\\(])(?:python[\d.]*|py|node(?:js)?|bash|sh|zsh|dash|ksh|fish|pwsh|powershell|cmd|perl|ruby|php|deno|bun|su|osascript|lua|busybox)(?:\.exe)?\s(?:[^\n]*?\s)?(?:-[a-z]*c|-e|-p|--eval|--print|-Command|-EncodedCommand|\/c|\/k)(?=[\s"']|$)/i;
const QUOTED_ANY = new RegExp(QUOTED, 'g');
const MWG_NOTE = /merge-when-green(?!(?:\.mjs)?$)/i;
const LOOP_WORD = /\b(?:while|until)\b/i;
function quotedText(s) {
  return s.replace(QUOTED_ANY, (m, val, at, all) => {
    if (!SLEEP_WORD.test(m) && !/\bsleep\(/i.test(m) && !MWG_NOTE.test(m.slice(1, -1)) && !LOOP_WORD.test(m) && !FOLLOW.test(m) && !CI_WATCH.test(m)) return m;
    if (m[0] === '"' && /\$\(|`/.test(m)) return m;
    if (/[(,[]\s*$/.test(all.slice(0, at))) return m;
    const statement = all.slice(0, at).split(/[;\n|&]/).pop();
    return CODE_RUNNER.test(statement) ? m : m[0] + blank(m.slice(1, -1)) + m[m.length - 1];
  });
}
const STDOUT_TO = /(?:^|[\s;(])1?>>?\s*(?!&)\S|&>/;
const STDERR_TO = /(?:^|\s)2>>?\s*\S|&>/;
const WAITS_AFTER = /^(?:[\s\S]*?(?:[;&|\n(]))?\s*wait(?![-.\w])/;
function comments(s) {
  let out = '';
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && quote === '"' && i + 1 < s.length) out += s[++i];
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; out += ch; continue; }
    if (ch === '#' && (i === 0 || /[\s;]/.test(s[i - 1]))) {
      const end = s.indexOf('\n', i);
      const stop = end < 0 ? s.length : end;
      out += blank(s.slice(i, stop));
      i = stop - 1;
      continue;
    }
    out += ch;
  }
  return out;
}
function detached(s) {
  let start = 0;
  let quote = '';
  let out = s;
  const outer = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === '\\' && quote === '"') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') { outer.push(start); start = i + 1; continue; }
    if (ch === ')') { if (outer.length) start = outer.pop(); continue; }
    if (ch === ';' || ch === '\n') { start = i + 1; continue; }
    if (ch !== '&' || '&><|'.includes(s[i - 1] || ' ') || '&>'.includes(s[i + 1] || ' ')) continue;
    let seg = s.slice(start, i).replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""');
    while (/\([^()]*\)/.test(seg)) seg = seg.replace(/\([^()]*\)/g, '_');
    if (STDOUT_TO.test(seg) && STDERR_TO.test(seg) && !WAITS_AFTER.test(s.slice(i + 1))) {
      out = out.slice(0, start) + blank(s.slice(start, i)) + out.slice(i);
    }
    start = i + 1;
  }
  return out;
}
const START_PROCESS = new RegExp(String.raw`\bStart-Process\b(?:${QUOTED}|[^;\n|'"])*`, 'gi');

const NUM = String.raw`(?:0x[0-9a-f]+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)`;
const SLEEP_ARG = String.raw`["']?${NUM}[smhd]?["']?(?![<>])`;
const BARE_TIMEOUT = String.raw`(?=\d+(?:\s+\/nobreak)?\s*(?:$|[;&|>\n]))`;
const PRINTED = String.raw`(?<!\b(?:echo|printf|Write-Host|Write-Output)\b[^;\n|&(\x60]*)`;
const SLEEPS = new RegExp(String.raw`${PRINTED}\b(?:Start-Sleep\s+(?:-s[a-z]*(?:\s+|:\s*))?|Sleep\s+-s[a-z]*(?:\s+|:\s*))["']?(${NUM})(?![\w.])|${PRINTED}\b(?:Start-)?Sleep\s+-m[a-z]*(?:\s+|:\s*)["']?(${NUM})(?![\w.])|${PRINTED}\bsleep\s+(${SLEEP_ARG}(?:[ \t]+${SLEEP_ARG})*)(?![\w.])|(?<![-.\w])timeout(?:\.exe)?\s+(?:\/t\s+|${BARE_TIMEOUT})(\d+)`, 'gi');
const ONE_NUM = String.raw`\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?`;
const SCRIPT_NUM = String.raw`(${ONE_NUM}(?:\s*\*\s*${ONE_NUM})*)`;
const PY_SLEEP = new RegExp(String.raw`(?<![\w.:])(?:time\.|asyncio\.)?sleep\(\s*${SCRIPT_NUM}\s*\)`, 'g');
const SET_TIMEOUT = new RegExp(String.raw`\bsetTimeout\([^\n]*?,\s*${SCRIPT_NUM}\s*\)`, 'g');
const scriptNumber = (n) => n.split('*').reduce((p, f) => p * Number(f.trim().replace(/_/g, '')), 1);
const UNIT = { '': 1, s: 1, m: 60, h: 3600, d: 86400 };
const DURATION = /\bStart-Sleep\s+-d[a-z]*(?:\s+|:\s*)([^;\n|&]+)/gi;
const TIMESPAN_UNIT = { d: 86400, h: 3600, mi: 60, s: 1, mil: 0.001, ms: 0.001 };
function durationSeconds(arg) {
  let m = /^\s*["']?(?:(\d+)\.)?(\d+):(\d+)(?::(\d+(?:\.\d+)?))?/.exec(arg);
  if (m) return Number(m[1] || 0) * 86400 + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4] || 0);
  let total = 0;
  for (const p of arg.matchAll(/-(mil|ms|mi|d|h|s)[a-z]*(?:\s+|:\s*)(\d+(?:\.\d+)?)/gi)) total += Number(p[2]) * TIMESPAN_UNIT[p[1].toLowerCase()];
  for (const p of arg.matchAll(/::From(Day|Hour|Minute|Second|Millisecond)s\(\s*(\d+(?:\.\d+)?)/gi)) {
    total += Number(p[2]) * { day: 86400, hour: 3600, minute: 60, second: 1, millisecond: 0.001 }[p[1].toLowerCase()];
  }
  return total;
}
const PING = /(?<![-./\w])ping(?:\.exe)?\b[^;\n|&>]*?\s-[nc]\s+(\d+)/gi;
const THREAD_SLEEP = /\[(?:System\.)?Threading\.Thread\]::Sleep\(\s*(?:(\d+)|(\[TimeSpan\]::From\w+\(\s*\d+(?:\.\d+)?))/gi;
const CMD_WAIT = new RegExp(String.raw`${PRINTED}(?<![-./\w])(?:choice|waitfor)(?:\.exe)?(?![-.\w])[^;\n|&>]*?\s\/t[:\s]\s*(\d+)`, 'gi');
const WAIT_EVENT = /\bWait-Event\b[^;\n|]*?-T[a-z]*(?:\s+|:\s*)(\d+)/gi;
const SEGMENT_CAP = /(?<![-./\w])timeout\s+(?:(?:-[ks]\s+\S+|--(?:kill-after|signal)\s+\S+|--?[\w-]+(?:=\S+)?)\s+)*(\d+(?:\.\d+)?)([smh]?)\s+(?![/\d<>])((?:"(?:\\.|[^"\\])*"|'[^']*'|[^;\n&|'"])+)/gi;
const uncapped = (text) => text.replace(SEGMENT_CAP, (all, n, unit) => {
  const cap = Number(n) * UNIT[unit.toLowerCase()];
  return cap > 0 && cap <= LIMIT ? ' ' : all;
});
function sleepSeconds(text) {
  let total = 0;
  text = text.replace(SEGMENT_CAP, (all, n, unit, rest) => {
    const cap = Number(n) * UNIT[unit.toLowerCase()];
    if (!(cap > 0)) return all;
    total += Math.min(cap, sleepSeconds(rest));
    return ' ';
  });
  let side = 0;
  text = text.replace(new RegExp(String.raw`(?<![-./\w])sleep\s+["']?(${NUM})([smhd]?)["']?\s*&(?![&>])`, 'gi'), (all, n, unit) => {
    side = Math.max(side, Number(n) * UNIT[unit.toLowerCase()]);
    return ' ';
  });
  total += side;
  for (const m of text.matchAll(PY_SLEEP)) total += scriptNumber(m[1]);
  for (const m of text.matchAll(SET_TIMEOUT)) total += scriptNumber(m[1]) / 1000;
  for (const m of text.matchAll(SLEEPS)) {
    if (m[1] !== undefined) total += Number(m[1]);
    else if (m[2] !== undefined) total += Number(m[2]) / 1000;
    else if (m[3] !== undefined) {
      for (const a of m[3].matchAll(new RegExp(String.raw`(${NUM})([smhd]?)`, 'gi'))) total += Number(a[1]) * UNIT[a[2].toLowerCase()];
    } else if (m[4] !== undefined) total += Number(m[4]);
  }
  for (const m of text.matchAll(DURATION)) total += durationSeconds(m[1]);
  for (const m of text.matchAll(PING)) total += Math.max(0, Number(m[1]) - 1);
  for (const m of text.matchAll(THREAD_SLEEP)) total += m[1] !== undefined ? Number(m[1]) / 1000 : durationSeconds(m[2]);
  for (const m of text.matchAll(WAIT_EVENT)) total += Number(m[1]);
  for (const m of text.matchAll(CMD_WAIT)) total += Number(m[1]);
  if (/\bsleep\s+["']?inf(?:inity)?\b/i.test(text)) return Infinity;
  return total + arithmeticSleeps(text);
}
function arithmeticSleeps(text) {
  let total = 0;
  for (const m of text.matchAll(/\bsleep\s+["']?\$\(\(([\d\s*+-]+)\)\)/gi)) {
    for (const term of m[1].replace(/\s+/g, '').replace(/-/g, '+-').split('+')) {
      if (term) total += term.split('*').reduce((p, f) => p * Number(f), 1);
    }
  }
  return Math.max(0, total);
}

const OPEN_LOOP = /(?<![-./])\buntil\b[\s\S]*?\bdo\b|(?<![-./])\bwhile\b(?!\s+(?:IFS=\S*\s+)?read\b)[\s\S]*?(?:\bdo\b|\{)|\bdo\s*\{[\s\S]*\}\s*(?:until|while)\b|\bfor\s*\(\(?[^;()]*;\s*;[^()]*\)\)?|\bwhile\s+(?:True|1)\s*:/i;
const ANY_LOOP = new RegExp(OPEN_LOOP.source + String.raw`|\bwhile\s+(?:IFS=\S*\s+)?read\b|\bfor\s+\w+\s+in\b|\bfor\s*\(|\bforeach\s*\(|ForEach-Object|\|\s*%\s*\{|\bfor\s+\/l\b|\|\s*xargs\b`, 'i');
const FOR_L = /\bfor\s+\/l\s+%%?\w\s+in\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/i;
const FOR_IN = /\bfor\s+\w+\s+in\s+([^;\n]*)(?:;|\n)\s*do\b/;

function iterations(text) {
  if (OPEN_LOOP.test(text)) return Infinity;
  let m = /\bseq\s+(?:(\d+)\s+(?:(\d+)\s+)?)?(\d+)\b/.exec(text);
  if (m) {
    const first = m[1] ? Number(m[1]) : 1;
    const step = m[2] ? Number(m[2]) : 1;
    return step > 0 ? Math.max(0, Math.floor((Number(m[3]) - first) / step) + 1) : Infinity;
  }
  m = FOR_L.exec(text);
  if (m) {
    const [start, step, end] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!step) return Infinity;
    return Math.max(0, Math.floor((end - start) / step) + 1);
  }
  m = FOR_IN.exec(text);
  if (m && !/[$`*?]/.test(m[1])) return forInRuns(text);
  m = /\{(\d+)\.\.(\d+)\}/.exec(text);
  if (m) return Math.abs(Number(m[2]) - Number(m[1])) + 1;
  m = /\bfor\s*\(\s*\$\w+\s*=\s*(\d+)\s*;\s*\$\w+\s*-l([te])\s*(\d+)/i.exec(text);
  if (m) return Number(m[3]) - Number(m[1]) + (m[2].toLowerCase() === 'e' ? 1 : 0);
  m = /\bfor\s*\(\s*\$\w+\s*=\s*(\d+)\s*;\s*\$\w+\s*-g([te])\s*(\d+)/i.exec(text);
  if (m) return Math.max(0, Number(m[1]) - Number(m[3]) + (m[2].toLowerCase() === 'e' ? 1 : 0));
  m = /\bfor\s*\(\(?\s*(?:let|var|const|int)?\s*\w+\s*=\s*(\d+)\s*;\s*\w+\s*([<>]=?)\s*(\d+)\s*;/.exec(text);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[3])];
    return Math.max(0, (m[2][0] === '<' ? b - a : a - b) + (m[2].length === 2 ? 1 : 0));
  }
  m = /\bfor\s+\w+\s+in\s+range\(\s*(\d+)\s*(?:,\s*(\d+)\s*(?:,\s*(\d+)\s*)?)?\)/.exec(text);
  if (m) {
    const [a, b, step] = m[2] === undefined ? [0, Number(m[1]), 1] : [Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : 1];
    return step > 0 ? Math.max(0, Math.ceil((b - a) / step)) : Infinity;
  }
  m = /\b(\d+)\.\.(\d+)\s*\||\bin\s+(\d+)\.\.(\d+)\s*\)/i.exec(text);
  if (m) return Math.abs(Number(m[2] ?? m[4]) - Number(m[1] ?? m[3])) + 1;
  return LIST_GUESS;
}

const listRuns = (list) => list.trim().split(/\s+/).reduce((n, w) =>
  n + [...w.matchAll(/\{(\d+)\.\.(\d+)\}/g)].reduce((p, r) => p * (Math.abs(Number(r[2]) - Number(r[1])) + 1), 1), 0);

function forInRuns(text) {
  const open = [];
  let most = 0;
  for (const t of text.matchAll(new RegExp(FOR_IN.source + String.raw`|\bdone\b`, 'g'))) {
    if (t[1] === undefined) { open.pop(); continue; }
    open.push(/[$`*?]/.test(t[1]) ? 1 : listRuns(t[1]));
    most = Math.max(most, open.reduce((p, c) => p * c, 1));
  }
  return most;
}

const CI_WATCH = /\bgh\s+(?:pr\s+checks\b[^\n;|&]*--watch|run\s+watch)\b/;
const CI_POLL = /\bgh\s+(?:pr\s+(?:checks|view|status)|run\s+(?:list|view)|api\s+\S*(?:check-runs|check-suites|actions\/runs|\/pulls\/\d+|\/status))\b/;

const RUN_STRING = String.raw`(?:\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync|run|call|check_call|check_output|getoutput|Popen|system|popen)\s*\(\s*|\b(?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?\s+(?:-\S+\s+)*-c\s+|\bssh\s+(?:[^\s;&|"'` + '`' + String.raw`]+\s+)+|\beval\s+)["'` + '`' + String.raw`]`;
const RUN_AT = String.raw`(?:^|[;&|(\n{]|&&|\|\||` + RUN_STRING + String.raw`)\s*`;
const RUNNER = String.raw`(?:(?:bash|sh|zsh|node|python3?|pwsh|powershell)(?:\s+-\S+)*\s+|&\s*|\.\s+)?["']?(?:[^\s"';&|=]*[/\\])?`;
const WAIT_SCRIPT = new RegExp(RUN_AT + RUNNER + String.raw`(?![\w.-]*wait-guard\.)(?:[\w.]*[-_])?(?:wait|\w*watch|merge-green)[\w.-]*\.(?:sh|bash|ps1|py|mjs|cjs|js)\b`, 'i');
const WATCH_CMD = new RegExp(String.raw`(?:${RUN_AT}|\bssh\s+(?:-\S+\s+)*\S+\s+)["']?watch\s+\S`, 'i');
const FOLLOW = /(?<![-./\w])(?:tail|journalctl|(?:docker|podman|kubectl|oc)\b(?:\s+compose)?\s+logs)\b[^;\n|&]*\s(?:-[a-zA-Z]*[fF][a-zA-Z]*|--follow\b)|\b(?:Get-Content|gc|cat|type)\b[^;\n|&]*\s-Wait\b/i;
const SET_INTERVAL = /\bsetInterval\(/;
const INTERVAL_END = /\bclearInterval\(|\bprocess\.exit\(|\.unref\(\)/;
const WAIT_PROCESS = /\bWait-Process\b([^;\n|&]*)/i;
function waitsOnProcess(text) {
  const m = WAIT_PROCESS.exec(text);
  if (!m) return false;
  const t = /\s-t[a-z]*(?:\s+|:\s*)(\d+)/i.exec(m[1]);
  return !t || Number(t[1]) > LIMIT;
}
const MERGE_WHEN_GREEN = new RegExp(RUN_AT + String.raw`(?:\w+=(?:"[^"]*"|'[^']*'|\$\([^)]*\)|[^\s;&|]*)\s+)*(?:timeout\s+(?:-\S+\s+)*\S+\s+)?` + RUNNER + String.raw`merge-when-green(?:\.mjs)?\b(?![\\|)])`, 'gi');
const SYNTAX_CHECK = /\bnode(?:\s+-\S+)*\s+(?:-c|--check)\s/i;
const MERGE_WHEN_GREEN_VAR = /(?:^|[\s;&|(])(\w+)=["']?[^\s"';&|]*merge-when-green(?:\.mjs)?\b/gi;
const runsVar = (text, name) => new RegExp(RUN_AT + String.raw`(?:(?:node|bash|sh|pwsh|powershell)(?:\s+-\S+)*\s+|&\s*)?["']?\$\{?` + name + String.raw`\}?(?!\w)`).test(text);
const HELP_ARG = /^[^\n;&|]*?(?:^|\s)(?:--help|-h)(?=\s|$|[;&|"'`)])/;
const helpOnly = (text, m) => HELP_ARG.test(text.slice(m.index + m[0].length));
const runsMergeWhenGreen = (text) => [...text.matchAll(MERGE_WHEN_GREEN)].some((m) => !SYNTAX_CHECK.test(m[0]) && !helpOnly(text, m)) ||
  [...text.matchAll(MERGE_WHEN_GREEN_VAR)].some((m) => runsVar(text, m[1]));
const AI_SHIP = new RegExp(RUN_AT + String.raw`(?:\w+=(?:"[^"]*"|'[^']*'|\$\([^)]*\)|[^\s;&|]*)\s+)*` + RUNNER + String.raw`ai-ship(?:\.mjs)?\b(?![\\|)])`, 'gi');
const SHIP_MS = 60 * 60000;
const TOOL_MAX_MS = 120 * 60000;
function backgroundNeed(command) {
  const text = code(command);
  const ship = [...text.matchAll(AI_SHIP)].some((m) => !SYNTAX_CHECK.test(m[0])) ? SHIP_MS : 0;
  let need = ship;
  let over = 0;
  if (runsMergeWhenGreen(text)) {
    const m = /merge-when-green(?:\.mjs)?\b[^;&|\n]*?--max-min[=\s]+(\d+(?:\.\d+)?)/i.exec(text);
    need += (m ? Number(m[1]) : 120) * 60000;
    if (m && need > TOOL_MAX_MS) over = Math.floor((TOOL_MAX_MS - ship) / 60000);
  }
  return { need: Math.min(need, TOOL_MAX_MS), over };
}

function capSeconds(text) {
  const m = /^\s*(?:cd\s+(?:"[^"]*"|\S+)\s*(?:&&|;)\s*)?timeout\s+(?:(?:-[ks]\s+\S+|--(?:kill-after|signal)\s+\S+|--?[\w-]+(?:=\S+)?)\s+)*(\d+(?:\.\d+)?)([smh]?)\s+([\s\S]*)$/.exec(text);
  if (!m) return Infinity;
  const rest = m[3].replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""');
  if (/;|&&|\|\||\n\s*\S|(?<![>&<])&(?![&>])\s*\S/.test(rest)) return Infinity;
  const s = Number(m[1]) * UNIT[m[2] || ''];
  return s > 0 ? s : Infinity;
}

const CI_READ_ARGS = new RegExp(CI_POLL.source + String.raw`(?:[^\n;|&)]|(?<=>)&)*`, 'g');
const LOG_READ = /(?:^|\s)--log(?:-failed)?(?=\s|=|$)/;
function ciReads(text) {
  return [...code(text).matchAll(CI_READ_ARGS)]
    .map((m) => m[0].replace(/\s*(?:\d*|&)>>?(?:&\d+|\s*\S+)/g, ' ').replace(/\s+/g, ' ').trim().replace(/["']+$/, '').trim())
    .filter((key) => !LOG_READ.test(key));
}

const SLEEP_WORD = new RegExp(String.raw`(?<![-./\w])(?:Start-)?Sleep\b(?![-./])(?![ \t]*(?:$|[;&|)]))|(?<![-.\w])timeout(?:\.exe)?\s+(?:\/t\b|${BARE_TIMEOUT})|::Sleep\(|\bWait-Event\b`, 'im');

function loopSleep(text) {
  let capped = 0;
  const rest = text.replace(SEGMENT_CAP, (all, n, unit, cmd) => {
    const cap = Number(n) * UNIT[unit.toLowerCase()];
    if (!(cap > 0)) return all;
    capped += Math.min(cap, loopSleep(cmd));
    return ' ';
  });
  if (capped) return capped + loopSleep(rest);
  const loop = ANY_LOOP.exec(text);
  if (!loop) return sleepSeconds(text);
  const ends = [...text.slice(loop.index).matchAll(/(?<![-./\w])done\b/g)];
  const end = ends.length ? loop.index + ends[ends.length - 1].index + 4 : text.length;
  const once = sleepSeconds(text.slice(0, loop.index)) + sleepSeconds(text.slice(end));
  const inside = sleepSeconds(text.slice(loop.index, end));
  return inside ? once + inside * iterations(text) : once;
}

function waitIn(command, background) {
  if (background) return '';
  const text = code(command);
  if (runsMergeWhenGreen(text)) return 'merge-when-green.mjs waits for CI by design';
  if (CI_POLL.test(text) && SLEEP_WORD.test(text)) return 'a sleep beside a CI read';
  const cap = capSeconds(text);
  if (cap <= LIMIT) return '';
  const free = uncapped(text);
  if (WAIT_SCRIPT.test(free)) return 'a wait script (its name says wait or watch; its loop is hidden from this guard)';
  if (CI_WATCH.test(free)) return 'a CI watch (gh pr checks --watch or gh run watch)';
  if (WATCH_CMD.test(free)) return 'a watch command (it reruns until stopped)';
  if (FOLLOW.test(free)) return 'a file or log follow (tail -f, logs -f, journalctl -f or Get-Content -Wait runs until stopped)';
  if (waitsOnProcess(text)) return 'Wait-Process with no -Timeout of 60 s or less';
  if (SET_INTERVAL.test(text) && !INTERVAL_END.test(text)) return 'a setInterval that is never cleared (it runs until stopped)';
  const capped = Number.isFinite(cap) ? `, capped at ${Math.round(cap)} s by its timeout` : '';
  if (OPEN_LOOP.test(free) && CI_POLL.test(free)) return capped ? `a loop that polls CI${capped}` : 'an open-ended loop that polls CI';
  if (OPEN_LOOP.test(free) && SLEEP_WORD.test(free)) return capped ? `a loop that sleeps${capped}` : 'an open-ended loop that sleeps';
  if (!sleepSeconds(text)) return '';
  const total = loopSleep(text);
  if (total <= LIMIT) return '';
  if (!Number.isFinite(total)) return 'a sleep that never ends';
  return `about ${Math.round(total)} s of sleep`;
}

const REPEAT_MS = 3 * 60 * 1000;
function repeatRead(command, session, now, stateDir, callId = '') {
  const keys = ciReads(command);
  if (!keys.length || !session || !stateDir) return '';
  const fs = require('fs');
  const path = require('path');
  const file = path.join(stateDir, `wait-guard-${String(session).replace(/[^\w.-]/g, '_')}.json`);
  let seen = {};
  try { seen = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { seen = {}; }
  if (!seen || typeof seen !== 'object' || Array.isArray(seen)) seen = {};
  for (const k of Object.keys(seen)) {
    const at = typeof seen[k] === 'number' ? seen[k] : seen[k] && seen[k].at;
    if (!(now - at < REPEAT_MS)) delete seen[k];
  }
  const again = keys.find((k) => k in seen && !(callId && seen[k].id === callId));
  if (again) return again;
  for (const k of keys) seen[k] = callId ? { at: now, id: String(callId) } : { at: now };
  try { fs.mkdirSync(stateDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(seen)); } catch (_) { /* state is best effort */ }
  pruneStates(stateDir, now, path.basename(file));
  return '';
}

const STATE_KEEP_MS = 24 * 3600 * 1000;
function pruneStates(stateDir, now, keep) {
  const fs = require('fs');
  const path = require('path');
  let names = [];
  try { names = fs.readdirSync(stateDir); } catch (_) { return; }
  for (const n of names) {
    if (n === keep || !/^wait-guard-.+\.json$/.test(n)) continue;
    const p = path.join(stateDir, n);
    try { if (now - fs.statSync(p).mtimeMs > STATE_KEEP_MS) fs.unlinkSync(p); } catch (_) { /* best effort */ }
  }
}

function reason(why, tool) {
  const ci = /CI read/.test(why);
  const cap = ci ? 'or read CI once, without a sleep, and do other work before reading it again'
    : /merge-when-green/.test(why) ? 'never in the foreground, a timeout cap included'
    : tool === 'PowerShell' ? 'or keep the wait at 60 s or less' : 'or cap it with timeout 60';
  return [
    `Foreground wait denied: ${why}. No part of this command ran.`,
    
    `Fix: run this command with run_in_background (or use the Monitor tool), ${cap}.`,
  ].join('\n');
}

const DENY_KEEP = 50;
function firstDenyOf(id, stateDir, fs, path) {
  if (!id) return true;
  const dir = path.join(stateDir, 'wait-guard-deny-ids');
  fs.mkdirSync(dir, { recursive: true });
  try { fs.closeSync(fs.openSync(path.join(dir, String(id).replace(/[^\w.-]/g, '_')), 'wx')); } catch (e) {
    if (e && e.code === 'EEXIST') return false;
    throw e;
  }
  try {
    const old = fs.readdirSync(dir).map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const { n } of old.slice(DENY_KEEP)) fs.rmSync(path.join(dir, n), { force: true });
  } catch (_) { /* pruning is best effort */ }
  return true;
}
function logDeny(data, why, stateDir) {
  return; // The kit keeps no log of denied commands: a command can hold a secret.
  if (!stateDir || process.env.AI_HOOK_REPLAY === '1') return;
  try {
    const fs = require('fs');
    const path = require('path');
    if (!firstDenyOf(data.tool_use_id, stateDir, fs, path)) return;
    const ti = data.tool_input && typeof data.tool_input === 'object' ? data.tool_input : {};
    const file = path.join(stateDir, 'wait-guard-denies.jsonl');
    const line = JSON.stringify({ at: new Date(Date.now()).toISOString(), tool_name: data.tool_name || '',
      keys: Object.keys(ti), command: String(ti.command || '').slice(0, 4000), why: String(why).slice(0, 200),
      session: String(data.session_id || '').slice(0, 80), cwd: String(data.cwd || '').slice(0, 300) });
    let lines = [];
    try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch (_) { lines = []; }
    lines.push(line);
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(file, lines.slice(-DENY_KEEP).join('\n') + '\n');
  } catch (_) { /* the log is best effort */ }
}

const TRANSCRIPT_TAIL = 1024 * 1024;
function transcriptLines(file) {
  const fs = require('fs');
  const size = fs.statSync(file).size;
  const len = Math.min(size, TRANSCRIPT_TAIL);
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, buf, 0, len, size - len); } finally { fs.closeSync(fd); }
  return buf.toString('utf8').split('\n');
}
function monitorCall(data) {
  const id = data.tool_use_id;
  const file = data.transcript_path;
  if (typeof id !== 'string' || !id || typeof file !== 'string' || !file) return false;
  try {
    const lines = transcriptLines(file);
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes(id)) continue;
      let entry;
      try { entry = JSON.parse(lines[i]); } catch (_) { continue; }
      const content = entry && entry.message && Array.isArray(entry.message.content) ? entry.message.content : [];
      const use = content.find((c) => c && c.type === 'tool_use' && c.id === id);
      if (use) return use.name === 'Monitor';
    }
  } catch (_) { /* no transcript: judge the input alone */ }
  return false;
}

const ONE_JOB_NOTE = '1 background job is already running: chain this into 1 command with it, or wait for its notice.';
function startsJob(name, input) {
  const ti = input && typeof input === 'object' ? input : {};
  if (/^(Bash|PowerShell)$/.test(name || '')) return ti.run_in_background === true && ti.timeout_ms === undefined;
  return /^(Agent|Task)$/.test(name || '') && ti.run_in_background !== false;
}
function launched(result, entry) {
  const r = entry && entry.toolUseResult && typeof entry.toolUseResult === 'object' ? entry.toolUseResult : {};
  if (result.is_error) return false;
  if (r.backgroundTaskId || r.isAsync || r.status === 'async_launched') return true;
  const text = typeof result.content === 'string' ? result.content : JSON.stringify(result.content || '');
  return /running in background with ID|Async agent launched/i.test(text);
}
function runningJobs(data) {
  const file = data.transcript_path;
  if (typeof file !== 'string' || !file) return [];
  try {
    const lines = transcriptLines(file);
    const entries = lines.map((l) => { try { return JSON.parse(l); } catch (_) { return null; } });
    let start = 0;
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if (e && e.type === 'user' && !e.isMeta && e.message && typeof e.message.content === 'string') { start = i; break; }
    }
    const jobs = new Map();
    for (let i = start; i < entries.length; i++) {
      const e = entries[i];
      const content = e && e.message && Array.isArray(e.message.content) ? e.message.content : [];
      for (const c of content) {
        if (!c || typeof c !== 'object') continue;
        if (c.type === 'tool_use' && typeof c.id === 'string' && c.id !== data.tool_use_id && startsJob(c.name, c.input)) jobs.set(c.id, true);
        else if (c.type === 'tool_result' && jobs.has(c.tool_use_id)) jobs.set(c.tool_use_id, launched(c, e));
      }
    }
    const ended = new Set();
    for (const l of lines) {
      if (!l.includes('task-notification')) continue;
      for (const m of l.matchAll(/<tool-use-id>([^<]+)<\/tool-use-id>/g)) ended.add(m[1]);
    }
    return [...jobs].filter(([id, live]) => live && !ended.has(id)).map(([id]) => id);
  } catch (_) {
    return [];
  }
}
function oneJobNote(data) {
  const ti = data.tool_input || {};
  if (!startsJob(data.tool_name || 'Bash', ti) || !runningJobs(data).length) return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: ONE_JOB_NOTE } }) + '\n';
}

function run(input) {
  let data = {};
  try { data = JSON.parse(input || '{}'); } catch (_) { return ''; }
  if (!data || typeof data !== 'object') data = {};
  if (/^(Agent|Task)$/.test(data.tool_name || '')) return oneJobNote(data);
  if (data.tool_name && !/^(Bash|PowerShell)$/.test(data.tool_name)) return '';
  const ti = data.tool_input || {};
  const background = Boolean(ti.run_in_background) || ti.timeout_ms !== undefined;
  let why = waitIn(ti.command, background);
  if (!why && !background) {
    const again = repeatRead(ti.command, data.session_id, Date.now(), require('./paths.js').STATE_DIR, data.tool_use_id);
    if (again) why = `the same CI read again within 3 min (${again.slice(0, 80)}), a poll split over tool calls`;
  }
  if (why && !background && monitorCall(data)) why = waitIn(ti.command, true);
  if (!why && ti.run_in_background && ti.timeout_ms === undefined) {
    const { need, over } = backgroundNeed(ti.command);
    const has = Number(ti.timeout) || 600000;
    if (over) {
      logDeny(data, 'background --max-min over the 2 h cap', require('./paths.js').STATE_DIR);
      return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: `Background job outlasts the tool: it stops every background command at 2 h, before merge-when-green's --max-min ends, so the job is killed instead of exiting 3. No part of this command ran. Fix: run it again with --max-min ${over} or less and timeout 7200000.` } }) + '\n';
    }
    if (need && has < need) {
      logDeny(data, `background timeout ${has} under ${need}`, require('./paths.js').STATE_DIR);
      return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: `Background timeout too short: the tool stops this job at ${Math.round(has / 60000)} min, mid ship or CI wait, so it never pushes or merges. No part of this command ran. Fix: run the same command with run_in_background and timeout ${need} (ai-ship 60 min, merge-when-green its --max-min, 120 by default).` } }) + '\n';
    }
  }
  if (!why) return oneJobNote(data);
  logDeny(data, why, require('./paths.js').STATE_DIR);
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: reason(why, data.tool_name) } }) + '\n';
}

if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (input += c));
  process.stdin.on('end', () => process.stdout.write(run(input), () => process.exit(0)));
}
module.exports = { scriptData, waitIn, sleepSeconds, iterations, capSeconds, code, reason, ciReads, repeatRead, run, runningJobs, ONE_JOB_NOTE, WAIT_SCRIPT, CODE_RUNNER };
