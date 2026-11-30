# Learnings

Corrections, insights, and knowledge gaps.

**Categories**: correction | insight | knowledge_gap | best_practice

---

## [LRN-20261130-001] correction

**Logged**: 2026-11-30T14:08:13Z
**Priority**: medium
**Status**: pending
**Area**: docs

### Summary

After a GitHub push, report the remote branch, direct commit URL, and whether the commit reached the default branch.

### Details

The Humming commits were present on `wangmi/acp-sdk-tool-call-panels`, but the completion message only reported the short SHA. The user checked the default `main` history and reasonably concluded that the push was missing.

### Suggested Action

Add an approved GitHub workflow rule that requires repository, remote branch, direct commit link, and default-branch or PR status in every push report.

### Metadata

- Source: user_feedback
- Related Files: `/home/wangmi/.agents/skills/github/SKILL.md`
- Tags: github, push, branch, handoff

---
