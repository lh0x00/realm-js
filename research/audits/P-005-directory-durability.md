# P-005 — Directory-Durability Audit — COMPLETE
**Date**: 2025-12-09 · **Revision**: cccb3ca vendor submodule

## Findings
1. **No directory synchronization exists anywhere in realm-core** (grep: zero dirfd/O_DIRECTORY usage).
2. **Compaction rename chain**: tmp file written + `file.sync()` (content durable — correct), then `File::move(tmp_path, m_db_path)` rename — **no fsync of containing directory after rename**. On Linux/ext4 the rename is metadata-journal dependent; without dir fsync the rename may not survive power loss → after "successful" compaction, recovery can expose the OLD file or lose the rename. Compounds P-004 (Windows compaction already not crash-safe).
3. Same class applies to initial file creation (.realm, .lock, .management/) — first-open power-loss window, narrow but real.

## Verdict
Confirmed gap, narrow windows (compaction-time / creation-time power loss), correctness-relevant on POSIX primarily. **Spawned P-009** (fix: fsync directory after rename/creation on POSIX; investigate Apple/Windows equivalents). Not a blocker for other work.
