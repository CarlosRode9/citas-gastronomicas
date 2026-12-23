-- Citas Gastronómicas: esquema SQL para Supabase (Postgres + RLS + Storage)
-- Optimizado con índices en claves foráneas y políticas RLS seguras.

create extension if not exists pgcrypto;

-- 1. Perfiles de cuentas (una por persona)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Cuenta',
  username text default '',
  avatar_url text default '',
  pin_style text not null default 'cubiertos',
  color text not null default '#E05A47',
  created_at timestamptz not null default now()
);

-- 2. Grupos compartidos (ej. "Nuestras salidas")
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_groups_created_by on public.groups (created_by);

-- 3. Miembros de cada grupo
create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists idx_group_members_user_id on public.group_members (user_id);

-- 4. Lugares marcados en el mapa
create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  name text not null,
  address text default '',
  neighborhood text default '',
  lat double precision not null,
  lng double precision not null,
  status text not null default 'por_ir' check (status in ('por_ir', 'visitado')),
  category text not null default 'Restaurante',
  price_tier smallint not null default 2 check (price_tier between 1 and 4),
  favorite boolean not null default false,
  google_maps_url text default '',
  recommended_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_places_group_id on public.places (group_id);
create index if not exists idx_places_recommended_by on public.places (recommended_by);

-- 5. Recomendaciones y puntaje individual de cada cuenta por lugar
create table if not exists public.place_notes (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null default 5 check (rating between 1 and 5),
  dish text default '',
  note text default '',
  updated_at timestamptz not null default now(),
  unique (place_id, user_id)
);

create index if not exists idx_place_notes_place_id on public.place_notes (place_id);
create index if not exists idx_place_notes_user_id on public.place_notes (user_id);

-- 6. Fotos de la comida por lugar
create table if not exists public.place_photos (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  uploaded_by uuid references public.profiles(id) on delete set null,
  caption text default '',
  storage_path text not null,
  public_url text not null,
  width integer default 800,
  height integer default 600,
  created_at timestamptz not null default now()
);

create index if not exists idx_place_photos_place_id on public.place_photos (place_id);
create index if not exists idx_place_photos_uploaded_by on public.place_photos (uploaded_by);

-- 7. Actividad y notificaciones compartidas por grupo
create table if not exists public.group_notifications (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  place_id uuid references public.places(id) on delete set null,
  kind text not null default 'place_added',
  title text not null,
  body text default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_group_notifications_group_created
  on public.group_notifications (group_id, created_at desc);

-- 8. Suscripciones Web Push por dispositivo (Samsung / iPhone / PC)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions (user_id);

-- Función auxiliar para validar pertenencia a un grupo (con search_path fijo y auth.uid())
create or replace function public.is_group_member(target_group uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.group_members
    where group_id = target_group and user_id = auth.uid()
  );
$$;

revoke all on function public.is_group_member(uuid) from public;
grant execute on function public.is_group_member(uuid) to authenticated;

-- Función RPC para unirse a un grupo con código de invitación
create or replace function public.join_group_by_code(code_input text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_uid uuid := auth.uid();
  found_group_id uuid;
begin
  if current_uid is null then
    raise exception 'Debes iniciar sesión para unirte a un grupo.';
  end if;

  select id into found_group_id
  from public.groups
  where upper(invite_code) = upper(trim(code_input))
  limit 1;

  if found_group_id is null then
    raise exception 'No encontramos ningún grupo con ese código.';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (found_group_id, current_uid, 'member')
  on conflict (group_id, user_id) do nothing;

  return found_group_id;
end;
$$;

revoke all on function public.join_group_by_code(text) from public;
grant execute on function public.join_group_by_code(text) to authenticated;

-- Activar Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.places enable row level security;
alter table public.place_notes enable row level security;
alter table public.place_photos enable row level security;

-- Políticas de seguridad (TO authenticated + (select auth.uid()))
create policy "profiles_select_group_or_self"
on public.profiles for select
to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1 from public.group_members gm1
    join public.group_members gm2 on gm1.group_id = gm2.group_id
    where gm1.user_id = (select auth.uid()) and gm2.user_id = profiles.id
  )
);

create policy "profiles_insert_self"
on public.profiles for insert
to authenticated
with check (id = (select auth.uid()));

create policy "profiles_update_self"
on public.profiles for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy "groups_select_member"
on public.groups for select
to authenticated
using (public.is_group_member(id) or created_by = (select auth.uid()));

create policy "groups_insert_owner"
on public.groups for insert
to authenticated
with check (created_by = (select auth.uid()));

create policy "group_members_select_member"
on public.group_members for select
to authenticated
using (public.is_group_member(group_id));

create policy "group_members_insert_self"
on public.group_members for insert
to authenticated
with check (user_id = (select auth.uid()));

create policy "places_select_member"
on public.places for select
to authenticated
using (public.is_group_member(group_id));

create policy "places_insert_member"
on public.places for insert
to authenticated
with check (public.is_group_member(group_id));

create policy "places_update_member"
on public.places for update
to authenticated
using (public.is_group_member(group_id))
with check (public.is_group_member(group_id));

create policy "places_delete_member"
on public.places for delete
to authenticated
using (public.is_group_member(group_id));

create policy "place_notes_select_member"
on public.place_notes for select
to authenticated
using (
  exists (
    select 1 from public.places p
    where p.id = place_notes.place_id and public.is_group_member(p.group_id)
  )
);

create policy "place_notes_insert_self"
on public.place_notes for insert
to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.places p
    where p.id = place_notes.place_id and public.is_group_member(p.group_id)
  )
);

create policy "place_notes_update_self"
on public.place_notes for update
to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.places p
    where p.id = place_notes.place_id and public.is_group_member(p.group_id)
  )
);

create policy "place_notes_delete_self"
on public.place_notes for delete
to authenticated
using (user_id = (select auth.uid()));

create policy "place_photos_select_member"
on public.place_photos for select
to authenticated
using (
  exists (
    select 1 from public.places p
    where p.id = place_photos.place_id and public.is_group_member(p.group_id)
  )
);

create policy "place_photos_insert_member"
on public.place_photos for insert
to authenticated
with check (
  exists (
    select 1 from public.places p
    where p.id = place_photos.place_id and public.is_group_member(p.group_id)
  )
);

create policy "place_photos_delete_member"
on public.place_photos for delete
to authenticated
using (
  exists (
    select 1 from public.places p
    where p.id = place_photos.place_id and public.is_group_member(p.group_id)
  )
);

-- Bucket de almacenamiento para fotos de comida
insert into storage.buckets (id, name, public)
values ('food-photos', 'food-photos', true)
on conflict (id) do nothing;

create policy "food_photos_public_read"
on storage.objects for select
using (bucket_id = 'food-photos');

create policy "food_photos_auth_insert"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'food-photos'
  and public.is_group_member(((storage.foldername(name))[1])::uuid)
);

create policy "food_photos_auth_update"
on storage.objects for update
to authenticated
using (
  bucket_id = 'food-photos'
  and public.is_group_member(((storage.foldername(name))[1])::uuid)
)
with check (
  bucket_id = 'food-photos'
  and public.is_group_member(((storage.foldername(name))[1])::uuid)
);

create policy "food_photos_auth_delete"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'food-photos'
  and public.is_group_member(((storage.foldername(name))[1])::uuid)
);
