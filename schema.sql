-- ============================================================
-- The Extreme Notebook — Complete Supabase Schema
-- Run this in your Supabase SQL Editor.
-- ============================================================

-- Enable extensions
create extension if not exists "uuid-ossp";

-- ============================================================
-- 1. PROFILES
-- ============================================================
create table if not exists public.profiles (
  id uuid references auth.users not null primary key,
  username text unique,
  name text,
  avatar_url text,
  role text check (role in ('admin', 'premium', 'student')) default 'student',
  settings jsonb default '{"private_hidden": false}'::jsonb,
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;

create policy "Public profiles are viewable by everyone"
  on public.profiles for select
  using ( true );

create policy "Users can update their own profile"
  on public.profiles for update
  using ( auth.uid() = id );

create policy "Users can insert their own profile"
  on public.profiles for insert
  with check ( auth.uid() = id );

-- ============================================================
-- 2. SUBJECTS
-- ============================================================
create table if not exists public.subjects (
  id uuid default uuid_generate_v4() primary key,
  name text not null,
  color text,
  created_at timestamptz default now()
);

alter table public.subjects enable row level security;

create policy "Subjects are viewable by everyone"
  on public.subjects for select
  using ( true );

create policy "Admins can manage subjects"
  on public.subjects for all
  using ( exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') );

-- ============================================================
-- 3. NOTES
-- ============================================================
create table if not exists public.notes (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  subject_id uuid references public.subjects(id) on delete set null,
  title text not null,
  content text default '',
  tags text[] default '{}',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.notes enable row level security;

create policy "Users can view their own notes"
  on public.notes for select
  using ( auth.uid() = user_id );

create policy "Users can insert their own notes"
  on public.notes for insert
  with check ( auth.uid() = user_id );

create policy "Users can update their own notes"
  on public.notes for update
  using ( auth.uid() = user_id );

create policy "Users can delete their own notes"
  on public.notes for delete
  using ( auth.uid() = user_id );

-- ============================================================
-- 4. STUDY ROOMS
-- ============================================================
create table if not exists public.study_rooms (
  id uuid default uuid_generate_v4() primary key,
  room_code text unique not null,
  name text not null,
  created_by uuid references public.profiles(id) not null,
  is_premium boolean default false,
  price numeric default 0,
  locked boolean default false,
  pinned_message text,
  created_at timestamptz default now()
);

alter table public.study_rooms enable row level security;

create policy "Rooms are viewable by members and public room codes"
  on public.study_rooms for select
  using (
    exists (
      select 1 from public.study_room_members
      where room_id = study_rooms.id and user_id = auth.uid()
    )
    or true
  );

create policy "Authenticated users can create rooms"
  on public.study_rooms for insert
  with check ( auth.uid() = created_by );

create policy "Hosts and admins can update rooms"
  on public.study_rooms for update
  using (
    auth.uid() = created_by
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================================
-- 5. STUDY ROOM MEMBERS
-- ============================================================
create table if not exists public.study_room_members (
  id uuid default uuid_generate_v4() primary key,
  room_id uuid references public.study_rooms(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  joined_at timestamptz default now(),
  co_host boolean default false,
  unique (room_id, user_id)
);

alter table public.study_room_members enable row level security;

create policy "Members can view memberships of their rooms"
  on public.study_room_members for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.study_rooms
      where id = study_room_members.room_id and created_by = auth.uid()
    )
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

create policy "Users can join rooms"
  on public.study_room_members for insert
  with check ( auth.uid() = user_id );

create policy "Hosts and admins can manage members"
  on public.study_room_members for update
  using (
    exists (
      select 1 from public.study_rooms
      where id = study_room_members.room_id and created_by = auth.uid()
    )
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

create policy "Hosts and admins can remove members"
  on public.study_room_members for delete
  using (
    exists (
      select 1 from public.study_rooms
      where id = study_room_members.room_id and created_by = auth.uid()
    )
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================================
-- 6. STUDY ROOM BANS
-- ============================================================
create table if not exists public.study_room_bans (
  id uuid default uuid_generate_v4() primary key,
  room_id uuid references public.study_rooms(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  banned_at timestamptz default now(),
  unique (room_id, user_id)
);

alter table public.study_room_bans enable row level security;

create policy "Bans are viewable by room hosts and admins"
  on public.study_room_bans for select
  using (
    exists (
      select 1 from public.study_rooms
      where id = study_room_bans.room_id and created_by = auth.uid()
    )
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

create policy "Hosts and admins can manage bans"
  on public.study_room_bans for all
  using (
    exists (
      select 1 from public.study_rooms
      where id = study_room_bans.room_id and created_by = auth.uid()
    )
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================================
-- 7. STUDY ROOM ACCESS REQUESTS
-- ============================================================
create table if not exists public.study_room_access_requests (
  id uuid default uuid_generate_v4() primary key,
  room_id uuid references public.study_rooms(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  status text default 'pending' check (status in ('pending', 'approved', 'rejected')),
  resolved_at timestamptz,
  expires_at timestamptz,
  unique (room_id, user_id)
);

alter table public.study_room_access_requests enable row level security;

create policy "Users can view their own access requests"
  on public.study_room_access_requests for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.study_rooms
      where id = study_room_access_requests.room_id and created_by = auth.uid()
    )
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

create policy "Users can create access requests"
  on public.study_room_access_requests for insert
  with check ( auth.uid() = user_id );

create policy "Room hosts and admins can resolve access requests"
  on public.study_room_access_requests for update
  using (
    exists (
      select 1 from public.study_rooms
      where id = study_room_access_requests.room_id and created_by = auth.uid()
    )
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================================
-- 8. STUDY ROOM VIP CODES
-- ============================================================
create table if not exists public.study_room_vip_codes (
  id uuid default uuid_generate_v4() primary key,
  code text unique not null,
  is_admin_reserved boolean default false,
  price numeric default 0,
  claimed_by uuid references public.profiles(id),
  claimed_at timestamptz,
  room_id uuid references public.study_rooms(id)
);

alter table public.study_room_vip_codes enable row level security;

create policy "VIP codes are viewable by everyone"
  on public.study_room_vip_codes for select
  using ( true );

create policy "Admins can manage VIP codes"
  on public.study_room_vip_codes for all
  using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

create policy "Users can claim unclaimed VIP codes"
  on public.study_room_vip_codes for update
  using (
    claimed_by is null
    and not is_admin_reserved
  );

-- ============================================================
-- 9. SUPPORT TICKETS
-- ============================================================
create table if not exists public.support_tickets (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  topic text not null,
  message text not null,
  status text default 'open' check (status in ('open', 'answered', 'solved')),
  admin_reply text,
  replied_by uuid references public.profiles(id),
  replied_at timestamptz,
  created_at timestamptz default now()
);

alter table public.support_tickets enable row level security;

create policy "Users can view their own support tickets"
  on public.support_tickets for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

create policy "Users can create support tickets"
  on public.support_tickets for insert
  with check ( auth.uid() = user_id );

create policy "Admins can update support tickets"
  on public.support_tickets for update
  using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================================
-- 10. SUBSCRIPTIONS
-- ============================================================
create table if not exists public.subscriptions (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  status text default 'pending' check (status in ('pending', 'active', 'expired')),
  plan text,
  amount numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.subscriptions enable row level security;

create policy "Users can view their own subscriptions"
  on public.subscriptions for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

create policy "Users can insert their own subscriptions"
  on public.subscriptions for insert
  with check ( auth.uid() = user_id );

create policy "Admins can manage subscriptions"
  on public.subscriptions for all
  using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================================
-- 11. NOTIFICATIONS
-- ============================================================
create table if not exists public.notifications (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  created_by uuid references public.profiles(id),
  type text,
  content text,
  created_at timestamptz default now()
);

alter table public.notifications enable row level security;

create policy "Users can view their own notifications"
  on public.notifications for select
  using ( auth.uid() = user_id );

create policy "Admins can create notifications"
  on public.notifications for insert
  with check (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================================
-- 12. TESTS
-- ============================================================
create table if not exists public.tests (
  id uuid default uuid_generate_v4() primary key,
  title text not null,
  subject_id uuid references public.subjects(id),
  questions jsonb default '[]'::jsonb,
  created_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

alter table public.tests enable row level security;

create policy "Tests are viewable by everyone"
  on public.tests for select
  using ( true );

create policy "Admins can manage tests"
  on public.tests for all
  using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================================
-- Indexes for performance
-- ============================================================
create index if not exists idx_study_rooms_room_code on public.study_rooms(room_code);
create index if not exists idx_study_room_members_room_id on public.study_room_members(room_id);
create index if not exists idx_study_room_members_user_id on public.study_room_members(user_id);
create index if not exists idx_study_room_access_requests_room_id on public.study_room_access_requests(room_id);
create index if not exists idx_study_room_access_requests_user_id on public.study_room_access_requests(user_id);
create index if not exists idx_support_tickets_user_id on public.support_tickets(user_id);
create index if not exists idx_notifications_user_id on public.notifications(user_id);
create index if not exists idx_notes_user_id on public.notes(user_id);
create index if not exists idx_subscriptions_user_id on public.subscriptions(user_id);

-- ============================================================
-- Done. After running this, refresh the app and log in.
-- ============================================================