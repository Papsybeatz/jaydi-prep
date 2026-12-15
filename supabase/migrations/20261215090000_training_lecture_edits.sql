-- Lecture editing and audio staleness.
--
-- Users can rewrite a lecture by hand before narrating it. Editing is free and
-- never touches the stored audio, so the page needs to know when the text last
-- changed and when the current narration was produced. Both columns are
-- nullable: rows written by the section pipeline and audio narrated before this
-- migration simply have no timestamp.
--
-- Idempotent so it is safe to run by hand more than once.

alter table public.trainings add column if not exists "lectureEditedAt" timestamptz;
alter table public.trainings add column if not exists "audioGeneratedAt" timestamptz;

comment on column public.trainings."lectureEditedAt" is
  'When the owner last hand-edited lectureText. Set means the row is complete even though sections is empty.';
comment on column public.trainings."audioGeneratedAt" is
  'When the current narration was finalised; compared with lectureEditedAt to flag stale audio.';
