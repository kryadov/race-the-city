# Rooftop Clutter (AC units, vents, pipes, chimneys, antennas) Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement task-by-task. Steps use `- [ ]`.

**Goal:** Dress city roofs with a few low-poly rooftop objects so the city reads well from the air (plane/helicopter), without measurable frame-time cost.

**Architecture:** Deterministic layout per building footprint/height → a bounded set of placement records → 3–4 shared low-poly geometries/materials rendered as per-tile `InstancedMesh` batches (reusing `src/world/tile.ts` buckets/culler and the existing instanced-prop patterns in `src/world/props.ts`). No standalone mesh per object, no per-building draw call.

**Tech Stack:** TypeScript strict, Three.js, Vitest. Target release: 0.153.0.

**Spec/constraint source:** user request 2026-12-19 ("flat roofs look ugly from the air; add a few objects — AC units, pipes, etc.; performance must not drop") + AGENTS.md neon/instancing invariants.

## Global Constraints
- Strict TS, `npm test` + `npx tsc --noEmit` green, `npm run build` clean, `npm run boot-check`.
- One coordinate frame (world XZ, +Y up); objects sit on the roof top computed from the same `provider.heightAt`/building roof height as the building mesh.
- Instanced meshes only; shared geometry/material; never `vertexColors: true` on InstancedMesh; `computeBoundingSphere()` after setting matrices; `userData.tile = true`; tiles live under the same layer group passed to `theme.setWorld` so neon flips/hides them and disposal reaches them.
- No per-frame generation/allocations; generation is load-time and deterministic (seeded from footprint/height).
- Budgets: at most N objects per building (e.g. 0–4, small/short buildings 0–1) and global cap; per-tile batching only.
- Update FEATURES.md/CHANGELOG.md/version when released; tests verify behavior (counts bounded, deterministic, tiled, sit on roof top, skipped on small roofs), not exact vertex shapes.

## Tasks
1. **Pure layout generator** (`src/world/roofProps.ts`): `roofPropSpots(building, rng)` → `{ kind: 'ac'|'vent'|'chimney'|'antenna'|'skylight', x, z, rot, scale }[]`; seeded from footprint + height; skip footprints < area threshold; keep objects inside a shrunk inset of the roof polygon; bounded per building; unit tests for determinism, bounds/inset, small-roof skip, caps.
2. **Models + instanced tile builder** (`src/world/roofProps.ts` / new builder in `buildings.ts` or separate `roofClutter.ts`): 3–4 shared low-poly geos/materials for AC box (grille), vent pipe, chimney, antenna; bucket spots by `tileIndex(x,z)`; per tile/kind `InstancedMesh` with matrices on roof top `roofY`, computed bounding spheres, `userData.tile = true`; tests for tile split, instance count preservation, shared material/geometry, instance bounds.
3. **Wire into city build**: call builder in `main.ts` loadCity near buildings, add to world layers/theme (neon) and disposal; ensure spawned/placed only on buildings with valid roof; test/verify no extra colliders needed (decorative; optional tiny colliders skipped to protect landing).
4. **Perf check**: add `?perf=1` / `perf-check.mjs` demo/dense city measurement before/after; confirm draw calls increase by at most ~kinds × visible roof tiles near camera (fog-culled) and frame time within noise; measure with `node scripts/perf-check.mjs demo 1500 60`.
5. **Docs/release 0.153.0**: FEATURES (city view rooftops dressed), CHANGELOG top entry + 👀 (fly over downtown roofs; check objects sit on roofs, look tidy, no FPS drop, neon works), bump package version, full checks, tag/release.
