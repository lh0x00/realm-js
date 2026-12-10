# P-007 — Multi-process reset_file race — investigation verdict
**Date**: 2025-12-09 · **Status**: VERDICT — exploitability confirmed-by-analysis, fix requires interprocess-lock redesign (spawned implementation scope, not attempted this session)

## Mechanism (verified in source, pinned revision)
`Realm::reset_file` (shared_realm.cpp:279, HardResetFile/SoftResetFile schema modes) calls
`RealmCoordinator::delete_and_reopen()` which does: close() -> `File::remove(path)` -> open_db()
**without holding any interprocess lock** across the delete+recreate sequence.

## Corruption vector (analysis)
On POSIX, unlinking a file that another process holds open orphans the inode rather than
removing it. Two processes racing reset/open therefore diverge silently: the process that
already had the file open keeps writing the ORPHANED inode; the resetting process creates
and writes a NEW inode at the same path. Both believe they share one database. Data written
to the orphan is invisible to the other process and lost on close — silent divergence,
worse than a detectable failure. Interleavings of two concurrent resets can additionally
delete each other's freshly initialized files.

## Exposure conditions
- Requires HardResetFile/SoftResetFile schema mode (public config) AND concurrent first-open
  or schema-mismatch-reset timing across processes. Real production topology: iOS app +
  extension sharing an app-group container, simultaneous upgrade rollout.
- Single-process multi-thread use is protected by m_realm_mutex.

## Remediation design (not implemented)
The .lock file is NOT deleted during reset, so the interprocess write mutex it carries is
the correct serialization primitive: acquire the interprocess write mutex BEFORE close()
and hold it across delete+reopen. Complications requiring careful design:
- close() tears down the DB object through which the mutex is reached — the lock must be
  taken at the coordinator level before teardown, using the lock file directly.
- Other processes mid-transaction on the old file cannot be forced off it; they must
  detect the reset (generation mismatch) and reopen — the protocol for this does not exist.
- Verdict: correct fix is a multi-process reset protocol, not a local patch. Effort: Medium-Large.

## Interim mitigation recommendation
Document HardResetFile/SoftResetFile as single-process-safe only; apps using reset modes
in multi-process topologies must serialize opens externally (app-level file lock).
