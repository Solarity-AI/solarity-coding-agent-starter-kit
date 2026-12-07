---
name: recap-answer
description: "Turn my previous answer (not a file, article or PR) into one clear visual plus a 1-line takeaway. Use for summarize, visualize, TL;DR or 'recap that', even for a short answer."
argument-hint: "[part to focus on]"
---
<!-- SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com> -->
<!-- SPDX-License-Identifier: LicenseRef-Solarity-AI-Use -->

# Recap: the last answer as one visual

Turn the assistant's **most recent substantive answer** into a single visual a reader grasps in 10 seconds, plus a 1-line takeaway.

**Arguments** (from `ARGUMENTS: …` below or the user's message): a phrase such as `the plan part` narrows the recap to that part. None → the whole answer. No part matches → say so in one line and stop.

## 1. Find the source

- The last assistant answer before this request: its final message text plus any results it reported; ignore tool noise.
- Already a visual → don't redraw it; produce a takeaway card instead (takeaway, what it settled, what it left open). No prior answer → say so in one line and stop.

## 2. Extract, faithfully

- **Headline**: the single takeaway, ≤ 12 words.
- **3–7 key items** (fewer if the answer or the focused part holds fewer — never pad): steps, options, findings, files or decisions; merge or drop the rest.
- **Status, kept honest**: *done/verified* vs *assumed/unverified* vs *open/blocked* vs *proposed* (a plan is not a result). Never upgrade an assumption into a fact.
- **Open items**: questions, risks or next steps the answer left to the user.
- No new claims, numbers or advice; digits for quantities; exact names for files, commands and routes; labels ≤ 5 words beat sentences.

## 3. Pick the form that matches the answer's shape

| The answer was mostly… | Draw |
|---|---|
| A sequence, plan or pipeline | Left→right (or top→down) flow with numbered steps |
| A comparison or set of options | Side-by-side cards, the recommended one highlighted |
| A work report (changes, checks) | Status board: Done ✓ / Verified / Unverified / Open |
| How a system works | Hub-and-spoke or layered diagram |
| Numbers, metrics, before/after | Chart — bar for comparison, line for trend |
| A decision or verdict | Verdict card: decision, 3 reasons, 1 risk |

One visual, one idea. If two shapes compete, choose the one that carries the headline.

## 4. Render

Use the first rung that works: (1) `mcp__visualize__read_me` (the one module matching the form: `diagram`, `chart`, `data_viz` or `mockup`; call `read_me` at most once per chat, again only for a module this chat has not loaded; `platform: mobile` if the client is mobile) then `mcp__visualize__show_widget` — load via `ToolSearch` if deferred, don't narrate `read_me`, and where `read_me`'s rules differ from this skill's Layout and Design, follow this skill; (2) an `Artifact` page (load `artifact-design` first, and `dataviz` before any chart), also when the user wants to share it; (3) a compact Mermaid block or a clean Markdown table in chat. Before publishing an `Artifact` page, leave out secrets, personal data (e-mail addresses, names other than git author names or handles), absolute local paths, non-public hostnames and verbatim excerpts of session transcripts; cite a session by its title and date only.

Design: headline large at the top, items below, open items in a visually distinct footer strip; theme CSS variables so light and dark both work; one accent for the highlight, muted for unverified, a warning tone only for real risks; ≤ ~7 boxes, no paragraphs, legible at narrow widths. `title`: `recap_answer_<topic>` (specific snake_case).

## 5. Reply in chat

**1–2 lines**: the headline, and the single most important open item if there is one. Beyond those two, don't repeat the visual's contents.

## Sibling skills

Before pointing the user to another recap skill, read `references/recap-family.md`.

---

Part of the Solarity AI Coding Agent Starter Kit · https://solarityai.com
