# Errors

Command failures and integration errors.

---

## [ERR-20261129-002] git-add

**Logged**: 2026-11-29T02:47:30Z
**Priority**: low
**Status**: resolved

### Summary

The managed sandbox exposed the repository worktree as writable but mounted `.git` read-only.

### Error

`fatal: Unable to create '/home/wangmi/workspace/humming/.git/index.lock': Read-only file system`

### Context

- `git add` attempted to stage the approved documentation changes.
- The permission profile allowed repository files but only read access to `.git`.

### Suggested Fix

Run the exact scoped Git staging and commit commands with approved escalation.

### Resolution

- **Resolved**: 2026-11-29T02:47:30Z
- **Notes**: Retried the scoped Git operation outside the managed sandbox.

---

## [ERR-20261129-001] apply_patch

**Logged**: 2026-11-29T02:46:08Z
**Priority**: low
**Status**: resolved

### Summary

An external documentation patch used a placeholder context line and failed verification.

### Error

`apply_patch verification failed: Failed to find expected lines in /home/wangmi/.agents/THOUGHTS.md`

### Context

- The patch combined two external files.
- The `THOUGHTS.md` hunk used `necessary-context-placeholder` instead of actual file context.

### Suggested Fix

Read the target tail and use exact stable context before applying an append patch.

### Resolution

- **Resolved**: 2026-11-29T02:46:08Z
- **Notes**: Rebuilt the patch from the actual file tail.

---
