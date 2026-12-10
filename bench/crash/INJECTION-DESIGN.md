# Fault-injection harness design (Q-003 phase 2 — validates P-008, G-001 ordering, P-002 chain)
## Layer 1: syscall-failure injection (validates P-008 error recovery)
macOS: DYLD_INSERT_LIBRARIES interposition shim (C) overriding fsync/msync/F_BARRIERFSYNC-fcntl:
- env-controlled: REALM_FAIL_AT_COMMIT=n (fail the nth sync call with EIO), REALM_FAIL_RATE, REALM_FAIL_ONCE
- validate: commit throws → write mutex released (second writer proceeds) → instance closes cleanly → reopen consistent
Linux: same via LD_PRELOAD. Windows: DLL injection — deferred (CI).
## Layer 2: write-reordering shim (validates G-001 ordering restoration)
Interpose pwrite/fsync/F_BARRIERFSYNC for the test file only:
- buffer all writes; at each barrier flush buffered writes in REVERSE order (worst-case reorder) or randomized order; never reorder across barriers
- pre-fix expectation: ciphertext can persist before IV → recovery failure reproducible
- post-fix requirement: ALL reorderings within barrier intervals must recover cleanly — that is the correctness theorem of PATCH 0002
- power-loss simulation: after random commit sequence + reorder replay, kill; verify committed-prefix integrity
## Layer 3: crash-point matrix (extends v1 process-kill)
kill points: post-writeout-pre-sync / mid-sync / post-selector-flip / during-init (sub-matrix) × {plain, encrypted} × commit sizes
Success criteria (both layers): committed-prefix integrity, no partial records, ambiguous-commit contract documented behavior
