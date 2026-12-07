#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// PreToolUse hook on Agent (and its old name Task): a read-only Claude agent runs on Sonnet unless the call names a
// model (2026-11-25 speed plan). On the hub machine in 7 days, 412 general-purpose agents ran on Opus against 159 checker and
// fast-reader agents; Sonnet answers faster and Opus keeps writing all code.
// Sonnet is set when the call has no `model` and either the agent type is read-only by its tools (Explore, Plan,
// claude-code-guide) or a general-purpose agent's prompt asks only to read, search, check or report. A prompt that
// asks to edit, write, fix, build, commit, ship or merge keeps the session's model. Forks and agents whose own
// definition sets a model (checker, fast-reader, test-runner) are left alone.
// Compute-pool runs (pool.mjs sets COMPUTE_POOL_AGENT_MODEL from pool.json's worker agentModel; 2026-11-27 usage plan,
// option A): every Claude agent runs on that model (sonnet), a read-only one on Haiku, a call naming opus or fable
// included. A call naming haiku or sonnet keeps it, and a fork keeps the run's model (the Agent tool ignores it there).
'use strict';
const READ_ONLY_TYPES = /^(Explore|Plan|claude-code-guide)$/;
const GENERAL_TYPES = /^(general-purpose|claude)$/;
// Read-only types that need no judgment: Haiku in pool runs. Plan, checker and test-runner get the pool's model.
const POOL_HAIKU_TYPES = /^(Explore|claude-code-guide|fast-reader)$/;
const CHEAP = /haiku|sonnet/i;
// Words that mean the agent will change something. Checked on the prompt with quoted text and code spans left out.
// Git work counts too: resolving conflicts, landing a PR, autofix, rebase, squash, cherry-pick, staging files.
// The -ing forms count too ("You are implementing…", "Start by editing…"); past forms do not ("Find who added it").
// Adjust, tweak, append, tune and harden count; enable, disable and correct only before a named thing ("enable the
// flag"), so "hooks that enable logging" and "is the output correct" stay read-only (QA-AM3).
// "Set X to Y", comment out, put, port (as a command), translate, increase, decrease and turn on/off count too (QA-AM-VERBS).
// The noun "commit" ("the last commit", "which commit") names a thing, not a request (QA-AM-NOUN-COMMIT).
// Filing, closing or reopening an issue or PR and running migrations write too; "how close", "which file" stay (QA-AM-GHWRITE).
// Approving, labeling, assigning, commenting on, locking or transferring an issue or PR, rerunning or cancelling a run,
// sending a message and dropping, seeding, resetting or pruning data write too, before a named thing (QA-AM-GHWRITE2);
// "comment on the design" or "reply to the question" is an opinion, not a GitHub write (QA-AM-COMMENT).
// Refactoring verbs count too: simplify, optimize, deduplicate, rework, consolidate and the like anywhere; extract only
// before a helper, function or the like; inline, wrap, swap, pin, document, drop, mock, improve only as a command at a
// sentence start, so "Extract the error lines from the log" and "the drop in speed" stay read-only (QA-AM-REFACTOR).
const WRITES = /\b(edit|edits|write|writes|rewrite|fix|fixes|implement|build|refactor|(?<!\b(?:the|last|this|that|which|each|every|first|latest|previous|its|my|your|one)\s+)commit|push|ship|merge|deploy|release|install|uninstall|create|add|remove|delete|rename|update|change|modify|patch|migrate|apply|replace|replaces|insert|inserts|convert|converts|save|saves|overwrite|overwrites|upgrade|upgrades|downgrade|downgrades|bump|bumps|scaffold|scaffolds|open (?:a |the )?(?:pr|pull request|issue)|(?<!\b(?:which|what|the|a|this|that|each|every|its|my|one|same)\s+)file(?= (?:(?:a|an|the|this|that|its|my) )?(?:issues?|bugs?|tickets?)\b)|(?:close|closes|reopen|reopens)(?= (?:(?:a|an|the|this|that|its|my) )?(?:issues?\b|prs?\b|pull requests?\b|tickets?\b|#?\d))|run (?:the |all |any |pending )?migrations?|(?:approve|label|assign|archive|lock|unlock|transfer|dismiss|trigger|rerun|re-run|cancel|send|drop|seed|reset|prune)(?= (?:(?:the|this|that|these|those|a|an|every|all|any|its|my) )?(?:[\w-]+ )?(?:issues?|prs?|pull requests?|#?\d+|reviews?|workflows?|jobs?|runs?|repos?|repositories|emails?|messages?|tables?|databases?|db|images?|containers?|branches?|it|them)\b)|(?:comment on|reply to)(?= (?:(?:the|this|that|a|an|its|my) )?(?:[\w-]+ )?(?:issues?|prs?|pull requests?|reviews?|comments?|threads?|commits?|discussions?|#?\d+)\b)|mark .{0,40}\bready\b|request (?:a )?reviews?|(?:stop|start)(?= (?:the|a|an|this|that|its|my) (?:servers?|services?|containers?|daemons?|apps?|jobs?|workers?)\b)|register|configure|restart|bring .* back|set up|generate|generates|move|moves|split|splits|clean ?up|cleans up|reformat|reformats|format(?= (?:every|all|each|it|them|the (?:code|files?))\b)|revert|reverts|undo|draft|drafts|wire|wires|make .{1,40} pass|resolve (?:the |all |these |any |its )?(?:merge )?conflicts|land(?= (?:the |this |that |a |my |it\b|them\b|pr\b|#?\d))|autofix|autofixes|rebase|rebases|squash|squashes|cherry-pick|cherry-picks|stage(?= (?:the |all |every |it\b|them\b|these |changes\b|files?\b))|adjust|tweak|append|tune|harden|publish|publishes|kill|kills|truncate|truncates|post(?= (?:a|an|the|it|them|this|that|to)\b)|posts(?= (?:a|an|the|it|them|this|that|to)\b)|set(?= (?:the|this|that|these|those|a|an|it|them|every|all|any|its|my)\b[^.\n]{0,60}\bto\b)|comment out|put(?= (?:the|this|that|these|those|a|an|it|them|every|all|any|its|my)\b)|(?<=^\s*|[.!?:;]\s+|\b(?:and|then|please)\s+)port(?= (?:the|this|that|these|those|a|an|it|them|every|all|any|its|my)\b)|translate|translates|increase|increases|decrease|decreases|turn (?:on|off)(?= (?:the|this|that|these|those|a|an|it|them|every|all|any|its|my)\b)|(?:enable|disable|correct)(?= (?:the|this|that|these|those|a|an|it|them|every|all|any|its|my)\b)|simplify|simplifies|optimi[sz]e|optimi[sz]es|deduplicate|deduplicates|dedupe|rework|reworks|reorder|reorders|consolidate|consolidates|unify|unifies|reword|rewords|introduce|refine|polish|streamline|restructure|rearrange|extend|extract(?= (?:(?:a|an|the|this|that|its|my) )?(?:new |shared |common )?(?:helpers?|functions?|methods?|class(?:es)?|components?|modules?|constants?|variables?|hooks?|types?|interfaces?)\b)|(?<=^\s*|[.!?:;]\s+|\b(?:and|then|please)\s+)(?:inline|wrap|swap|pin|document|drop|bundle|expand|improve|mock|hook up|port over)(?= \S))\b|\b(?:simplify|optimiz|optimis|deduplicat|rework|consolidat|reword|streamlin|restructur|inlin|adjust|tweak|append|tun|harden|publish|kill|truncat|edit|writ|rewrit|fix|implement|build|refactor|committ|push|shipp|merg|deploy|releas|install|uninstall|creat|add|remov|delet|renam|updat|chang|modify|patch|migrat|apply|replac|insert|convert|configur|restart|sav|overwrit|upgrad|downgrad|bump|scaffold|generat|mov|splitt|clean|reformatt|formatt|revert|undo|draft|wir|rebas|autofix|squash|cherry-pick)ing\b/i;

// A write word right after a negation forbids the change instead of asking for it ("do not edit anything", "without
// changing them", "never commit"), and so does a list of write words right after it ("do not edit or write",
// "never change, add or remove", "make no edits"). Any other write word in the prompt still counts.
const WRITE_WORD = `(?:${WRITES.source})`;
const NEGATED = new RegExp(
  // A bare comma continues the list only when "or", "and" or "nor" closes it ("change, add or remove"); otherwise the
  // word after it is a new request ("Do not push, fix the bug", QA-AM-COMMA).
  `\\b(?:do\\s+not|don['’]?t|never|without|nor|no)\\s+${WRITE_WORD}(?:\\s+(?:or|and|nor)\\s+${WRITE_WORD}|(?:\\s*,\\s*${WRITE_WORD})+\\s*,?\\s+(?:or|and|nor)\\s+${WRITE_WORD})*`,
  'gi'
);

function readOnlyPrompt(prompt) {
  // A quote opens after a space, an opening bracket or the start and closes before a non-word character, so an inch mark
  // ('27" monitor') never pairs with the next quote and hides the request between them (QA-AM-QUOTE).
  const text = String(prompt || '').replace(/`[^`]*`/g, ' ').replace(/(?<![^\s([{])"(?=\S)[^"\n]*"(?!\w)/g, ' ').replace(NEGATED, ' ');
  return !WRITES.test(text);
}

function poolModelFor(input, poolModel) {
  const type = input.subagent_type || 'general-purpose';
  if (type === 'fork' || CHEAP.test(String(input.model || ''))) return '';
  const readOnly = POOL_HAIKU_TYPES.test(type) || (GENERAL_TYPES.test(type) && readOnlyPrompt(input.prompt));
  return readOnly ? 'haiku' : poolModel;
}

// The model to set, or '' to leave the call as it is.
function modelFor(input, env = process.env) {
  if (!input || typeof input !== 'object') return '';
  const poolModel = String(env.COMPUTE_POOL_AGENT_MODEL || '').trim().toLowerCase();
  if (/^(sonnet|haiku|opus)$/.test(poolModel)) return poolModelFor(input, poolModel);
  if (input.model) return '';
  const type = input.subagent_type || 'general-purpose';
  if (READ_ONLY_TYPES.test(type)) return 'sonnet';
  if (GENERAL_TYPES.test(type) && readOnlyPrompt(input.prompt)) return 'sonnet';
  return '';
}

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('end', () => {
    let data = {};
    try { data = JSON.parse(raw || '{}'); } catch (_) { process.exit(0); }
    if (!data || typeof data !== 'object' || !/^(Agent|Task)$/.test(data.tool_name || '')) process.exit(0);
    const input = data.tool_input || {};
    const model = modelFor(input);
    if (model) {
      // Only a pool model modelFor accepts makes it a pool decision; an unknown one is ignored there too.
      const pool = /^(sonnet|haiku|opus)$/.test(String(process.env.COMPUTE_POOL_AGENT_MODEL || '').trim().toLowerCase());
      const why = pool ? 'Compute-pool run' : 'Read-only Claude agent';
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
        permissionDecisionReason: `${why}: Claude agent runs on ${model} (agent-model.js)`, updatedInput: { ...input, model } } }) + '\n');
    }
    process.exit(0);
  });
}
module.exports = { modelFor, readOnlyPrompt };
