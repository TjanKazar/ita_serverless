-- Initial schema and triggers for the serverless ad platform

create extension if not exists "pgcrypto";
create extension if not exists "pg_net";
create extension if not exists "pg_cron";

do $$
begin
  create type public.ad_status as enum ('draft', 'published', 'sold', 'archived');
exception
  when duplicate_object then null;
end $$;

do $$
begin
  create type public.ad_event_type as enum ('view', 'favorite', 'message');
exception
  when duplicate_object then null;
end $$;

do $$
begin
  create type public.notification_status as enum ('pending', 'sent', 'failed');
exception
  when duplicate_object then null;
end $$;

do $$
begin
  create type public.moderation_status as enum ('pending', 'approved', 'rejected');
exception
  when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  display_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.ads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  title text not null,
  description text,
  price numeric(12, 2) not null,
  currency text not null default 'EUR',
  category text not null,
  location text,
  status public.ad_status not null default 'draft',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  images_count integer not null default 0,
  views_count integer not null default 0,
  flags_count integer not null default 0,
  flagged boolean not null default false
);

create table if not exists public.ad_images (
  id uuid primary key default gen_random_uuid(),
  ad_id uuid not null references public.ads(id) on delete cascade,
  object_path text not null,
  created_at timestamptz not null default now()
);

alter table public.ad_images
  add constraint ad_images_object_path_key unique (object_path);

create table if not exists public.ad_events (
  id uuid primary key default gen_random_uuid(),
  ad_id uuid not null references public.ads(id) on delete cascade,
  actor_id uuid references public.profiles(user_id),
  event_type public.ad_event_type not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ad_metrics_daily (
  day date not null,
  ad_id uuid not null references public.ads(id) on delete cascade,
  views integer not null default 0,
  favorites integer not null default 0,
  messages integer not null default 0,
  primary key (day, ad_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  status public.notification_status not null default 'pending',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table if not exists public.moderation_queue (
  id uuid primary key default gen_random_uuid(),
  ad_id uuid not null references public.ads(id) on delete cascade,
  reason text not null,
  status public.moderation_status not null default 'pending',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.integration_events (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  event_type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

create index if not exists ads_status_idx on public.ads (status);
create index if not exists ads_category_idx on public.ads (category);
create index if not exists ads_created_at_idx on public.ads (created_at);
create index if not exists ad_events_ad_id_idx on public.ad_events (ad_id);
create index if not exists ad_events_created_at_idx on public.ad_events (created_at);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger ads_set_updated_at
before update on public.ads
for each row
execute function public.set_updated_at();

create or replace function public.increment_ad_views(p_ad_id uuid, p_delta integer default 1)
returns void
language sql
as $$
  update public.ads
  set views_count = views_count + p_delta
  where id = p_ad_id;
$$;

create or replace function public.increment_ad_images(p_ad_id uuid, p_delta integer default 1)
returns void
language sql
as $$
  update public.ads
  set images_count = images_count + p_delta
  where id = p_ad_id;
$$;

create or replace function public.flag_ad(p_ad_id uuid, p_reason text)
returns void
language plpgsql
security definer
as $$
begin
  update public.ads
  set flagged = true,
      flags_count = flags_count + 1
  where id = p_ad_id;

  insert into public.moderation_queue (ad_id, reason)
  values (p_ad_id, p_reason);
end;
$$;

create or replace function public.rollup_ad_metrics(target_day date)
returns void
language plpgsql
as $$
begin
  insert into public.ad_metrics_daily (day, ad_id, views, favorites, messages)
  select
    target_day,
    ad_id,
    count(*) filter (where event_type = 'view') as views,
    count(*) filter (where event_type = 'favorite') as favorites,
    count(*) filter (where event_type = 'message') as messages
  from public.ad_events
  where created_at >= target_day
    and created_at < (target_day + interval '1 day')
  group by ad_id
  on conflict (day, ad_id) do update
    set views = excluded.views,
        favorites = excluded.favorites,
        messages = excluded.messages;

  delete from public.ad_events
  where created_at >= target_day
    and created_at < (target_day + interval '1 day');
end;
$$;

create or replace function public.edge_http_post(function_name text, payload jsonb)
returns void
language plpgsql
security definer
as $$
declare
  edge_base_url text := current_setting('app.settings.edge_url', true);
  service_key text := current_setting('app.settings.service_role_key', true);
  request_id bigint;
begin
  if edge_base_url is null or edge_base_url = '' then
    raise exception 'Missing app.settings.edge_url';
  end if;

  if service_key is null or service_key = '' then
    raise exception 'Missing app.settings.service_role_key';
  end if;

  select net.http_post(
    url := edge_base_url || '/functions/v1/' || function_name,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || service_key
    ),
    body := payload
  ) into request_id;
end;
$$;

create or replace function public.trg_ads_change()
returns trigger
language plpgsql
as $$
begin
  perform public.edge_http_post(
    'on-ad-change',
    jsonb_build_object(
      'type', tg_op,
      'record', to_jsonb(new),
      'old', to_jsonb(old)
    )
  );
  return new;
end;
$$;

create or replace function public.trg_storage_object_insert()
returns trigger
language plpgsql
as $$
begin
  if new.bucket_id <> 'ad-media' then
    return new;
  end if;

  perform public.edge_http_post(
    'on-media-upload',
    jsonb_build_object(
      'bucket_id', new.bucket_id,
      'name', new.name,
      'metadata', new.metadata,
      'owner', new.owner
    )
  );
  return new;
end;
$$;

create or replace function public.trg_auth_user_created()
returns trigger
language plpgsql
as $$
begin
  perform public.edge_http_post(
    'on-user-signup',
    jsonb_build_object(
      'user_id', new.id,
      'email', new.email,
      'phone', new.phone
    )
  );
  return new;
end;
$$;

create or replace function public.trg_notifications_insert()
returns trigger
language plpgsql
as $$
begin
  perform public.edge_http_post(
    'dispatch-notification',
    jsonb_build_object('notification_id', new.id)
  );
  return new;
end;
$$;

create trigger ads_change
after insert or update on public.ads
for each row
execute function public.trg_ads_change();

create trigger storage_object_insert
after insert on storage.objects
for each row
execute function public.trg_storage_object_insert();

create trigger auth_user_created
after insert on auth.users
for each row
execute function public.trg_auth_user_created();

create trigger notifications_insert
after insert on public.notifications
for each row
execute function public.trg_notifications_insert();

alter table public.profiles enable row level security;
create policy profiles_select_own on public.profiles
for select using (auth.uid() = user_id);
create policy profiles_insert_own on public.profiles
for insert with check (auth.uid() = user_id);
create policy profiles_update_own on public.profiles
for update using (auth.uid() = user_id);

alter table public.ads enable row level security;
create policy ads_select_published on public.ads
for select using (status = 'published');
create policy ads_select_own on public.ads
for select using (auth.uid() = user_id);
create policy ads_insert_own on public.ads
for insert with check (auth.uid() = user_id);
create policy ads_update_own on public.ads
for update using (auth.uid() = user_id);
create policy ads_delete_own on public.ads
for delete using (auth.uid() = user_id);

alter table public.ad_images enable row level security;
create policy ad_images_select_published on public.ad_images
for select using (
  exists (
    select 1
    from public.ads
    where ads.id = ad_images.ad_id
      and ads.status = 'published'
  )
);
create policy ad_images_manage_own on public.ad_images
for all using (
  exists (
    select 1
    from public.ads
    where ads.id = ad_images.ad_id
      and ads.user_id = auth.uid()
  )
) with check (
  exists (
    select 1
    from public.ads
    where ads.id = ad_images.ad_id
      and ads.user_id = auth.uid()
  )
);

alter table public.ad_events enable row level security;
alter table public.ad_metrics_daily enable row level security;

alter table public.notifications enable row level security;
create policy notifications_select_own on public.notifications
for select using (auth.uid() = user_id);

alter table public.moderation_queue enable row level security;
alter table public.integration_events enable row level security;


do $$
begin
  if not exists (select 1 from cron.job where jobname = 'daily-ad-rollup') then
    perform cron.schedule(
      'daily-ad-rollup',
      '15 2 * * *',
      $cron$select public.edge_http_post('daily-rollup', jsonb_build_object('day', (current_date - 1)::text));$cron$
    );
  end if;
end $$;
