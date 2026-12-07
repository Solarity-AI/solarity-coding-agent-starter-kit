#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// PreToolUse hook on Bash and PowerShell: denies a foreground command that waits (2026-11-25 speed plan). Over 7 days
// on 4 PCs, Claude spent 18.5% of its time waiting on CI and 9.3% in sleep loops, while it could have worked on the
// next item. Denied in the foreground: CI watches (gh pr checks --watch, gh run watch), open-ended loops that poll CI,
// more than 60 s of sleep in 1 command (a loop's sleep times its runs), any sleep beside a CI read, the same CI read again
// within 3 min in 1 chat, merge-when-green.mjs and wait scripts. The same commands run
// with run_in_background, and the app wakes Claude when they finish. A command capped by `timeout N` (N ≤ 60) passes.
// A 2nd background start (Bash, PowerShell or Agent) while this turn's 1st job runs gets a note to chain them.
'use strict';
const LIMIT = 60; // seconds of foreground waiting allowed in 1 command
const LIST_GUESS = 10; // runs assumed for a loop over a list of unknown length (for x in $(…), while read, ForEach)

// Text that is data, not a command, is blanked before matching: heredoc bodies, PowerShell here-strings, commit and PR
// messages, the pattern or text of grep, rg, Select-String, echo and printf (quoted, or grep's 1st unquoted word), and
// a sed or awk script.
const blank = (s) => s.replace(/[^\n]/g, ' ');
const QUOTED = String.raw`("(?:\\.|[^"\\])*"|'[^']*')`;
const MESSAGE = new RegExp(String.raw`(--?(?:m|message|body|title|subject|notes)\s*=?\s*)` + QUOTED, 'g');
// Every quoted argument of a text command is text, not only its first: `sed -e '…' -e '…'`. Its own `-e`
// is a script flag of sed or grep, never a code flag that runs the text (QA-WG-TEXTARGS).
const TEXT_ARG = new RegExp(String.raw`\b(?:grep|egrep|rg|Select-String|echo|printf|Write-Host|Write-Output|sed|g?awk)\b(?:[^\n;|&'"]|"(?:\\.|[^"\\])*"|'[^']*')*`, 'gi');
const QUOTED_ARG = new RegExp(QUOTED, 'g');
// A double-quoted `$(…)` or backtick runs here, so it stays.
const textArgs = (m) => m.replace(QUOTED_ARG, (q) => (q[0] === '"' && /\$\(|`/.test(q) ? q : q[0] + blank(q.slice(1, -1)) + q[q.length - 1]));
const GREP_WORD = /(\b(?:grep|egrep|rg|Select-String)\b(?:\s+-\S+)*\s+)([^\s'";|&<>]+)/gi;
const INTERPRETER = /(?:^|[\s/\\])(?:python[\d.]*|py|node|bash|sh|zsh|pwsh|powershell)(?:\.exe)?(?:\s|$)/i;
const NODE = /(?:^|[\s/\\])node(?:\.exe)?(?:\s|$)/i;
// A regex literal is data too (QA-WG-NODEREGEX): a `/` where a value starts (after `(`, `=`, `,`, `!`, `&&`, a line's
// start, …), never after a name or a number, where it divides. A `/` inside its `[…]` class does not end it.
const NODE_TOKEN = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|(^|[ \t;])\/\/.*$|(^|[=(,:[!&|?{};+\-*%<>~^][ \t]*|\breturn[ \t]+)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[dgimsuyv]*/gm;
// A JS string is data (a file's new text, a note) unless a child_process call runs it: `execSync('sleep 5')`,
// `spawnSync('sleep', ['90'])`. So its words are blanked outside such a call; the quotes stay.
const CHILD_CALL = /\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync)\s*$/;
// Python's runners of a string: subprocess.run, call, check_call, check_output, getoutput, Popen; os.system, popen.
const PY_CHILD_CALL = /\b(?:run|call|check_call|check_output|getoutput|getstatusoutput|Popen|system|popen)\s*$/;
// Whether the string at <at> is inside a call that <runner> names, at any bracket depth: `run(['sleep', '90'])`.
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
// An argv-list child call runs its list as 1 command, so its words are joined into 1 string with the call's own quote:
// `spawnSync('sleep', ['90'])` reads as `spawnSync('sleep 90')`, `subprocess.run(['gh', 'run', 'watch'])` as
// `run('gh run watch')` (QA-WG-ARGV). A word with a space keeps it inside the other quote: `--grep "sleep 90"`.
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
// A node script with its comments blanked (QA-WG-NODECOMMENT) and its data strings blanked. A quoted string is
// matched first, so a `/*` or ` //` inside one never blanks the code after it (QA-WG-NODESTRING).
const nodeCode = (raw) => {
  const src = nodeArgv(raw);
  return src.replace(NODE_TOKEN, (c, lead, before, at) => {
    if (/^['"`]/.test(c)) return inChildCall(src, at) ? c : c[0] + blank(c.slice(1, -1)) + c[c.length - 1];
    // A regex literal keeps the text before its `/` and its slashes and flags: only its pattern is blanked.
    if (before !== undefined) {
      const end = c.lastIndexOf('/');
      return before + '/' + blank(c.slice(before.length + 1, end)) + c.slice(end);
    }
    return lead === undefined ? blank(c) : lead + blank(c.slice(lead.length));
  });
};
// The code of `node -e '…'` (also -p, --eval, --print), read as a node script.
const NODE_EVAL = new RegExp(String.raw`((?:^|[\s/\\])node(?:\.exe)?\s(?:[^\n;|&]*?\s)?(?:-e|-p|--eval|--print)\s+)` + QUOTED, 'gi');
// The same for python (QA-WG-PYDATA): its strings (triple-quoted first) are data unless a subprocess or os call runs
// them, and a `#` comment is prose.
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
// A double-quoted `node -e "…"` or `python -c "…"` holds its script with the shell's `\"` and `\\` escapes, so the
// script is read unescaped and escaped back (QA-WG-ARGV); a `\$` or backtick stays as it is.
const shellScript = (q, read) => (q[0] !== '"' ? q[0] + read(q.slice(1, -1)) + q[q.length - 1]
  : '"' + read(q.slice(1, -1).replace(/\\([\\"])/g, '$1')).replace(/[\\"]/g, '\\$&') + '"');
const PY_EVAL = new RegExp(String.raw`((?:^|[\s/\\])(?:python[\d.]*|py)(?:\.exe)?\s(?:[^\n;|&]*?\s)?-c\s+)` + QUOTED, 'gi');
// The script-reading steps of code alone: a heredoc body not fed to an interpreter is blanked, and a node or python
// script keeps only the code outside its strings and comments. no-ai-credit reads git and gh verbs through it.
function scriptData(command) {
  let s = String(command || '');
  // A heredoc fed to python, node or a shell is a script that runs here, so its body stays: `python - <<'EOF'`, or
  // piped in from its header line, `cat <<'EOF' | python -`.
  s = s.replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\s*(?=\n|$)/g, (m, tag, at, all) => {
    const header = m.slice(0, m.indexOf('\n'));
    const before = all.slice(0, at).split(/[\n;|&]/).pop();
    const tail = /(?<!\|)\|(?!\|)/.test(header) ? ' ' + header.split('|').pop() : '';
    const runner = INTERPRETER.test(before) ? before : INTERPRETER.test(tail) ? tail : '';
    if (!runner) return m.replace(/\n[\s\S]*$/, blank);
    // A node script's comments are prose, so their words ("while", "until") are no loop (QA-WG-NODECOMMENT): a `/* … */`
    // block, and a `//` at a line's start or after a space or `;` (a URL's `://` is no comment, QA-WG-NODEBLOCK).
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
  // A shell or PowerShell comment: `#` at a word's start (not `a#b`, `$#` or a URL's `/#top`) to the line's end.
  // Quotes are read first: a `#` inside them ("Fixes") is text, so what follows the quote is still checked
  // (QA-WG-QUOTEDHASH).
  s = comments(s);
  s = detached(s);
  s = s.replace(MESSAGE, (m, flag, val) => flag + blank(val));
  s = s.replace(TEXT_ARG, textArgs);
  s = s.replace(GREP_WORD, (m, head, val) => head + blank(val));
  s = quotedText(s);
  // A PowerShell job's script block and a started process run beside the command, which does not wait for them, unless
  // it says so: Wait-Job, Receive-Job -Wait, Start-Process -Wait.
  if (!/\bWait-Job\b|\bReceive-Job\b[^;\n|]*\s-Wait\b/i.test(s)) s = s.replace(/\bStart-(?:Thread)?Job\b[^{;\n|]*\{[^{}]*\}/gi, blank);
  s = s.replace(START_PROCESS, (m) => (/\s-Wait\b/i.test(m) ? m : blank(m)));
  return s;
}
// A quoted argument that names a sleep is text unless its statement runs text as a command: a shell, an interpreter,
// a remote or wrapped runner (`bash -c`, `ssh host '…'`, `pwsh -Command`, `timeout 60 sh -c`, `eval`). So a note, a
// title or a loop's list item that mentions a sleep is no wait. A double-quoted `$(…)` or backtick runs here,
// so it stays, and so does a string passed inside a script's call or list (`execSync('sleep 5')`, `'-Command','…'`).
// An interpreter runs a quoted argument only after its code flag (`-c`, `-e`, `-Command`); a script's arguments are text.
// A code flag counts only after a program that runs code: `jq -e`, `ls -c` or `sed -e` take no command.
const CODE_RUNNER = /(?:^|[\s/\\(])(?:ssh|eval|wsl|watch|tmux|screen|iex|Invoke-Expression)(?:\.exe)?(?=[\s"']|$)|(?:^|[\s/\\(])(?:python[\d.]*|py|node(?:js)?|bash|sh|zsh|dash|ksh|fish|pwsh|powershell|cmd|perl|ruby|php|deno|bun|su|osascript|lua|busybox)(?:\.exe)?\s(?:[^\n]*?\s)?(?:-[a-z]*c|-e|-p|--eval|--print|-Command|-EncodedCommand|\/c|\/k)(?=[\s"']|$)/i;
const QUOTED_ANY = new RegExp(QUOTED, 'g');
const MWG_NOTE = /merge-when-green(?!(?:\.mjs)?$)/i;
// A note's "while" or "until" is prose, not a loop, outside a code runner's string (QA-WG-QUOTEDWHILE).
const LOOP_WORD = /\b(?:while|until)\b/i;
function quotedText(s) {
  return s.replace(QUOTED_ANY, (m, val, at, all) => {
    // A note that mentions merge-when-green is text too; a quoted path to it ("…/merge-when-green.mjs") runs it (QA-WG-MWGNOTE).
    // A note that names a log follow or a CI watch is text too (QA-WG-QUOTEDFOLLOW).
    if (!SLEEP_WORD.test(m) && !/\bsleep\(/i.test(m) && !MWG_NOTE.test(m.slice(1, -1)) && !LOOP_WORD.test(m) && !FOLLOW.test(m) && !CI_WATCH.test(m)) return m;
    if (m[0] === '"' && /\$\(|`/.test(m)) return m;
    if (/[(,[]\s*$/.test(all.slice(0, at))) return m;
    const statement = all.slice(0, at).split(/[;\n|&]/).pop();
    return CODE_RUNNER.test(statement) ? m : m[0] + blank(m.slice(1, -1)) + m[m.length - 1];
  });
}
// A fully detached background job returns at once, so the command does not wait for it: a statement that ends in
// a lone `&` with stdout and stderr both redirected (`nohup <cmd> > /dev/null 2>&1 &`, `&> log &`), and no `wait`
// after it. Without the redirects the job keeps the tool's output pipe open, and the tool waits for it. A statement
// starts after `;`, a new line or another lone `&` (`a && b &` backgrounds the whole list); quoted text is skipped.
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
    // A `( … ; … )` group is 1 statement to the `&` after it: its inner `;` starts statements only inside it, and its
    // `)` brings back the statement it sits in (QA-WG-GROUPDETACH).
    if (ch === '(') { outer.push(start); start = i + 1; continue; }
    if (ch === ')') { if (outer.length) start = outer.pop(); continue; }
    if (ch === ';' || ch === '\n') { start = i + 1; continue; }
    if (ch !== '&' || '&><|'.includes(s[i - 1] || ' ') || '&>'.includes(s[i + 1] || ' ')) continue;
    let seg = s.slice(start, i).replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""');
    // A redirect inside a group sends only that command's output away; the group itself keeps the pipe.
    while (/\([^()]*\)/.test(seg)) seg = seg.replace(/\([^()]*\)/g, '_');
    if (STDOUT_TO.test(seg) && STDERR_TO.test(seg) && !WAITS_AFTER.test(s.slice(i + 1))) {
      out = out.slice(0, start) + blank(s.slice(start, i)) + out.slice(i);
    }
    start = i + 1;
  }
  return out;
}
const START_PROCESS = new RegExp(String.raw`\bStart-Process\b(?:${QUOTED}|[^;\n|'"])*`, 'gi');

// Seconds of sleep in the text: bash `sleep 90`, `sleep 2m`, `sleep 0.5`, `sleep 30 40` (GNU sleep sums its
// arguments), `sleep "90"`; PowerShell `Start-Sleep 30`, `-Seconds 30`, `-s 30`, `-Milliseconds 500`, `-m 500`, with the
// parameter name shortened to any prefix PowerShell accepts (`-Sec`, `-Milli`, the alias `-ms`) or bound with a colon
// (`-Seconds:30`); cmd `timeout /t 30`, or `timeout 30` with no command after it (`/nobreak` aside), as timeout.exe
// reads it; coreutils' `timeout 30 npm test` caps a command and waits nothing (QA-WG-TIMEOUT).
// A number as sleep and Start-Sleep read it: `90`, `0.5`, `.5`, `1e3`, `1.5e2`, hex `0x5A`.
const NUM = String.raw`(?:0x[0-9a-f]+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)`;
// An argument right before < or > is a redirect's file descriptor (`2>/dev/null`, `1>&2`), never seconds (QA-WG1).
const SLEEP_ARG = String.raw`["']?${NUM}[smhd]?["']?(?![<>])`;
// A sleep word that echo, printf, Write-Host or Write-Output prints is text (`echo sleep 90`), and -Milliseconds takes
// any number, as -Seconds does (`-Milli 1.2e5` is 120 s) (QA-WG-WORD).
// A command substitution inside the printed text still runs (`echo $(sleep 90)`).
const BARE_TIMEOUT = String.raw`(?=\d+(?:\s+\/nobreak)?\s*(?:$|[;&|>\n]))`;
const PRINTED = String.raw`(?<!\b(?:echo|printf|Write-Host|Write-Output)\b[^;\n|&(\x60]*)`;
// PowerShell's `sleep` alias takes Start-Sleep's named parameters too (`sleep -Seconds 90`, QA-WG-PSALIAS).
const SLEEPS = new RegExp(String.raw`${PRINTED}\b(?:Start-Sleep\s+(?:-s[a-z]*(?:\s+|:\s*))?|Sleep\s+-s[a-z]*(?:\s+|:\s*))["']?(${NUM})(?![\w.])|${PRINTED}\b(?:Start-)?Sleep\s+-m[a-z]*(?:\s+|:\s*)["']?(${NUM})(?![\w.])|${PRINTED}\bsleep\s+(${SLEEP_ARG}(?:[ \t]+${SLEEP_ARG})*)(?![\w.])|(?<![-.\w])timeout(?:\.exe)?\s+(?:\/t\s+|${BARE_TIMEOUT})(\d+)`, 'gi');
// An inline script's wait: python `time.sleep(90)`, `asyncio.sleep(90)` or `sleep(90)` after `from time import sleep`,
// in seconds; node `setTimeout(fn, 90000)`, in ms. A number may use _ separators or an exponent (`90_000`, `9e4`), and a
// product of such numbers waits its value (`time.sleep(5*60)`, `60*1000*5`, QA-WG-EXPR).
const ONE_NUM = String.raw`\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?`;
const SCRIPT_NUM = String.raw`(${ONE_NUM}(?:\s*\*\s*${ONE_NUM})*)`;
const PY_SLEEP = new RegExp(String.raw`(?<![\w.:])(?:time\.|asyncio\.)?sleep\(\s*${SCRIPT_NUM}\s*\)`, 'g');
const SET_TIMEOUT = new RegExp(String.raw`\bsetTimeout\([^\n]*?,\s*${SCRIPT_NUM}\s*\)`, 'g');
const scriptNumber = (n) => n.split('*').reduce((p, f) => p * Number(f.trim().replace(/_/g, '')), 1);
const UNIT = { '': 1, s: 1, m: 60, h: 3600, d: 86400 };
// PowerShell 7 `Start-Sleep -Duration <TimeSpan>` (any prefix, `-Du`): a `[d.]hh:mm[:ss]` literal, `New-TimeSpan -Minutes 5`
// (its -Days, -Hours, -Minutes, -Seconds, -Milliseconds summed) or `[TimeSpan]::FromMinutes(5)`; and GNU `sleep infinity`.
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
// `ping -n N` (Windows) or `ping -c N` sends 1 echo a second, so it waits about N-1 s: cmd's usual sleep
// (`ping -n 31 127.0.0.1 > nul`). The count may come before or after the host.
const PING = /(?<![-./\w])ping(?:\.exe)?\b[^;\n|&>]*?\s-[nc]\s+(\d+)/gi;
// PowerShell's .NET sleep `[Threading.Thread]::Sleep(<ms>)` or `::Sleep([TimeSpan]::FromMinutes(2))`, and
// `Wait-Event -Timeout <s>` (any prefix of -Timeout, or bound with a colon), which block the same way.
const THREAD_SLEEP = /\[(?:System\.)?Threading\.Thread\]::Sleep\(\s*(?:(\d+)|(\[TimeSpan\]::From\w+\(\s*\d+(?:\.\d+)?))/gi;
// cmd's `choice /t N /d y` and `waitfor /t N <signal>` wait N s for a key or a signal that never comes, cmd's other
// sleeps beside `timeout /t` (QA-WG-CMDWAIT). Printed text (echo choice /t 90) and a script named choice.js run none
// (QA-WG-CMDWAIT2).
const CMD_WAIT = new RegExp(String.raw`${PRINTED}(?<![-./\w])(?:choice|waitfor)(?:\.exe)?(?![-.\w])[^;\n|&>]*?\s\/t[:\s]\s*(\d+)`, 'gi');
const WAIT_EVENT = /\bWait-Event\b[^;\n|]*?-T[a-z]*(?:\s+|:\s*)(\d+)/gi;
// coreutils' `timeout N <cmd>` on one command of a chain stops that command at N s, so its sleeps count at most N
// (QA-WG-SEGCAP); cmd's `timeout /t N` and a bare `timeout N` are waits of their own, and N = 0 bounds nothing.
const SEGMENT_CAP = /(?<![-./\w])timeout\s+(?:(?:-[ks]\s+\S+|--(?:kill-after|signal)\s+\S+|--?[\w-]+(?:=\S+)?)\s+)*(\d+(?:\.\d+)?)([smh]?)\s+(?![/\d<>])((?:"(?:\\.|[^"\\])*"|'[^']*'|[^;\n&|'"])+)/gi;
// The text without its `timeout N <cmd>` segments capped at LIMIT or less: a loop inside one ends by N (QA-WG-SEGCAP).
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
  // Sleeps sent to the background with a single & run side by side: they wait as long as the longest (QA-WG-PARSLEEP).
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
// bash `sleep $((5*60))`: the value of an arithmetic of whole numbers with + - *; one with a variable stays unknown (0).
function arithmeticSleeps(text) {
  let total = 0;
  for (const m of text.matchAll(/\bsleep\s+["']?\$\(\(([\d\s*+-]+)\)\)/gi)) {
    for (const term of m[1].replace(/\s+/g, '').replace(/-/g, '+-').split('+')) {
      if (term) total += term.split('*').reduce((p, f) => p * Number(f), 1);
    }
  }
  return Math.max(0, total);
}

// Loops. Open-ended: until, while (but not `while read`, which ends with its input), do { } until/while, for (;;). A
// keyword after - . or / is an option or a name (`git log --until=…`, `--while`), not a loop.
const OPEN_LOOP = /(?<![-./])\buntil\b[\s\S]*?\bdo\b|(?<![-./])\bwhile\b(?!\s+(?:IFS=\S*\s+)?read\b)[\s\S]*?(?:\bdo\b|\{)|\bdo\s*\{[\s\S]*\}\s*(?:until|while)\b|\bfor\s*\(\(?[^;()]*;\s*;[^()]*\)\)?|\bwhile\s+(?:True|1)\s*:/i;
// A C-style for with no condition (`for (;;)`, bash `for ((i=0;;i++))`, PowerShell `for ($i = 0; ; $i++)`) never ends
// (QA-WG-CFOR).
// `… | xargs cmd` runs cmd once per input, a loop over its input (QA-WG-XARGS).
const ANY_LOOP = new RegExp(OPEN_LOOP.source + String.raw`|\bwhile\s+(?:IFS=\S*\s+)?read\b|\bfor\s+\w+\s+in\b|\bfor\s*\(|\bforeach\s*\(|ForEach-Object|\|\s*%\s*\{|\bfor\s+\/l\b|\|\s*xargs\b`, 'i');
// cmd's `for /l %i in (start,step,end)`.
const FOR_L = /\bfor\s+\/l\s+%%?\w\s+in\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/i;
// A bash `for x in a b c` and its `do`, after a ; or on the next line (QA-WG-RANGE).
const FOR_IN = /\bfor\s+\w+\s+in\s+([^;\n]*)(?:;|\n)\s*do\b/;

// How many times the loops run: Infinity for an open-ended loop, the count when it is known (`seq 1 N`, `seq 0 10 N`, `{1..N}`,
// `for ($i = 0; $i -lt N`, `1..N |`, `for x in a b c`, cmd `for /l %i in (1,1,N)`), otherwise LIST_GUESS.
function iterations(text) {
  if (OPEN_LOOP.test(text)) return Infinity;
  // seq LAST, seq FIRST LAST, seq FIRST INCR LAST.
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
  // A literal `for x in` list first: its ranges and the loops nested in it multiply (QA-WG-NESTRANGE).
  m = FOR_IN.exec(text);
  if (m && !/[$`*?]/.test(m[1])) return forInRuns(text);
  // A range runs as often counting down ({5..1}, 5..1 |) as counting up (QA-WG-RANGE).
  m = /\{(\d+)\.\.(\d+)\}/.exec(text);
  if (m) return Math.abs(Number(m[2]) - Number(m[1])) + 1;
  m = /\bfor\s*\(\s*\$\w+\s*=\s*(\d+)\s*;\s*\$\w+\s*-l([te])\s*(\d+)/i.exec(text);
  if (m) return Number(m[3]) - Number(m[1]) + (m[2].toLowerCase() === 'e' ? 1 : 0);
  // Counting down, `for ($i = N; $i -gt 0`, and a C-style loop in an inline node script, `for (let i = 0; i < N`, run as
  // often as their bounds say; so does python's `for i in range(N)`, `range(a, b)`, `range(a, b, step)` (QA-WG-LOOPS).
  m = /\bfor\s*\(\s*\$\w+\s*=\s*(\d+)\s*;\s*\$\w+\s*-g([te])\s*(\d+)/i.exec(text);
  if (m) return Math.max(0, Number(m[1]) - Number(m[3]) + (m[2].toLowerCase() === 'e' ? 1 : 0));
  // bash's arithmetic loop `for ((i=0; i<N; i++))` is the same C-style loop (QA-WG-CLOOP).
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
  // `1..N |` and `foreach ($i in 1..N)`.
  m = /\b(\d+)\.\.(\d+)\s*\||\bin\s+(\d+)\.\.(\d+)\s*\)/i.exec(text);
  if (m) return Math.abs(Number(m[2] ?? m[4]) - Number(m[1] ?? m[3])) + 1;
  return LIST_GUESS;
}

// The runs of a literal list: 1 per word, a word with a `{a..b}` range |b − a| + 1 (`{1..4}` is 4 runs, QA-WG-NESTRANGE).
const listRuns = (list) => list.trim().split(/\s+/).reduce((n, w) =>
  n + [...w.matchAll(/\{(\d+)\.\.(\d+)\}/g)].reduce((p, r) => p * (Math.abs(Number(r[2]) - Number(r[1])) + 1), 1), 0);

// `for x in a b c; do` loops: a loop inside another runs outer × inner times, so this is the most runs of any body, the
// counts of the loops open around it multiplied; loops one after the other do not multiply (QA-WG-NEST). A list that is
// not literal (`$(…)`, a glob) counts as 1 run inside a literal one.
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

// A script whose name says it waits (waitev.sh, wait-pr.sh, watch.sh, r3-runwatch.sh, merge-green.sh), run in the
// foreground: its loop is inside the file, where this guard cannot see it. Over 7 days these hid 4.2 h of agent waits
// (2026-11-25). Only running it counts: as the first word of a command, or after bash, sh, node, python, pwsh, & or `.`.
// The first word of a string that something runs counts too (QA-WG-MWGSTRING): `bash -c '…'`, `ssh host "…"`, `eval "…"`,
// and a child-process call in node or python, `execSync('…')` or `subprocess.run('…')` (an argv list is joined first).
const RUN_STRING = String.raw`(?:\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync|run|call|check_call|check_output|getoutput|Popen|system|popen)\s*\(\s*|\b(?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?\s+(?:-\S+\s+)*-c\s+|\bssh\s+(?:[^\s;&|"'` + '`' + String.raw`]+\s+)+|\beval\s+)["'` + '`' + String.raw`]`;
const RUN_AT = String.raw`(?:^|[;&|(\n{]|&&|\|\||` + RUN_STRING + String.raw`)\s*`;
// The folder part never holds "=": `F=dir/x.mjs` is an assignment that runs nothing (QA-WG3).
const RUNNER = String.raw`(?:(?:bash|sh|zsh|node|python3?|pwsh|powershell)(?:\s+-\S+)*\s+|&\s*|\.\s+)?["']?(?:[^\s"';&|=]*[/\\])?`;
const WAIT_SCRIPT = new RegExp(RUN_AT + RUNNER + String.raw`(?![\w.-]*wait-guard\.)(?:[\w.]*[-_])?(?:wait|\w*watch|merge-green)[\w.-]*\.(?:sh|bash|ps1|py|mjs|cjs|js)\b`, 'i');
// The `watch` command (procps) reruns its command every N seconds until it is stopped, so in the foreground it never
// ends on its own: as the first word of a command, or of the remote command after `ssh host`.
const WATCH_CMD = new RegExp(String.raw`(?:${RUN_AT}|\bssh\s+(?:-\S+\s+)*\S+\s+)["']?watch\s+\S`, 'i');
// `tail -f` / `-F` / `--follow` and PowerShell `Get-Content -Wait` (alias gc, cat, type) follow a file until stopped.
// So do `docker|podman|kubectl logs -f`, `journalctl -f` and PowerShell `Wait-Process` (its -Timeout over 60 s or none).
const FOLLOW = /(?<![-./\w])(?:tail|journalctl|(?:docker|podman|kubectl|oc)\b(?:\s+compose)?\s+logs)\b[^;\n|&]*\s(?:-[a-zA-Z]*[fF][a-zA-Z]*|--follow\b)|\b(?:Get-Content|gc|cat|type)\b[^;\n|&]*\s-Wait\b/i;
// An inline node script's setInterval keeps the process alive until it is cleared or the process exits.
const SET_INTERVAL = /\bsetInterval\(/;
const INTERVAL_END = /\bclearInterval\(|\bprocess\.exit\(|\.unref\(\)/;
const WAIT_PROCESS = /\bWait-Process\b([^;\n|&]*)/i;
function waitsOnProcess(text) {
  const m = WAIT_PROCESS.exec(text);
  if (!m) return false;
  const t = /\s-t[a-z]*(?:\s+|:\s*)(\d+)/i.exec(m[1]);
  return !t || Number(t[1]) > LIMIT;
}
// merge-when-green.mjs run in the foreground, also after VAR=value assignments or a `timeout N` cap; a command that
// only names its file (grep, ls, cat, sed, git log) passes. A name followed by `\`, `|` or `)` is regex text in code
// (`ai-ship\.mjs|merge-when-green\.mjs`, `(merge-when-green|x)`): a real run has its repo and PR after it (QA-WG-MWGREGEX).
const MERGE_WHEN_GREEN = new RegExp(RUN_AT + String.raw`(?:\w+=(?:"[^"]*"|'[^']*'|\$\([^)]*\)|[^\s;&|]*)\s+)*(?:timeout\s+(?:-\S+\s+)*\S+\s+)?` + RUNNER + String.raw`merge-when-green(?:\.mjs)?\b(?![\\|)])`, 'gi');
// `node --check` / `node -c` only parses the file.
const SYNTAX_CHECK = /\bnode(?:\s+-\S+)*\s+(?:-c|--check)\s/i;
// A variable set to the helper's path only names it; running that variable (`node "$F" o/r 1`, `${F} o/r 1`) runs it.
const MERGE_WHEN_GREEN_VAR = /(?:^|[\s;&|(])(\w+)=["']?[^\s"';&|]*merge-when-green(?:\.mjs)?\b/gi;
const runsVar = (text, name) => new RegExp(RUN_AT + String.raw`(?:(?:node|bash|sh|pwsh|powershell)(?:\s+-\S+)*\s+|&\s*)?["']?\$\{?` + name + String.raw`\}?(?!\w)`).test(text);
// --help or -h prints the usage and exits 0 without reading CI (merge-when-green.mjs): no wait (QA-WG-MWGHELP).
const HELP_ARG = /^[^\n;&|]*?(?:^|\s)(?:--help|-h)(?=\s|$|[;&|"'`)])/;
const helpOnly = (text, m) => HELP_ARG.test(text.slice(m.index + m[0].length));
const runsMergeWhenGreen = (text) => [...text.matchAll(MERGE_WHEN_GREEN)].some((m) => !SYNTAX_CHECK.test(m[0]) && !helpOnly(text, m)) ||
  [...text.matchAll(MERGE_WHEN_GREEN_VAR)].some((m) => runsVar(text, m[1]));
// The Bash and PowerShell tools stop a background command at its `timeout`, 10 min by default (at most 2 h): a ship
// stopped mid pre-push gate, or merge-when-green mid CI wait, never pushes or merges (QA-WG-BGTIMEOUT). ai-ship.mjs gets
// 60 min (a pre-push gate under load took 35+ min); merge-when-green its --max-min (120 by default) after it, so the job needs their sum, capped at the tool's 2 h.
const AI_SHIP = new RegExp(RUN_AT + String.raw`(?:\w+=(?:"[^"]*"|'[^']*'|\$\([^)]*\)|[^\s;&|]*)\s+)*` + RUNNER + String.raw`ai-ship(?:\.mjs)?\b(?![\\|)])`, 'gi');
const SHIP_MS = 60 * 60000;
const TOOL_MAX_MS = 120 * 60000;
// { need, over }: the job's timeout need in ms, and the --max-min that fits the 2 h cap when an explicit --max-min
// outlasts it (QA-WG-BGOVER2H): the tool stops the job before merge-when-green's own "still pending" exit 3. The
// default --max-min after a ship (180 min) stays allowed, as my-ship's own command.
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

// `timeout N cmd` (coreutils) as the whole command bounds it to N seconds; with `;`, `&&`, `||` or a new line after
// it, the rest is not bounded. Quoted text (a `bash -c '…'` script) counts as part of the capped command. Its options
// come before N: `-k 5s`, `-s KILL`, `--signal=KILL`, `--kill-after 5`, `--foreground`, `--preserve-status`.
function capSeconds(text) {
  const m = /^\s*(?:cd\s+(?:"[^"]*"|\S+)\s*(?:&&|;)\s*)?timeout\s+(?:(?:-[ks]\s+\S+|--(?:kill-after|signal)\s+\S+|--?[\w-]+(?:=\S+)?)\s+)*(\d+(?:\.\d+)?)([smh]?)\s+([\s\S]*)$/.exec(text);
  if (!m) return Infinity;
  const rest = m[3].replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""');
  // A single `&` with a command after it runs that command unbounded; `2>&1`, `&>` and a trailing `&` keep the cap.
  if (/;|&&|\|\||\n\s*\S|(?<![>&<])&(?![&>])\s*\S/.test(rest)) return Infinity;
  // A duration of 0 turns coreutils' timeout off, so it bounds nothing.
  const s = Number(m[1]) * UNIT[m[2] || ''];
  return s > 0 ? s : Infinity;
}

// The CI reads in a command, each with its arguments up to the next separator, spaces squeezed: 1 key per read, so the
// same read run again in another tool call is recognized. A redirect (`2>&1`, `> out.txt`) and the quote that
// closes a `bash -c "…"` or `ssh h '…'` are no part of the read (QA-WG-READKEY).
const CI_READ_ARGS = new RegExp(CI_POLL.source + String.raw`(?:[^\n;|&)]|(?<=>)&)*`, 'g');
// gh run view --log or --log-failed errors on a run still in progress (measured 2026-12-06), so a log read again only
// re-reads a finished run and is no poll (QA-WG-LOGREREAD).
const LOG_READ = /(?:^|\s)--log(?:-failed)?(?=\s|=|$)/;
function ciReads(text) {
  return [...code(text).matchAll(CI_READ_ARGS)]
    .map((m) => m[0].replace(/\s*(?:\d*|&)>>?(?:&\d+|\s*\S+)/g, ' ').replace(/\s+/g, ' ').trim().replace(/["']+$/, '').trim())
    .filter((key) => !LOG_READ.test(key));
}

// A sleep command anywhere in the text; a file or option named after sleep (`sleep-report.js`, `notes/sleep.md`,
// `--sleep`) is not one.
// A sleep word with no argument after it (`ls sleep/`, `git diff -- sleep`) is a path, not a command (QA-WG-SLEEPDIR).
const SLEEP_WORD = new RegExp(String.raw`(?<![-./\w])(?:Start-)?Sleep\b(?![-./])(?![ \t]*(?:$|[;&|)]))|(?<![-.\w])timeout(?:\.exe)?\s+(?:\/t\b|${BARE_TIMEOUT})|::Sleep\(|\bWait-Event\b`, 'im');

// Seconds of sleep in the text, a loop's sleeps times its runs. A sleep before the first loop or after a bash loop's
// last `done` runs once (QA-WG-OUTSIDE); a loop with no `done` (PowerShell, cmd) times every sleep in the text.
function loopSleep(text) {
  // Each `timeout N <cmd>` segment waits at most N, its loops included (QA-WG-SEGCAP).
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

// Why a command waits in the foreground, or '' when it may run.
function waitIn(command, background) {
  if (background) return '';
  const text = code(command);
  if (runsMergeWhenGreen(text)) return 'merge-when-green.mjs waits for CI by design';
  // After this guard went live, polls moved into short sleeps beside a CI read (`sleep 20; gh pr checks 4`), capped or
  // not: any sleep in a command that reads CI state is a wait on CI.
  if (CI_POLL.test(text) && SLEEP_WORD.test(text)) return 'a sleep beside a CI read';
  const cap = capSeconds(text);
  if (cap <= LIMIT) return '';
  // A wait script, watch or follow under its own `timeout N` (N ≤ 60) ends by N, as a loop does (QA-WG-CAPFOLLOW).
  const free = uncapped(text);
  if (WAIT_SCRIPT.test(free)) return 'a wait script (its name says wait or watch; its loop is hidden from this guard)';
  if (CI_WATCH.test(free)) return 'a CI watch (gh pr checks --watch or gh run watch)';
  if (WATCH_CMD.test(free)) return 'a watch command (it reruns until stopped)';
  if (FOLLOW.test(free)) return 'a file or log follow (tail -f, logs -f, journalctl -f or Get-Content -Wait runs until stopped)';
  if (waitsOnProcess(text)) return 'Wait-Process with no -Timeout of 60 s or less';
  if (SET_INTERVAL.test(text) && !INTERVAL_END.test(text)) return 'a setInterval that is never cleared (it runs until stopped)';
  // A loop under `timeout N` (N over the limit) ends at N, so the deny names the cap, not "open-ended" (QA-WG-CAPLOOP).
  const capped = Number.isFinite(cap) ? `, capped at ${Math.round(cap)} s by its timeout` : '';
  if (OPEN_LOOP.test(free) && CI_POLL.test(free)) return capped ? `a loop that polls CI${capped}` : 'an open-ended loop that polls CI';
  // An open-ended loop that sleeps at all never ends on its own, whatever the sleep's argument (`sleep $n`).
  if (OPEN_LOOP.test(free) && SLEEP_WORD.test(free)) return capped ? `a loop that sleeps${capped}` : 'an open-ended loop that sleeps';
  if (!sleepSeconds(text)) return '';
  const total = loopSleep(text);
  if (total <= LIMIT) return '';
  // An endless sleep (`sleep infinity`, a loop that never stops) has no seconds to name.
  if (!Number.isFinite(total)) return 'a sleep that never ends';
  return `about ${Math.round(total)} s of sleep`;
}

// The same CI read run again within REPEAT_MS in 1 chat, a poll split over tool calls: its key, or ''. Each
// foreground read is kept per chat in <stateDir>/wait-guard-<session>.json as { key: { at: ms, id: tool_use_id } },
// older keys dropped. Claude Code can check 1 tool call more than once (several of the guard's "if" rules match it, and
// it does not always dedupe them): a key seen under the same tool_use_id is that call, not a repeat.
const REPEAT_MS = 3 * 60 * 1000;
function repeatRead(command, session, now, stateDir, callId = '') {
  const keys = ciReads(command);
  if (!keys.length || !session || !stateDir) return '';
  const fs = require('fs');
  const path = require('path');
  const file = path.join(stateDir, `wait-guard-${String(session).replace(/[^\w.-]/g, '_')}.json`);
  let seen = {};
  try { seen = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { seen = {}; }
  // Valid JSON that is no plain object (a number, a string, an array) is an empty state too, so it is rewritten (QA-WG-STATE).
  if (!seen || typeof seen !== 'object' || Array.isArray(seen)) seen = {};
  // A number is the older { key: ms } form.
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

// A chat's keys live REPEAT_MS, so its state file is dead long before a day passes, yet nothing else deletes it:
// turn-start.js purges by extension and keeps every .json. Delete other chats' wait-guard-<session>.json files idle
// for a day (QA-WG-STATEPRUNE); the deny log (.jsonl) and other hooks' files stay. Best effort.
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
  // A cap does not fix a CI poll: it only makes it shorter.
  const ci = /CI read/.test(why);
  // merge-when-green.mjs is denied under any timeout cap, so its hint offers none (QA-WG2).
  const cap = ci ? 'or read CI once, without a sleep, and do other work before reading it again'
    : /merge-when-green/.test(why) ? 'never in the foreground, a timeout cap included'
    : tool === 'PowerShell' ? 'or keep the wait at 60 s or less' : 'or cap it with timeout 60';
  return [
    `Foreground wait denied: ${why}. No part of this command ran.`,
    'For a PR in the main chat: run gh pr checks <pr> --watch with run_in_background, then start the next item or end the turn with 1 progress line; merge when it ends green.',
    'In an agent: end at "PR opened" and report the PR number; the main chat merges it.',
    `Fix: run this command with run_in_background (or use the Monitor tool), ${cap}.`,
  ].join('\n');
}

// Each deny as 1 JSON line in <stateDir>/wait-guard-denies.jsonl, the last DENY_KEEP only: the tool name and input keys
// Claude Code really sent show which call shape a deny came from (: a Monitor watch denied in a live session
// although its replayed input passes). The command is cut to 300 characters. Best effort, never blocks the hook.
const DENY_KEEP = 50;
// Claude Code starts 1 hook process per matching "if" rule, all at once, so 1 call was logged up to 13 times and pushed
// real denies out of the log (QA-WG-DENYONCE). The first run to create <stateDir>/wait-guard-deny-ids/<tool_use_id>
// (an exclusive create, safe across processes) logs the call; the others skip. The last DENY_KEEP ids are kept.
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
  // A replay script that feeds old commands through run sets AI_HOOK_REPLAY=1, so its denies stay out of the live log.
  if (!stateDir || process.env.AI_HOOK_REPLAY === '1') return;
  try {
    const fs = require('fs');
    const path = require('path');
    if (!firstDenyOf(data.tool_use_id, stateDir, fs, path)) return;
    const ti = data.tool_input && typeof data.tool_input === 'object' ? data.tool_input : {};
    const file = path.join(stateDir, 'wait-guard-denies.jsonl');
    const line = JSON.stringify({ at: new Date(Date.now()).toISOString(), tool_name: data.tool_name || '',
      // The whole command up to 4,000 characters: a cut at 300 lost the part that caused the deny (QA-WG-DENYLOGFULL).
      keys: Object.keys(ti), command: String(ti.command || '').slice(0, 4000), why: String(why).slice(0, 200),
      // The session and folder tell a live deny from a script that replays old commands through run: 17 replayed
      // denies of 2-day-old commands once read as live ones (QA-WG-DENYLOGSESSION).
      session: String(data.session_id || '').slice(0, 80), cwd: String(data.cwd || '').slice(0, 300) });
    let lines = [];
    try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch (_) { lines = []; }
    lines.push(line);
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(file, lines.slice(-DENY_KEEP).join('\n') + '\n');
  } catch (_) { /* the log is best effort */ }
}

// Whether the tool call this input checks is a Monitor call, read from the end of the session transcript: the assistant
// entry holding the tool_use with this tool_use_id. Reads at most the last 1 MB, and only before a deny.
const TRANSCRIPT_TAIL = 1024 * 1024;
// The last TRANSCRIPT_TAIL bytes of the session transcript as lines; throws when there is none.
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

// 1 background job per turn: every background job wakes a new turn when it ends, and job-started turns
// outnumbered typed prompts (1,980 against 1,669). A 2nd background start while the 1st still runs gets a note (never a
// deny) to chain it into the 1st job's command or wait for its notice.
const ONE_JOB_NOTE = '1 background job is already running: chain this into 1 command with it, or wait for its notice.';
// Whether a tool_use starts a background job by its input: Bash or PowerShell with run_in_background, or an Agent (old
// name Task), which runs in the background unless run_in_background is false. A Monitor call has its own timeout_ms.
function startsJob(name, input) {
  const ti = input && typeof input === 'object' ? input : {};
  if (/^(Bash|PowerShell)$/.test(name || '')) return ti.run_in_background === true && ti.timeout_ms === undefined;
  return /^(Agent|Task)$/.test(name || '') && ti.run_in_background !== false;
}
// Whether a tool result shows a job launched: a Bash background task id or an async Agent.
function launched(result, entry) {
  const r = entry && entry.toolUseResult && typeof entry.toolUseResult === 'object' ? entry.toolUseResult : {};
  if (result.is_error) return false;
  if (r.backgroundTaskId || r.isAsync || r.status === 'async_launched') return true;
  const text = typeof result.content === 'string' ? result.content : JSON.stringify(result.content || '');
  return /running in background with ID|Async agent launched/i.test(text);
}
// The tool_use ids of this turn's background jobs that still run, read from the transcript tail, the current call left
// out. A turn starts at the last user line with string content (a typed prompt or a notice that woke Claude). A job has
// started when its result shows a launch, or when it has no result yet (a call beside this one in the same message); a
// denied or failed start never ran. It has ended when any line (a queued notice, a user line or a notice absorbed mid
// turn) carries its <tool-use-id> in a task notification. Best effort: no transcript or another tool's format is none.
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
// The note for a background start while another job of this turn runs, or ''.
function oneJobNote(data) {
  const ti = data.tool_input || {};
  if (!startsJob(data.tool_name || 'Bash', ti) || !runningJobs(data).length) return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: ONE_JOB_NOTE } }) + '\n';
}

// What the hook prints for a PreToolUse input (raw JSON text): the deny line, or '' to let the call run. dispatch.js
// calls it with the Bash and PowerShell guards of one tool call in 1 process.
function run(input) {
  let data = {};
  try { data = JSON.parse(input || '{}'); } catch (_) { return ''; }
  if (!data || typeof data !== 'object') data = {};
  // An Agent start gets only the 1-job note: its prompt is no command.
  if (/^(Agent|Task)$/.test(data.tool_name || '')) return oneJobNote(data);
  if (data.tool_name && !/^(Bash|PowerShell)$/.test(data.tool_name)) return '';
  const ti = data.tool_input || {};
  // A Monitor watch runs in the background and its timeout_ms ends it. Claude Code runs the Bash guards on a Monitor
  // call too, under tool_name Bash or none, so its timeout_ms field (Bash's own cap is `timeout`) marks it.
  const background = Boolean(ti.run_in_background) || ti.timeout_ms !== undefined;
  let why = waitIn(ti.command, background);
  if (!why && !background) {
    const again = repeatRead(ti.command, data.session_id, Date.now(), require('./paths.js').STATE_DIR, data.tool_use_id);
    if (again) why = `the same CI read again within 3 min (${again.slice(0, 80)}), a poll split over tool calls`;
  }
  // A live Monitor call reaches this guard as tool_name Bash with only command and description: no timeout_ms (seen in
  // the deny log, 2026-12-05). The session transcript already holds the call, so its tool name settles it there.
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
