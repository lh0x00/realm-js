# K-002 — Notifier wakeup efficiency — verdict: CONSOLIDATE into L-001
**Date**: 2025-12-09

## Analysis
The FIXME (realm_coordinator.cpp:757): `notify_others()` wakes notifier workers in ALL processes attached to the file, not just the committing process's counterpart. Cost model: every commit → N process wakeups, each worker checks versions and mostly sleeps again.

**Key insight from deployment reality**: realm-js production targets (mobile apps, Node services) are overwhelmingly **single-process per Realm file**. In single-process use, wake-all ≡ wake-one — the inefficiency does not exist. Multi-process configurations exist (Electron main+renderer, some Node clusters) but are the minority case, and even there N is small (2-3), so the absolute cost is a handful of extra futex/condvar wakeups per commit — noise compared to the commit's fsync cost (30µs-4ms).

## Verdict: NOT a standalone optimization target
The wake-all behavior only matters at high process counts that realm-js deployments don't exhibit. The REAL notifier questions (in-process pipeline cost, listener scalability, changeset redundancy) are already covered by L-001/L-002 with proper measurement. **K-002 closed as consolidated into L-001**: L-001's measurement plan gains one additional dimension — wakeup syscall counts in 1-process vs 2-process configs — and if measurements surprise (large cost), a dedicated task respawns.
