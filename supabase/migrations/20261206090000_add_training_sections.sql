-- Sectional lecture generation.
--
-- Lectures are now written one section at a time by /api/train/[id]/section so
-- a single provider call can never truncate the whole lecture. Each section body
-- is stored by its stable id in `sections`; `lectureText` remains the assembled
-- markdown so the training page, narration and history keep working unchanged.
--
-- `sections` is nullable on purpose: rows created before this migration have a
-- complete `lectureText` and no per-section data.

alter table public.trainings
  add column if not exists sections jsonb;
