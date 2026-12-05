# @howaboua/pi-skills

## 0.0.29

- Bundled updates:

  - **@howaboua/pi-skill-harness-and-agent-engineering**: Agent Tool Design, Prompt Caching, and Harness Checklist now recommend `{}` for deferred tool discovery.

## 0.0.28

- Bundled updates:

  - **@howaboua/pi-skill-code**:

    - Narrowed skill activation: `code-review` applies to reviewing changes, and `codebase-hygiene` applies to changing maintained code.
    - Updated guidance for focused review, dependency changes, read-only reference checkouts and disposable scratchpads.

  - **@howaboua/pi-skill-foundations**:

    - Added `writing` for prose and interface copy, including telegraphic style, and `non-code-review` for documents, plans and designs.
    - Narrowed `communication` to conversation, investigation reports and teaching.
    - Updated `agents-md` and `skill-creator` to add guidance only where it changes behaviour.

  - **@howaboua/pi-skill-harness-and-agent-engineering**:

    - Updated session diagnosis and prompt-cache guidance to verify the live session, trace the first cache miss, and distinguish cache hits from continuation and prewarm.
    - Updated extension design guidance on when to add tools and how to measure startup cost without sacrificing task success.
    - Tool design now requires signalling failures through the host's error mechanism.

## 0.0.27

- Include bundled package updates:

  - @howaboua/pi-skill-harness-and-agent-engineering: Pi extension guidance now recommends native schema builders and validation.

## 0.0.26

- Include bundled package updates:

  - @howaboua/pi-skill-code: Removed the manual Codex PR review request template from repository-delivery guidance.

## 0.0.25

- Include bundled package updates:

  - @howaboua/pi-skill-harness-and-agent-engineering: Clarified help-backed tool design: ignore unused presentation hints without weakening validation of meaningful arguments.

## 0.0.24

- Include bundled package updates:

  - @howaboua/pi-skill-harness-and-agent-engineering: Clarified outcome-focused tool errors and agent-appropriate recovery, overlapping tool avoidance, and cache-safe on-demand guidance.

## 0.0.23

- Include bundled package updates:

  - @howaboua/pi-skill-harness-and-agent-engineering: Harness audits now stay within the requested workflow, reuse supplied context and measure startup overhead only when in scope. Tool-design guidance now prefers on-demand help for unfamiliar multi-action or state-dependent tools, while preserving familiar native contracts and simple schemas.

## 0.0.22

- Include bundled package updates:

  - @howaboua/pi-skill-foundations: Communication guidance now uses a shorter baseline, rejects stock banter and checks apparent contradictions before conceding a mistake.
  - @howaboua/pi-skill-harness-and-agent-engineering: Harness skills now use shorter, evidence-led guidance. - Extension design now selects validation by the changed behavior and reuses existing measurement tools for wording edits. - Instruction calibration now checks one-shot outputs against current APIs, distinguishes instruction size from task-cost savings, and completes delegated evaluations without approval between probes. - Prompt-caching guidance now starts from the affected transition and provider-reported usage. - Tool-design guidance now requires a retrieval path for potentially needed truncated output.

## 0.0.21

- Include bundled package updates:

  - @howaboua/pi-skill-harness-and-agent-engineering: Refine agent tool design guidance around live route evidence, real caller decisions, and concise positive field instructions.

## 0.0.20

- Include bundled package updates:

  - @howaboua/pi-skill-code: Scratchpad guidance now keeps one-off checks temporary and deletes their artifacts after use. Persistent projects require an explicit request to retain them.
  - @howaboua/pi-skill-harness-and-agent-engineering: Agent tool design now rejects bloated contracts across the assembled prompt, including inherited text and duplicated metadata.

## 0.0.19

- Include bundled package updates:

  - @howaboua/pi-skill-code: Added React hygiene guidance for state, effects, identity, rendering, and framework ownership.
  - @howaboua/pi-skill-foundations: Updated communication guidance for concise conversation, writing, teaching, and non-code review.

## 0.0.18

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-chrome-cdp: Give Chrome CDP agents bounded snapshots and screenshots with non-aliasing reusable element references, broader ARIA control support, targeted search, serialized daemon commands, released remote object handles, revalidated native clicks, identity-safe referenced-field input, Shadow DOM support, actionable timeout recovery, and reliable linked CLI execution.

## 0.0.17

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-code: Publish rebuilt portable skills in category packages.
  - @howaboua/pi-skill-foundations: Publish rebuilt portable skills in category packages.
  - @howaboua/pi-skill-harness-and-agent-engineering: Publish rebuilt portable skills in category packages.
  - @howaboua/pi-skill-adversarial-qa: Remove retired bundled skill.
  - @howaboua/pi-skill-agent-native-hardening: Remove retired bundled skill.
  - @howaboua/pi-skill-agents-md: Remove retired bundled skill.
  - @howaboua/pi-skill-anti-ai-copy: Remove retired bundled skill.
  - @howaboua/pi-skill-codex-prompt-caching: Remove retired bundled skill.
  - @howaboua/pi-skill-gh-issue-pr-flow: Remove retired bundled skill.
  - @howaboua/pi-skill-gh-stack: Remove retired bundled skill.
  - @howaboua/pi-skill-model-facing-api-design: Remove retired bundled skill.
  - @howaboua/pi-skill-project-reference-research: Remove retired bundled skill.
  - @howaboua/pi-skill-skill-creator: Remove retired bundled skill.

## 0.0.16

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-gh-stack:
    - Add tested noninteractive command guidance.
    - Lazy-load command and recovery references.
    - Add machine-readable state contracts and issue-batch stack design.

## 0.0.15

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-gh-stack:
    - Add dependency-layer planning and noninteractive `gh-stack` workflows.
    - Cover synchronization and conflict recovery.
    - Support safe partial or whole-stack merges.

## 0.0.14

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-codex-prompt-caching:
    - Add a Codex prompt-caching skill covering GPT-5.6 caching, Codex request continuity, Pi hooks, compaction, dynamic tools, measurement, and extension review.

## 0.0.13

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Cull feature-existence and implementation-coupled tests before final PR submission, retaining only independently justified contract coverage.

## 0.0.12

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-agent-native-hardening:
    - Add execution-topology guidance for agent-navigable call stacks.
    - Measure import, initialization, startup, and bundle performance.

## 0.0.11

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-model-facing-api-design:
    - Document model-facing punctuation and token-cost hygiene.

## 0.0.10

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-agents-md:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-agent-native-hardening:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-project-reference-research:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-model-facing-api-design:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-anti-ai-copy:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-adversarial-qa:
    - Add the adversarial-qa skill for falsifying code behaviour with property, differential, mutation, and fuzz testing.
  - @howaboua/pi-skill-skill-creator:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-chrome-cdp:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.

## 0.0.9

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-chrome-cdp:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-skill-creator:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-project-reference-research:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-model-facing-api-design:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-agent-native-hardening:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-agents-md:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-anti-ai-copy:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.

## 0.0.8

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Refines the GitHub workflow into a concise, mode-routed SOP while preserving release hygiene and exhaustive Codex review guidance.
  - @howaboua/pi-skill-chrome-cdp:
    - Clarify browser authorization and reject ambiguous or non-interactable targets.
    - Verify editable focus and text insertion.
    - Improve CDP timeout guidance and deterministic new-tab startup.
  - @howaboua/pi-skill-skill-creator:
    - Refine standalone and bundled skill-creation guidance.
    - Harden the checker with Pi limits and supporting-file suggestions.
  - @howaboua/pi-skill-project-reference-research:
    - Makes subagent delegation optional in project reference research, choosing direct or delegated inspection based on repository size, task scope, and context needs.
  - @howaboua/pi-skill-model-facing-api-design:
    - Cover current-API migration gates, results, errors, truncation, and prompt metadata.
    - Improve token-helper detection and reporting.
  - @howaboua/pi-skill-agent-native-hardening:
    - Make scorecards and work lanes conditional.
    - Sharpen evidence-based architecture guidance and add dependency-safety guidance.
    - Document TypeScript 7 migration constraints.
  - @howaboua/pi-skill-agents-md:
    - Refines AGENTS.md authoring around terse scoped instructions, README separation, and proactive nested maintenance.
  - @howaboua/pi-skill-anti-ai-copy:
    - Expand the skill into universal drafting, rewriting, and prose review.
    - Add genre-aware guidance and a broader AI-writing trope reference.

## 0.0.7

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-agents-md:
    - Add the agents-md skill package.
  - @howaboua/pi-skill-skill-creator:
    - Teach skill creation to quote frontmatter descriptions and make the efficiency checker flag unsafe unquoted YAML scalars with line and caret output.
  - @howaboua/pi-skill-model-facing-api-design:
    - Add the model-facing-api-design skill package.
    - Prevent fresh sessions from recursively shrinking reused model context windows.
    - Add a default-on Proxy tools override for web search, image generation, and fast mode.

## 0.0.6

### Changes

- [#22](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/22) [`cf0ca88`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/cf0ca88feee5175cebda37043b0a0bfb5ad913d2) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Keep the review-loop advisory preface in history during summarization.
  - Send review findings as custom review messages on every path.
  - Harden Smart BTW slot bounds and answer handling.
  - Improve subdirectory context discovery from shell output.
  - Remove the missing file from the skills aggregate manifest.

## 0.0.5

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Keep sponsor-check status out of PR bodies and avoid reporting successful sponsor checks in final summaries.

## 0.0.4

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-agent-native-hardening:
    - Make the skill language-agnostic.
    - Add JavaScript/TypeScript, Python, Rust, and Go reference guidance.

## 0.0.3

### Changes

- `@howaboua/pi-skill-gh-issue-pr-flow` now documents safer file-based GitHub issue, PR, and comment body posting.

### Updated bundled packages

- `@howaboua/pi-skill-gh-issue-pr-flow@0.0.2`

## 0.0.2

### Changes

- [#6](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/6) [`e793612`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/e793612fb32a4f7e418f5d28772e6de75a5c26ad) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Fix aggregate package resource paths so Pi can load installed dependency extensions and skills.

## 0.0.1

### Changes

- [`3c8c222`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/3c8c2222bb8d907a85517dd2155f8ea77d2441fb) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Initial public release from the Howaboua Pi Stuff monorepo.
