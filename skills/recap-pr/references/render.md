<!-- SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com> -->
<!-- SPDX-License-Identifier: LicenseRef-Solarity-AI-Use -->
# Rendering the visual

Read in SKILL.md's section 3, before rendering the visual.

Use the first rung that works: (1) `mcp__visualize__read_me` (module `mockup`, plus `diagram` only when the visual also needs it; call `read_me` at most once per chat, again only for a module this chat has not loaded; `platform: mobile` if the client is mobile) then `mcp__visualize__show_widget` — load via `ToolSearch` if deferred, don't narrate `read_me`, and where `read_me`'s rules differ from this skill's Layout and Design, follow this skill; (2) an `Artifact` page (load `artifact-design` first, and `dataviz` before any chart); (3) a Markdown card with a checks table. Before publishing an `Artifact` page, leave out secrets, personal data (e-mail addresses, names other than git author names or handles), absolute local paths, non-public hostnames and verbatim excerpts of session transcripts; cite a session by its title and date only.

Layout, as one card: **Header** (#number, title, author, base ← head, age, link) with a large **verdict badge** → **KPI row** (files, +/−, commits, checks passed of those that ran, plus any skipped or not verifiable (e.g. "9/9 · 7 skipped"), unresolved threads) → **Changes** groups → **Checks** list with status dots → **Reviews** (decision, reviewers, unresolved threads) → **Risks** (file:line) → **To merge** footer (the merge or close date for a merged or closed PR).
Design: theme CSS variables (light + dark); verdict color = accent for ready, neutral for draft, merged or closed, warning for needs work/blocked; no paragraphs; legible at narrow widths. `title`: `recap_pr_<number>`.
