-- Product events plus the audio infrastructure the deployed app expects.
--
-- This file is run by hand in the Supabase SQL editor, so every statement is
-- idempotent: running it twice is safe and changes nothing the second time.
--
-- Two independent parts:
--   1. public.analytics_events — first-party funnel events (teaser vs purchase)
--   2. storage bucket/policies + credit functions the app already calls
--
-- Storage policy creation can fail on projects where the SQL editor role is
-- not the owner of storage.objects ("must be owner of table objects"). That
-- part is isolated in a DO block so the table and functions still get created.

-- ---------------------------------------------------------------------------
-- 1. analytics_events
-- ---------------------------------------------------------------------------

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  training_id uuid null,
  event text not null,
  metadata jsonb null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists analytics_events_user_created_at_idx
  on public.analytics_events (user_id, created_at desc);

create index if not exists analytics_events_event_created_at_idx
  on public.analytics_events (event, created_at desc);

alter table public.analytics_events enable row level security;

revoke all privileges on table public.analytics_events from anon;
grant insert, select on table public.analytics_events to authenticated;

drop policy if exists "Users can insert their own analytics events" on public.analytics_events;
create policy "Users can insert their own analytics events"
  on public.analytics_events
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can read their own analytics events" on public.analytics_events;
create policy "Users can read their own analytics events"
  on public.analytics_events
  for select
  to authenticated
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 2. Audio storage + credits
-- ---------------------------------------------------------------------------

do $$
begin
  -- Private bucket: no public read. Playback is signed URLs only.
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('training-audio', 'training-audio', false, 52428800, array['audio/mpeg'])
  on conflict (id) do nothing;

  -- Objects are stored as <user_id>/<training_id>.mp3 (and -teaser.mp3), so the
  -- first path segment is the owner. Users can only touch their own folder.
  drop policy if exists "Users can upload their own training audio" on storage.objects;
  create policy "Users can upload their own training audio"
    on storage.objects
    for insert
    to authenticated
    with check (
      bucket_id = 'training-audio'
      and (storage.foldername(name))[1] = auth.uid()::text
    );

  drop policy if exists "Users can read their own training audio" on storage.objects;
  create policy "Users can read their own training audio"
    on storage.objects
    for select
    to authenticated
    using (
      bucket_id = 'training-audio'
      and (storage.foldername(name))[1] = auth.uid()::text
    );

  drop policy if exists "Users can update their own training audio" on storage.objects;
  create policy "Users can update their own training audio"
    on storage.objects
    for update
    to authenticated
    using (
      bucket_id = 'training-audio'
      and (storage.foldername(name))[1] = auth.uid()::text
    )
    with check (
      bucket_id = 'training-audio'
      and (storage.foldername(name))[1] = auth.uid()::text
    );

  drop policy if exists "Users can delete their own training audio" on storage.objects;
  create policy "Users can delete their own training audio"
    on storage.objects
    for delete
    to authenticated
    using (
      bucket_id = 'training-audio'
      and (storage.foldername(name))[1] = auth.uid()::text
    );
exception
  when others then
    raise notice 'Skipped training-audio bucket/policies: % (%)', sqlerrm, sqlstate;
end;
$$;

-- Spend one credit from the oldest pass that still has one.
-- Returns the purchase id that was charged, or NULL when nothing is available.
create or replace function public.consume_audio_credit()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  charged_id uuid;
begin
  if auth.uid() is null then
    return null;
  end if;

  with picked as (
    select p.id
    from public.purchases p
    where p.user_id = auth.uid()
      and p.status = 'paid'
      and p.credits_remaining > 0
    order by p.created_at asc
    limit 1
    for update skip locked
  )
  update public.purchases p
    set credits_remaining = p.credits_remaining - 1
    from picked
    where p.id = picked.id
    returning p.id into charged_id;

  return charged_id;
end;
$$;

-- Give a credit back when narration fails after it was charged, so a provider
-- outage never costs the user a pass.
create or replace function public.refund_audio_credit(p_purchase_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  remaining integer;
begin
  if auth.uid() is null then
    return -1;
  end if;

  update public.purchases
    set credits_remaining = credits_remaining + 1
    where id = p_purchase_id
      and user_id = auth.uid()
      and status = 'paid'
    returning credits_remaining into remaining;

  return coalesce(remaining, -1);
end;
$$;

revoke all on function public.consume_audio_credit() from public;
revoke all on function public.refund_audio_credit(uuid) from public;
grant execute on function public.consume_audio_credit() to authenticated;
grant execute on function public.refund_audio_credit(uuid) to authenticated;
