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

## [ERR-20261130-001] codex-global-update

**Logged**: 2026-11-30T14:39:14Z
**Priority**: high
**Status**: resolved

### Summary

Updating the global Codex CLI while the active Codex session was still using it removed that session's sandbox helper.

### Error

`Failed to create unified exec process: No such file or directory (os error 2)`

### Context

- WSL global `@openai/codex` was upgraded in place during an active Humming Codex turn.
- Sandboxed commands failed afterward because the old process referenced a replaced helper path.
- Escalated commands still worked and a Humming restart loads the new installation.

### Suggested Fix

For future Codex CLI upgrades, arrange the final restart before replacing the active installation, or continue only through an execution path independent of that installation.

### Resolution

- **Resolved**: 2026-11-30T14:39:14Z
- **Notes**: Completed verification with controlled escalated commands and scheduled a final Humming restart.

---

## [ERR-20261130-002] windows-npm-offline-update

**Logged**: 2026-11-30T14:39:14Z
**Priority**: medium
**Status**: resolved

### Summary

Windows npm could not reliably use the official registry, and offline installs initially read stale scope metadata from the enterprise mirror.

### Error

`ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE`, followed by `ETARGET` for packages present only in newer official metadata.

### Context

- Online Windows npm requests repeatedly failed TLS handshakes.
- WSL successfully populated the Windows cache with Windows x64 packages.
- Offline commands still needed explicit official registry overrides for every scoped dependency.

### Suggested Fix

When preparing an offline Windows ACP update, pass official registry overrides for `@agentclientprotocol`, `@openai`, `@github`, `@anthropic-ai`, and `@modelcontextprotocol` during both cache preparation and Windows installation.

### Resolution

- **Resolved**: 2026-11-30T14:39:14Z
- **Notes**: The scope-complete offline install succeeded, Windows Humming rebuilt, and all Agent capability probes passed.

---
