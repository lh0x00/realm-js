# J-005 — bulk extraction API design (pre-implementation spec)
**Date**: 2025-12-09 · **Status**: design spec — ready for implementation

## Justification (measured, J-001)
- per-property crossing: 58-153ns; materializing 1000 objects x 5 fields = 0.5-1ms pure boundary
- NO existing bulk path: toJSON is 7.3x WORSE than manual per-property extraction
- object-heavy read shapes (message lists, browse UIs) are boundary-dominated, not engine-dominated

## Proposed API (minimal surface)
```ts
// on Results<T> — single native pass, column-major extraction
results.plainValues(): unknown[][]   // rows as plain arrays, schema-ordered fields
// or field-projected variant:
results.plainValues(fields: string[]): unknown[][]
```
Semantics: evaluates/iterates at current version; type mapping identical to per-property
access (int->number/BigInt per existing rules, strings copied utf8, objects -> primary
key or nested array TBD-cut). NOT live — snapshot semantics, documented.

## Implementation path (mirrors writeAsync layering)
1. core: no changes needed — Obj::get_any per cell is fine INSIDE one native pass;
   the win is crossing elimination, not access elimination
2. bindgen: helper on the js spec-only helper class (same pattern as writeAsync):
   iterate TableView/Results + extract rows into Napi arrays in one crossing
3. TS: thin wrapper on Results
4. validation: correctness parity vs per-property extraction (all types); perf target
   5-10x on 1000x5 shape; memory-bound check on 100k rows

## Expected gain arithmetic
1000x5 fields: per-property 5000 crossings x ~100ns = 0.5ms vs bulk ~5000 in-process
get_any (few ns each) + one crossing ~= 0.05-0.1ms => 5-10x — matches measurement basis.
## Risks/notes
- memory pressure for very large results — document chunked iteration guidance or
  implement batched generator variant if measurements demand
- typed arrays optimization for numeric columns possible later — cut from v1
