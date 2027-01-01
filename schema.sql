
-- ===== 00_schema.sql =====
-- ============================================================
-- THE EXTREME NOTEBOOK — DATABASE SCHEMA (Supabase / Postgres)
-- Run this once in: Supabase Dashboard → SQL Editor → New query → Run
--
-- This file is written to be safely re-runnable end to end: every table
-- uses "create table if not exists", every column uses "add column if
-- not exists", and every policy is dropped before being recreated. You
-- can paste the whole thing again later (e.g. after a future update)
-- without it failing on "already exists" errors.
--
-- SECURITY AUDIT NOTES (read this before running):
--   - Fixed: a fresh-database ordering bug where study_room_access_requests
--     was altered before it was created (would hard-fail on a new project).
--   - Fixed: profiles had NO protection on the "role" / "is_banned" columns
--     — any signed-in user could have run `update profiles set role='admin'`
--     on themselves. Now enforced by a trigger, not just a policy, so it
--     can't be bypassed by calling the API directly.
--   - Fixed: an approved, unexpired VIP-room access request could not
--     actually be used to join the room — the INSERT policy on
--     study_room_members never checked for it.
--   - Fixed: a friend request's SENDER could accept their own request.
--     Only the recipient can now accept/reject; only the sender can cancel.
--   - Fixed: notifications used `with check (true)` — any user could
--     insert a notification claiming to be for/from anyone. Tightened to
--     require the inserting user to record themselves as the creator.
--   - Fixed: test scores were trusted from the client with no server-side
--     check at all. A trigger now recomputes the score from the stored
--     answers and the real answer key before the row is saved, so the
--     number a client sends is always overwritten with the true one.
--   - Known, documented limitation: this project has no backend server,
--     so test_questions.correct_index is still readable by any signed-in
--     client before they submit (RLS can't selectively hide one column
--     from one query without a view/function). Score tampering is fixed;
--     a technically determined user could still look up answers in the
--     network tab. Fully closing that needs a real backend endpoint.
--   - Documented, not changed: the shared "attachments" storage bucket is
--     intentionally public-read (avatars and public notes need to be
--     visible across the app). Study-room file uploads share that same
--     bucket, so a room file's direct URL isn't access-controlled to just
--     that room's members — only "unguessable" (random path). Properly
--     scoping that needs per-folder storage policies or signed URLs.
-- ============================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------
-- PROFILES (one row per signed-up user)
-- ------------------------------------------------------------
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  name text,
  bio text,
  education text,
  avatar_url text,
  role text not null default 'user',            -- 'user' | 'admin' | 'premium'
  pin_hash text,                                 -- optional 4-digit PIN (hashed) for private chat lock
  settings jsonb not null default '{"private_hidden": false}'::jsonb,
  is_banned boolean not null default false,
  created_at timestamptz not null default now()
);
alter table profiles add column if not exists is_banned boolean not null default false;

alter table profiles enable row level security;

drop policy if exists "profiles are viewable by everyone" on profiles;
create policy "profiles are viewable by everyone"
  on profiles for select using (true);

drop policy if exists "users can insert their own profile" on profiles;
create policy "users can insert their own profile"
  on profiles for insert with check (auth.uid() = id);

-- SECURITY: this only checks *which row* you're touching, not *which
-- columns*. Column-level protection for role/is_banned is enforced by the
-- trigger below (protect_privileged_profile_fields), not by this policy.
drop policy if exists "users can update their own profile" on profiles;
create policy "users can update their own profile"
  on profiles for update using (auth.uid() = id);

drop policy if exists "admins can update any profile" on profiles;
create policy "admins can update any profile"
  on profiles for update
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

-- SECURITY FIX (#6): without this, any authenticated user could call the
-- Supabase client directly with `update profiles set role='admin' where
-- id=auth.uid()` and it would succeed, because the UPDATE policy above only
-- checks row ownership, not which columns changed. This trigger runs on
-- every update and silently forces role/is_banned back to their previous
-- value unless the person making the change is *already* an admin. It
-- can't be bypassed from the frontend since it runs inside Postgres itself.
create or replace function public.protect_privileged_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin') then
    new.role := old.role;
    new.is_banned := old.is_banned;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_privileged_profile_fields_trigger on profiles;
create trigger protect_privileged_profile_fields_trigger
  before update on profiles
  for each row execute procedure public.protect_privileged_profile_fields();

-- Auto-create a profile row whenever someone signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, username, name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'username',''), split_part(new.email,'@',1) || substr(new.id::text,1,4)),
    coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1))
  );
  return new;
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant all on public.profiles to supabase_auth_admin;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ------------------------------------------------------------
-- SUBJECTS / TOPICS / EXAMS
-- ------------------------------------------------------------
create table if not exists subjects (
  id serial primary key,
  name text not null unique,
  icon text,
  color text
);
create table if not exists topics (
  id serial primary key,
  subject_id int references subjects(id) on delete cascade,
  name text not null
);
create table if not exists exams (
  id serial primary key,
  name text not null unique
);

alter table subjects enable row level security;
alter table topics enable row level security;
alter table exams enable row level security;
drop policy if exists "subjects readable by all" on subjects;
create policy "subjects readable by all" on subjects for select using (true);
drop policy if exists "topics readable by all" on topics;
create policy "topics readable by all" on topics for select using (true);
drop policy if exists "exams readable by all" on exams;
create policy "exams readable by all" on exams for select using (true);

insert into subjects (name, icon, color) values
  ('Physics','⚛','c-blue'), ('Chemistry','🧪','c-green'), ('Biology','🧬','c-coral'),
  ('Mathematics','∑','c-purple'), ('Computer Science','⌨','c-teal'), ('General Knowledge','🌐','c-amber')
on conflict (name) do nothing;

insert into exams (name) values
  ('SSC'),('CET'),('NEET'),('JEE'),('Nursing'),('Government Exams'),('School'),('College')
on conflict (name) do nothing;

-- ------------------------------------------------------------
-- NOTES
-- ------------------------------------------------------------
create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references profiles(id) on delete set null,
  subject_id int references subjects(id),
  topic_id int references topics(id),
  title text not null,
  excerpt text,
  content text,
  file_url text,
  tags text[] default '{}',
  is_premium boolean not null default false,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);
alter table notes enable row level security;

drop policy if exists "notes readable by everyone" on notes;
create policy "notes readable by everyone" on notes for select
  using (
    is_public = true
    or auth.uid() = author_id
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "users can create personal notes, admins can publish public ones" on notes;
create policy "users can create personal notes, admins can publish public ones" on notes for insert
  with check (
    auth.uid() = author_id
    and (is_public = false or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'))
  );

drop policy if exists "authors can update their own notes" on notes;
create policy "authors can update their own notes" on notes for update
  using (auth.uid() = author_id)
  with check (
    auth.uid() = author_id
    and (is_public = false or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'))
  );

drop policy if exists "authors can delete their own notes" on notes;
create policy "authors can delete their own notes" on notes for delete using (auth.uid() = author_id);
drop policy if exists "admins can delete any note" on notes;
create policy "admins can delete any note" on notes for delete
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

-- ------------------------------------------------------------
-- BOOKMARKS
-- ------------------------------------------------------------
create table if not exists bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade,
  note_id uuid references notes(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(user_id, note_id)
);
alter table bookmarks enable row level security;
drop policy if exists "users manage their own bookmarks" on bookmarks;
create policy "users manage their own bookmarks" on bookmarks for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ------------------------------------------------------------
-- PUBLIC DOUBTS (Questions & Answers)
-- ------------------------------------------------------------
create table if not exists questions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references profiles(id) on delete set null,
  subject_id int references subjects(id),
  content text not null,
  created_at timestamptz not null default now()
);
create table if not exists answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid references questions(id) on delete cascade,
  author_id uuid references profiles(id) on delete set null,
  content text not null,
  is_helpful boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists question_likes (
  question_id uuid references questions(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  primary key (question_id, user_id)
);

alter table questions enable row level security;
alter table answers enable row level security;
alter table question_likes enable row level security;

drop policy if exists "questions readable by all" on questions;
create policy "questions readable by all" on questions for select using (true);
drop policy if exists "authenticated can post questions" on questions;
create policy "authenticated can post questions" on questions for insert with check (auth.uid() = author_id);
drop policy if exists "authors manage own questions" on questions;
create policy "authors manage own questions" on questions for update using (auth.uid() = author_id);
drop policy if exists "authors delete own questions" on questions;
create policy "authors delete own questions" on questions for delete using (auth.uid() = author_id);
drop policy if exists "admins can delete any question" on questions;
create policy "admins can delete any question" on questions for delete
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "answers readable by all" on answers;
create policy "answers readable by all" on answers for select using (true);
drop policy if exists "authenticated can post answers" on answers;
create policy "authenticated can post answers" on answers for insert with check (auth.uid() = author_id);
drop policy if exists "authors manage own answers" on answers;
create policy "authors manage own answers" on answers for update using (auth.uid() = author_id);
drop policy if exists "admins can delete any answer" on answers;
create policy "admins can delete any answer" on answers for delete
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "likes readable by all" on question_likes;
create policy "likes readable by all" on question_likes for select using (true);
drop policy if exists "users manage their own likes" on question_likes;
create policy "users manage their own likes" on question_likes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ------------------------------------------------------------
-- LIVE CHAT
-- ------------------------------------------------------------
create table if not exists live_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete set null,
  content text not null,
  created_at timestamptz not null default now()
);
alter table live_messages enable row level security;
drop policy if exists "live messages readable by all" on live_messages;
create policy "live messages readable by all" on live_messages for select using (true);
drop policy if exists "authenticated can post live messages" on live_messages;
create policy "authenticated can post live messages" on live_messages for insert with check (auth.uid() = user_id);
drop policy if exists "authors delete own live messages" on live_messages;
create policy "authors delete own live messages" on live_messages for delete using (auth.uid() = user_id);
drop policy if exists "admins can delete any live message" on live_messages;
create policy "admins can delete any live message" on live_messages for delete
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

-- ------------------------------------------------------------
-- FRIEND REQUESTS (must exist before conversations, which depend on it)
-- ------------------------------------------------------------
create table if not exists friend_requests (
  id uuid primary key default gen_random_uuid(),
  from_id uuid references profiles(id) on delete cascade,
  to_id uuid references profiles(id) on delete cascade,
  status text not null default 'pending', -- pending | accepted | rejected
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique(from_id, to_id)
);
alter table friend_requests enable row level security;

drop policy if exists "involved users can read their friend requests" on friend_requests;
create policy "involved users can read their friend requests" on friend_requests for select
  using (auth.uid() = from_id or auth.uid() = to_id);

drop policy if exists "users can send a friend request" on friend_requests;
create policy "users can send a friend request" on friend_requests for insert
  with check (auth.uid() = from_id and from_id <> to_id);

-- SECURITY FIX (#7): the previous version of this policy let the SENDER
-- update the row too, which meant someone could accept their own
-- outgoing friend request. Only the recipient may accept/reject now.
drop policy if exists "recipient can accept or reject" on friend_requests;
create policy "recipient can accept or reject" on friend_requests for update
  using (auth.uid() = to_id)
  with check (auth.uid() = to_id);

drop policy if exists "sender can cancel their request" on friend_requests;
create policy "sender can cancel their request" on friend_requests for delete
  using (auth.uid() = from_id);

-- ------------------------------------------------------------
-- PRIVATE CHAT (1-to-1) — requires an accepted friend request
-- ------------------------------------------------------------
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid references profiles(id) on delete cascade,
  user_b uuid references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_a, user_b)
);
create table if not exists private_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references conversations(id) on delete cascade,
  sender_id uuid references profiles(id) on delete set null,
  content text not null,
  created_at timestamptz not null default now()
);

alter table conversations enable row level security;
alter table private_messages enable row level security;

drop policy if exists "participants can see their conversation" on conversations;
create policy "participants can see their conversation"
  on conversations for select
  using (auth.uid() = user_a or auth.uid() = user_b);

-- A private conversation can only be created once there's an accepted
-- friend request between the two people (either direction), or if either
-- side is an admin (support/moderation can still reach anyone directly).
drop policy if exists "authenticated users can start a conversation" on conversations;
create policy "authenticated users can start a conversation"
  on conversations for insert
  with check (
    (auth.uid() = user_a or auth.uid() = user_b)
    and (
      exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
      or exists (
        select 1 from friend_requests f
        where f.status = 'accepted'
        and ((f.from_id = user_a and f.to_id = user_b) or (f.from_id = user_b and f.to_id = user_a))
      )
    )
  );

drop policy if exists "participants can read their messages" on private_messages;
create policy "participants can read their messages"
  on private_messages for select
  using (exists (select 1 from conversations c where c.id = conversation_id and (c.user_a = auth.uid() or c.user_b = auth.uid())));

drop policy if exists "participants can send messages" on private_messages;
create policy "participants can send messages"
  on private_messages for insert
  with check (
    auth.uid() = sender_id and
    exists (select 1 from conversations c where c.id = conversation_id and (c.user_a = auth.uid() or c.user_b = auth.uid()))
  );

drop policy if exists "participants can delete conversation messages" on private_messages;
create policy "participants can delete conversation messages"
  on private_messages for delete
  using (exists (select 1 from conversations c where c.id = conversation_id and (c.user_a = auth.uid() or c.user_b = auth.uid())));

-- ------------------------------------------------------------
-- REPORTS / MODERATION
-- ------------------------------------------------------------
create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references profiles(id) on delete set null,
  target_type text not null,
  target_id text not null,
  reason text,
  created_at timestamptz not null default now(),
  resolved boolean not null default false
);
alter table reports enable row level security;
drop policy if exists "authenticated can file reports" on reports;
create policy "authenticated can file reports" on reports for insert with check (auth.uid() = reporter_id);
drop policy if exists "admins can view reports" on reports;
create policy "admins can view reports" on reports for select
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "admins can update reports" on reports;
create policy "admins can update reports" on reports for update
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

-- ------------------------------------------------------------
-- NOTIFICATIONS
-- ------------------------------------------------------------
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade,
  created_by uuid references profiles(id) on delete set null,
  type text not null,
  content text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
alter table notifications add column if not exists created_by uuid references profiles(id) on delete set null;
alter table notifications enable row level security;

drop policy if exists "users see their own notifications" on notifications;
create policy "users see their own notifications" on notifications for select using (auth.uid() = user_id);
drop policy if exists "users update their own notifications" on notifications;
create policy "users update their own notifications" on notifications for update using (auth.uid() = user_id);

-- SECURITY FIX (#8): `with check (true)` meant literally anyone could
-- insert a notification pretending to be "for" or "from" anyone. This
-- can't fully stop cross-user spam without a backend, but it does force
-- every insert to honestly record who actually created it (traceable /
-- reportable), instead of an anonymous, unattributable free-for-all.
drop policy if exists "system can insert notifications" on notifications;
drop policy if exists "authenticated users can create notifications" on notifications;
create policy "authenticated users can create notifications" on notifications for insert
  with check (auth.uid() = created_by);

-- ------------------------------------------------------------
-- SUBSCRIPTIONS (payment-link based, see config.js)
-- ------------------------------------------------------------
create table if not exists subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade,
  plan text not null default 'premium',
  status text not null default 'pending',
  stripe_session_id text,
  created_at timestamptz not null default now()
);
alter table subscriptions enable row level security;
drop policy if exists "users see their own subscription" on subscriptions;
create policy "users see their own subscription" on subscriptions for select using (auth.uid() = user_id);
drop policy if exists "users can create their own pending subscription" on subscriptions;
create policy "users can create their own pending subscription" on subscriptions for insert with check (auth.uid() = user_id);

-- ------------------------------------------------------------
-- ROOM ID POOL — reserved admin codes + purchasable VIP numbers
-- (Table only — no reference to study_rooms yet, so this can be created
-- before study_rooms exists; the room_id column is added later once
-- study_rooms exists, fixing the original ordering bug.)
-- ------------------------------------------------------------
create table if not exists study_room_vip_codes (
  code text primary key,
  is_admin_reserved boolean not null default false,
  price numeric(10,2) not null default 199,
  claimed_by uuid references profiles(id) on delete set null,
  claimed_at timestamptz
);
alter table study_room_vip_codes enable row level security;
drop policy if exists "vip codes readable by everyone" on study_room_vip_codes;
create policy "vip codes readable by everyone" on study_room_vip_codes for select using (true);
drop policy if exists "admins can manage vip code pricing" on study_room_vip_codes;
create policy "admins can manage vip code pricing" on study_room_vip_codes for update
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "users can claim an available vip number" on study_room_vip_codes;
create policy "users can claim an available vip number" on study_room_vip_codes for update
  using (claimed_by is null and is_admin_reserved = false)
  with check (claimed_by = auth.uid() and is_admin_reserved = false);

insert into study_room_vip_codes (code, is_admin_reserved, price) values
  ('000001', true, 0), ('000002', true, 0), ('000003', true, 0), ('000004', true, 0), ('000005', true, 0),
  ('100000', false, 199), ('111111', false, 499), ('123456', false, 299), ('200000', false, 199),
  ('222222', false, 499), ('300000', false, 199), ('555555', false, 399), ('777777', false, 399),
  ('888888', false, 349), ('999999', false, 599)
on conflict (code) do nothing;

-- ------------------------------------------------------------
-- STUDY ROOMS (created before anything that references it)
-- ------------------------------------------------------------
create table if not exists study_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text unique not null,
  name text not null,
  created_by uuid references profiles(id) on delete set null,
  is_premium boolean not null default false,
  price numeric(10,2) not null default 0,
  pinned_message text,
  locked boolean not null default false,
  created_at timestamptz not null default now()
);
alter table study_rooms add column if not exists price numeric(10,2) not null default 0;
alter table study_rooms add column if not exists pinned_message text;
alter table study_rooms add column if not exists locked boolean not null default false;
alter table study_rooms add column if not exists teacher_id uuid references profiles(id) on delete set null;
alter table study_rooms add column if not exists teacher_type text;
alter table study_rooms add column if not exists bot_teacher_id text;
alter table study_room_vip_codes add column if not exists room_id uuid references study_rooms(id) on delete set null;

create table if not exists study_room_members (
  room_id uuid references study_rooms(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  co_host boolean not null default false,
  primary key (room_id, user_id)
);
alter table study_room_members add column if not exists co_host boolean not null default false;

create table if not exists study_room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references study_rooms(id) on delete cascade,
  sender_id uuid references profiles(id) on delete set null,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists study_room_access_requests (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references study_rooms(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  status text not null default 'pending',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique(room_id, user_id)
);
alter table study_room_access_requests add column if not exists expires_at timestamptz;

create table if not exists study_room_bans (
  room_id uuid references study_rooms(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  banned_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists study_room_notes (
  room_id uuid primary key references study_rooms(id) on delete cascade,
  content text not null default '',
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists study_room_tasks (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references study_rooms(id) on delete cascade,
  content text not null,
  is_done boolean not null default false,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists study_room_whiteboard_strokes (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references study_rooms(id) on delete cascade,
  points jsonb not null,
  color text not null default '#33E0FF',
  size int not null default 3,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- TEACHER DIGITAL BOARD — teacher/AI presents, students watch
-- Strokes drawn by the appointed teacher (human or AI bot) are
-- synced to all room members. Students can view but not draw.
-- ------------------------------------------------------------
create table if not exists teacher_board_strokes (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references study_rooms(id) on delete cascade,
  points jsonb not null,
  color text not null default '#33E0FF',
  size int not null default 3,
  created_by uuid references profiles(id) on delete set null,
  is_ai boolean not null default false,
  created_at timestamptz not null default now()
);
alter table teacher_board_strokes enable row level security;
drop policy if exists "teacher board readable by room members" on teacher_board_strokes;
create policy "teacher board readable by room members" on teacher_board_strokes for select
  using (exists (select 1 from study_room_members m where m.room_id = teacher_board_strokes.room_id and m.user_id = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "teacher can draw on board" on teacher_board_strokes;
create policy "teacher can draw on board" on teacher_board_strokes for insert
  with check (
    auth.uid() = created_by
    and exists (
      select 1 from study_rooms r
      where r.id = room_id
      and (
        r.created_by = auth.uid()
        or r.teacher_id = auth.uid()
        or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
      )
    )
  );
drop policy if exists "teacher can clear board" on teacher_board_strokes;
create policy "teacher can clear board" on teacher_board_strokes for delete
  using (
    exists (select 1 from study_rooms r where r.id = room_id and r.created_by = auth.uid())
    or exists (select 1 from study_rooms r where r.id = room_id and r.teacher_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );

create table if not exists study_room_now_playing (
  room_id uuid primary key references study_rooms(id) on delete cascade,
  video_id text not null,
  title text,
  started_at timestamptz not null default now(),
  set_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table study_rooms enable row level security;
alter table study_room_members enable row level security;
alter table study_room_messages enable row level security;
alter table study_room_access_requests enable row level security;
alter table study_room_bans enable row level security;
alter table study_room_notes enable row level security;
alter table study_room_tasks enable row level security;
alter table study_room_whiteboard_strokes enable row level security;
alter table study_room_now_playing enable row level security;

-- study_rooms: admins can create any room (free or VIP with any price);
-- anyone else's own room must carry a real monthly price — they can still
-- invite specific friends in for free afterwards (a separate members
-- policy below), but a stranger joining by code has to pay/request access.
drop policy if exists "rooms readable by everyone" on study_rooms;
create policy "rooms readable by everyone" on study_rooms for select using (true);

drop policy if exists "authenticated users can create rooms" on study_rooms;
create policy "authenticated users can create rooms" on study_rooms for insert
  with check (
    auth.uid() = created_by
    and (
      exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
      or (is_premium = true and price > 0)
    )
  );

drop policy if exists "creator or admin can update room" on study_rooms;
create policy "creator or admin can update room" on study_rooms for update
  using (auth.uid() = created_by or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "creator or admin can delete room" on study_rooms;
create policy "creator or admin can delete room" on study_rooms for delete
  using (auth.uid() = created_by or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "room membership readable by everyone" on study_room_members;
create policy "room membership readable by everyone" on study_room_members for select using (true);

-- SECURITY/BUG FIX (#2): this used to only allow a self-join when the room
-- was free, or when the joining user's own profile role was already
-- 'admin'/'premium' — an ordinary student with a host-approved, unexpired
-- VIP access request could never actually complete their own join, because
-- nothing here checked study_room_access_requests at all. Added.
--
-- SECURITY FIX (#17): this also used to have no ban check at all — a banned
-- user couldn't join through the app's UI (which checks study_room_bans in
-- JavaScript first), but nothing stopped them from calling the Supabase
-- API directly from the browser console to insert themselves anyway. Now
-- blocked at the database level too, so the frontend check is a UX nicety,
-- not the actual security boundary.
drop policy if exists "users can join a room if allowed" on study_room_members;
create policy "users can join a room if allowed" on study_room_members for insert
  with check (
    auth.uid() = user_id
    and not exists (select 1 from study_room_bans b where b.room_id = room_id and b.user_id = auth.uid())
    and exists (
      select 1 from study_rooms r
      where r.id = room_id
      and (
        r.is_premium = false
        or r.created_by = auth.uid()
        or exists (select 1 from profiles p where p.id = auth.uid() and p.role in ('admin','premium'))
        or exists (
          select 1 from study_room_access_requests a
          where a.room_id = r.id and a.user_id = auth.uid() and a.status = 'approved'
          and (a.expires_at is null or a.expires_at > now())
        )
      )
    )
  );

-- Lets the host/admin add ANY approved user straight into the room
-- (the policy above only lets people add themselves).
drop policy if exists "host/admin can add a member after approving access" on study_room_members;
create policy "host/admin can add a member after approving access"
  on study_room_members for insert
  with check (
    exists (select 1 from study_rooms r where r.id = room_id and r.created_by = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "users can leave a room" on study_room_members;
create policy "users can leave a room" on study_room_members for delete using (auth.uid() = user_id);
drop policy if exists "host or admin can remove a member" on study_room_members;
create policy "host or admin can remove a member" on study_room_members for delete
  using (
    exists (select 1 from study_rooms r where r.id = study_room_members.room_id and r.created_by = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );

-- BUG FIX: study_room_members had RLS enabled but no UPDATE policy at all,
-- so "Make co-host" silently matched zero rows (no error, no effect).
-- NOTE (#16): this intentionally only lets the room's actual creator (or a
-- platform admin) change a member's row — a co-host does NOT get this
-- permission, so co-hosts can't promote/demote/remove other members or
-- touch anyone's row via the database, only via whatever the app's UI
-- explicitly exposes to them (currently: nothing at the DB level).
drop policy if exists "room host or admin can update a member's row" on study_room_members;
create policy "room host or admin can update a member's row" on study_room_members for update
  using (
    exists (select 1 from study_rooms r where r.id = study_room_members.room_id and r.created_by = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  )
  with check (
    exists (select 1 from study_rooms r where r.id = study_room_members.room_id and r.created_by = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "members can read room messages" on study_room_messages;
create policy "members can read room messages" on study_room_messages for select
  using (exists (select 1 from study_room_members m where m.room_id = study_room_messages.room_id and m.user_id = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "members can send room messages" on study_room_messages;
create policy "members can send room messages" on study_room_messages for insert
  with check (auth.uid() = sender_id and exists (select 1 from study_room_members m where m.room_id = study_room_messages.room_id and m.user_id = auth.uid()));

drop policy if exists "users see own requests, host/admin see all for their room" on study_room_access_requests;
create policy "users see own requests, host/admin see all for their room"
  on study_room_access_requests for select
  using (
    auth.uid() = user_id
    or exists (select 1 from study_rooms r where r.id = room_id and r.created_by = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "users can request access to a room" on study_room_access_requests;
create policy "users can request access to a room"
  on study_room_access_requests for insert
  with check (auth.uid() = user_id);
drop policy if exists "host/admin can resolve requests for their room" on study_room_access_requests;
create policy "host/admin can resolve requests for their room"
  on study_room_access_requests for update
  using (
    exists (select 1 from study_rooms r where r.id = room_id and r.created_by = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "host/admin can view bans" on study_room_bans;
create policy "host/admin can view bans" on study_room_bans for select
  using (exists (select 1 from study_rooms r where r.id = room_id and r.created_by = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "host/admin can ban" on study_room_bans;
create policy "host/admin can ban" on study_room_bans for insert
  with check (exists (select 1 from study_rooms r where r.id = room_id and r.created_by = auth.uid())
              or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "host/admin can unban" on study_room_bans;
create policy "host/admin can unban" on study_room_bans for delete
  using (exists (select 1 from study_rooms r where r.id = room_id and r.created_by = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "members can read shared notes" on study_room_notes;
create policy "members can read shared notes" on study_room_notes for select
  using (exists (select 1 from study_room_members m where m.room_id = study_room_notes.room_id and m.user_id = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "members can create shared notes" on study_room_notes;
create policy "members can create shared notes" on study_room_notes for insert
  with check (exists (select 1 from study_room_members m where m.room_id = room_id and m.user_id = auth.uid()));
drop policy if exists "members can edit shared notes" on study_room_notes;
create policy "members can edit shared notes" on study_room_notes for update
  using (exists (select 1 from study_room_members m where m.room_id = study_room_notes.room_id and m.user_id = auth.uid()));

drop policy if exists "members can read tasks" on study_room_tasks;
create policy "members can read tasks" on study_room_tasks for select
  using (exists (select 1 from study_room_members m where m.room_id = study_room_tasks.room_id and m.user_id = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "members can add tasks" on study_room_tasks;
create policy "members can add tasks" on study_room_tasks for insert
  with check (auth.uid() = created_by and exists (select 1 from study_room_members m where m.room_id = room_id and m.user_id = auth.uid()));
drop policy if exists "members can update tasks" on study_room_tasks;
create policy "members can update tasks" on study_room_tasks for update
  using (exists (select 1 from study_room_members m where m.room_id = study_room_tasks.room_id and m.user_id = auth.uid()));
drop policy if exists "members can delete tasks" on study_room_tasks;
create policy "members can delete tasks" on study_room_tasks for delete
  using (exists (select 1 from study_room_members m where m.room_id = study_room_tasks.room_id and m.user_id = auth.uid()));

drop policy if exists "members can read whiteboard" on study_room_whiteboard_strokes;
create policy "members can read whiteboard" on study_room_whiteboard_strokes for select
  using (exists (select 1 from study_room_members m where m.room_id = study_room_whiteboard_strokes.room_id and m.user_id = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "members can draw on whiteboard" on study_room_whiteboard_strokes;
create policy "members can draw on whiteboard" on study_room_whiteboard_strokes for insert
  with check (auth.uid() = created_by and exists (select 1 from study_room_members m where m.room_id = room_id and m.user_id = auth.uid()));
drop policy if exists "members can clear whiteboard" on study_room_whiteboard_strokes;
create policy "members can clear whiteboard" on study_room_whiteboard_strokes for delete
  using (exists (select 1 from study_room_members m where m.room_id = study_room_whiteboard_strokes.room_id and m.user_id = auth.uid()));

drop policy if exists "room members can see what's playing" on study_room_now_playing;
create policy "room members can see what's playing" on study_room_now_playing for select
  using (exists (select 1 from study_room_members m where m.room_id = study_room_now_playing.room_id and m.user_id = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "room members can queue a song" on study_room_now_playing;
create policy "room members can queue a song" on study_room_now_playing for insert
  with check (exists (select 1 from study_room_members m where m.room_id = room_id and m.user_id = auth.uid()));
drop policy if exists "room members can change the song" on study_room_now_playing;
create policy "room members can change the song" on study_room_now_playing for update
  using (exists (select 1 from study_room_members m where m.room_id = study_room_now_playing.room_id and m.user_id = auth.uid()));

-- ------------------------------------------------------------
-- TESTS (practice "Test" + scheduled "Live Test")
-- ------------------------------------------------------------
create table if not exists tests (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subject_id int references subjects(id),
  is_live boolean not null default false,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists test_questions (
  id uuid primary key default gen_random_uuid(),
  test_id uuid references tests(id) on delete cascade,
  question text not null,
  options jsonb not null,
  correct_index int not null,
  created_at timestamptz not null default now()
);
create table if not exists test_attempts (
  id uuid primary key default gen_random_uuid(),
  test_id uuid references tests(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  answers jsonb not null default '{}'::jsonb,
  score int not null default 0,
  total int not null default 0,
  submitted_at timestamptz not null default now()
);
alter table test_attempts add column if not exists answers jsonb not null default '{}'::jsonb;

alter table tests enable row level security;
alter table test_questions enable row level security;
alter table test_attempts enable row level security;

drop policy if exists "tests readable by everyone" on tests;
create policy "tests readable by everyone" on tests for select using (true);
drop policy if exists "admins can create tests" on tests;
create policy "admins can create tests" on tests for insert
  with check (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "admins can update tests" on tests;
create policy "admins can update tests" on tests for update
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "admins can delete tests" on tests;
create policy "admins can delete tests" on tests for delete
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "test questions readable by everyone" on test_questions;
create policy "test questions readable by everyone" on test_questions for select using (true);
drop policy if exists "admins can add test questions" on test_questions;
create policy "admins can add test questions" on test_questions for insert
  with check (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "admins can delete test questions" on test_questions;
create policy "admins can delete test questions" on test_questions for delete
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

-- SECURITY (#21): users can only ever insert an attempt as themselves, and
-- there is deliberately NO update/delete policy on test_attempts — with
-- RLS enabled and no such policy, Postgres denies all updates/deletes by
-- default, so nobody (not even the test-taker) can alter a score after
-- it's submitted.
drop policy if exists "users see their own attempts, admins see all" on test_attempts;
create policy "users see their own attempts, admins see all" on test_attempts for select
  using (auth.uid() = user_id or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "users submit their own attempt" on test_attempts;
create policy "users submit their own attempt" on test_attempts for insert
  with check (auth.uid() = user_id);

-- SECURITY FIX (#21): the client used to compute score/total itself and
-- the database just stored whatever number it was told — trivially
-- editable from the browser console before hitting submit. This trigger
-- recomputes the real score from the submitted answers and the actual
-- answer key in test_questions, and overwrites score/total with the
-- correct numbers no matter what the client sent.
-- KNOWN LIMITATION (documented, not fixed here): test_questions.correct_index
-- is still readable by any signed-in client via a normal select before they
-- submit — there's no backend in this project to hide it selectively.
-- This trigger stops *score* tampering; it doesn't hide the answer key.
create or replace function public.verify_test_attempt_score()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  computed_score int;
  computed_total int;
begin
  select count(*) into computed_total from test_questions where test_id = new.test_id;
  select count(*) into computed_score
    from test_questions q
    where q.test_id = new.test_id
    and (new.answers ->> q.id::text)::int = q.correct_index;
  new.score := coalesce(computed_score, 0);
  new.total := coalesce(computed_total, 0);
  return new;
end;
$$;

drop trigger if exists verify_test_attempt_score_trigger on test_attempts;
create trigger verify_test_attempt_score_trigger
  before insert on test_attempts
  for each row execute procedure public.verify_test_attempt_score();

-- ------------------------------------------------------------
-- STORAGE — profile photos, note files, room files (see security note
-- at the top of this file about the public-read trade-off)
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('attachments', 'attachments', true)
on conflict (id) do nothing;

drop policy if exists "attachments are publicly viewable" on storage.objects;
create policy "attachments are publicly viewable"
  on storage.objects for select
  using (bucket_id = 'attachments');

drop policy if exists "authenticated users can upload attachments" on storage.objects;
create policy "authenticated users can upload attachments"
  on storage.objects for insert
  with check (bucket_id = 'attachments' and auth.role() = 'authenticated');

drop policy if exists "users can update their own uploaded files" on storage.objects;
create policy "users can update their own uploaded files"
  on storage.objects for update
  using (bucket_id = 'attachments' and owner = auth.uid());

drop policy if exists "users can delete their own uploaded files" on storage.objects;
create policy "users can delete their own uploaded files"
  on storage.objects for delete
  using (bucket_id = 'attachments' and owner = auth.uid());

-- ------------------------------------------------------------
-- REALTIME — add every live-updating table to the publication.
-- Wrapped so re-running this script never fails just because a table is
-- already in the publication (Postgres has no "add table if not exists"
-- for publications, so this fakes it with exception handling).
-- ------------------------------------------------------------
do $$
begin
  begin alter publication supabase_realtime add table live_messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table private_messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table answers; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table questions; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table study_room_messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table study_room_access_requests; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table study_room_now_playing; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table study_room_whiteboard_strokes; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table teacher_board_strokes; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table study_room_tasks; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table study_room_notes; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table friend_requests; exception when duplicate_object then null; end;
end $$;

-- ============================================================
-- To make yourself an admin after signing up once, run (replace the email):
-- update profiles set role = 'admin'
-- where id = (select id from auth.users where email = 'you@example.com');
-- ============================================================

-- ============================================================
-- CHAT APPEARANCE — themes/fonts for Live Chat, Doubt (Public) Chat,
-- and Private Chat, with the permission split the app requires:
--   - Live Chat & Doubt Chat: ONE shared look for everyone, editable by
--     admins only (host-controlled).
--   - Private Chat: one shared look per conversation, editable by either
--     participant (both-controlled).
-- ============================================================
create table if not exists app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table app_settings enable row level security;
drop policy if exists "app settings readable by everyone" on app_settings;
create policy "app settings readable by everyone" on app_settings for select using (true);
drop policy if exists "only admins can change app settings" on app_settings;
create policy "only admins can change app settings" on app_settings for all
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

create table if not exists conversation_appearance (
  conversation_id uuid primary key references conversations(id) on delete cascade,
  value jsonb not null,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table conversation_appearance enable row level security;
drop policy if exists "participants can read their chat appearance" on conversation_appearance;
create policy "participants can read their chat appearance" on conversation_appearance for select
  using (exists (select 1 from conversations c where c.id = conversation_id and (c.user_a = auth.uid() or c.user_b = auth.uid())));
drop policy if exists "either participant can set their chat appearance" on conversation_appearance;
create policy "either participant can set their chat appearance" on conversation_appearance for all
  using (exists (select 1 from conversations c where c.id = conversation_id and (c.user_a = auth.uid() or c.user_b = auth.uid())))
  with check (auth.uid() = updated_by and exists (select 1 from conversations c where c.id = conversation_id and (c.user_a = auth.uid() or c.user_b = auth.uid())));

-- ============================================================
-- DISCUSSION ROOMS — study room + classroom + debate + leaderboard
-- Design notes (why some things are merged instead of exactly matching
-- the spec's table list): scores live as columns on discussion_answers
-- rather than a separate discussion_scores table (one row already IS one
-- score), the leaderboard is COMPUTED from discussion_answers rather than
-- a stored discussion_leaderboards table (a computed view can never drift
-- out of sync with the real answers, which a stored copy could), "raise
-- hand" is a column on membership rather than its own table, and there is
-- one teacher_id column per room rather than a discussion_room_teachers
-- table (this app supports exactly one teacher per room at a time, which
-- matches the "Current Teacher" singular design in the spec). This keeps
-- the schema smaller without losing any required capability, per the
-- brief's own instruction to avoid unnecessary duplicate tables.
-- ============================================================

create table if not exists discussion_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text unique not null,          -- e.g. DR-2026-0001
  name text not null,
  description text,
  subject_id int references subjects(id),
  host_id uuid references profiles(id) on delete set null,
  teacher_id uuid references profiles(id) on delete set null,
  max_members int not null default 30,
  privacy text not null default 'public',  -- public | private | invite_only
  scoring_enabled boolean not null default true,
  leaderboard_enabled boolean not null default true,
  medals_enabled boolean not null default true,
  penalty_enabled boolean not null default false,  -- host choice: off-topic answers get 0 vs a configured penalty
  rules text[] default array[
    'Respect everyone.','Explain your reasoning.','No spam.',
    'No copied answers.','No personal attacks.','Stay on topic.','Give others a chance.'
  ],
  status text not null default 'open',     -- open | live | ended | archived
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

create table if not exists discussion_room_members (
  room_id uuid references discussion_rooms(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  hand_raised boolean not null default false,
  hand_raised_at timestamptz,
  primary key (room_id, user_id)
);

create table if not exists discussion_topics (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references discussion_rooms(id) on delete cascade,
  title text not null,
  description text,
  subject_id int references subjects(id),
  difficulty text default 'medium',        -- easy | medium | hard
  discussion_minutes int default 20,
  image_url text,
  file_url text,
  is_active boolean not null default true,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists discussion_rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references discussion_rooms(id) on delete cascade,
  topic_id uuid references discussion_topics(id) on delete cascade,
  round_number int not null default 1,
  round_type text not null default 'knowledge', -- knowledge|thinking|advice|challenge|final
  question text not null,
  timer_seconds int default 60,
  status text not null default 'pending',  -- pending | active | ended
  current_participant_id uuid references profiles(id) on delete set null,
  started_at timestamptz,
  ended_at timestamptz,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists discussion_answers (
  id uuid primary key default gen_random_uuid(),
  round_id uuid references discussion_rounds(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  content text not null,
  submitted_at timestamptz not null default now(),
  time_taken_seconds int,
  -- Scoring: 0-10 each, only a host/teacher-authorized update may set these
  -- (see the trigger + policies below) — never trusted from client insert.
  knowledge_score int not null default 0,
  reasoning_score int not null default 0,
  creativity_score int not null default 0,
  relevance_score int not null default 0,
  communication_score int not null default 0,
  bonus_points int not null default 0,
  total_score int generated always as (
    knowledge_score + reasoning_score + creativity_score + relevance_score + communication_score + bonus_points
  ) stored,
  feedback text,
  evaluated_by uuid references profiles(id) on delete set null,
  evaluated_at timestamptz,
  unique (round_id, user_id)
);

create table if not exists discussion_polls (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references discussion_rooms(id) on delete cascade,
  question text not null,
  is_active boolean not null default true,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists discussion_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid references discussion_polls(id) on delete cascade,
  label text not null,
  position int not null default 0
);
create table if not exists discussion_poll_votes (
  poll_id uuid references discussion_polls(id) on delete cascade,
  option_id uuid references discussion_poll_options(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  voted_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

create table if not exists discussion_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references discussion_rooms(id) on delete cascade,
  sender_id uuid references profiles(id) on delete set null,
  content text not null,
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists discussion_room_files (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references discussion_rooms(id) on delete cascade,
  uploaded_by uuid references profiles(id) on delete set null,
  file_url text not null,
  file_name text not null,
  created_at timestamptz not null default now()
);

-- Only ever written by the award_discussion_winners() function below
-- (security definer) — there is deliberately NO insert policy for regular
-- users, so a student cannot award themselves a medal no matter what API
-- call they try.
create table if not exists discussion_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade,
  room_id uuid references discussion_rooms(id) on delete set null,
  room_code text,
  topic_title text,
  award_type text not null,     -- champion | best_thinker | most_creative | knowledge_master | best_communicator | helpful_student
  medal_level text not null,    -- bronze | silver | gold | champion | master_thinker
  score int not null default 0,
  awarded_at timestamptz not null default now()
);

alter table discussion_rooms add column if not exists teacher_type text;
alter table discussion_rooms add column if not exists bot_teacher_id text;
alter table discussion_rooms enable row level security;
alter table discussion_room_members enable row level security;
alter table discussion_topics enable row level security;
alter table discussion_rounds enable row level security;
alter table discussion_answers enable row level security;
alter table discussion_polls enable row level security;
alter table discussion_poll_options enable row level security;
alter table discussion_poll_votes enable row level security;
alter table discussion_messages enable row level security;
alter table discussion_room_files enable row level security;
alter table discussion_achievements enable row level security;

-- ---- helper predicate reused across many policies below ----
-- (Postgres has no boolean macros, so this is just repeated inline, but
-- documented once here for clarity.)
-- "is host or admin"    : r.host_id = auth.uid() OR profiles.role='admin'
-- "is host/teacher/admin": above OR r.teacher_id = auth.uid()
-- "is member"           : exists row in discussion_room_members

drop policy if exists "rooms readable by everyone if public, else members/host/teacher/admin" on discussion_rooms;
create policy "rooms readable by everyone if public, else members/host/teacher/admin" on discussion_rooms for select
  using (
    privacy = 'public'
    or host_id = auth.uid() or teacher_id = auth.uid()
    or exists (select 1 from discussion_room_members m where m.room_id = id and m.user_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "authenticated users can create a discussion room" on discussion_rooms;
create policy "authenticated users can create a discussion room" on discussion_rooms for insert
  with check (auth.uid() = host_id);
drop policy if exists "host or admin can update room" on discussion_rooms;
create policy "host or admin can update room" on discussion_rooms for update
  using (host_id = auth.uid() or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "host or admin can delete/archive room" on discussion_rooms;
create policy "host or admin can delete/archive room" on discussion_rooms for delete
  using (host_id = auth.uid() or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "membership readable by everyone" on discussion_room_members;
create policy "membership readable by everyone" on discussion_room_members for select using (true);
drop policy if exists "users can join a public/invited room themselves" on discussion_room_members;
create policy "users can join a public/invited room themselves" on discussion_room_members for insert
  with check (
    auth.uid() = user_id
    and exists (select 1 from discussion_rooms r where r.id = room_id and r.privacy = 'public')
  );
drop policy if exists "host/admin can add any member" on discussion_room_members;
create policy "host/admin can add any member" on discussion_room_members for insert
  with check (exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
              or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "users can update their own membership row (raise hand)" on discussion_room_members;
create policy "users can update their own membership row (raise hand)" on discussion_room_members for update
  using (auth.uid() = user_id or exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())));
drop policy if exists "users can leave, host/admin can remove" on discussion_room_members;
create policy "users can leave, host/admin can remove" on discussion_room_members for delete
  using (auth.uid() = user_id or exists (select 1 from discussion_rooms r where r.id = room_id and r.host_id = auth.uid())
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "topics readable if room readable" on discussion_topics;
create policy "topics readable if room readable" on discussion_topics for select
  using (exists (select 1 from discussion_rooms r where r.id = room_id));
drop policy if exists "host or teacher can manage topics" on discussion_topics;
create policy "host or teacher can manage topics" on discussion_topics for all
  using (exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
              or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "rounds readable by room members" on discussion_rounds;
create policy "rounds readable by room members" on discussion_rounds for select
  using (exists (select 1 from discussion_room_members m where m.room_id = discussion_rounds.room_id and m.user_id = auth.uid())
         or exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "host or teacher can manage rounds" on discussion_rounds;
create policy "host or teacher can manage rounds" on discussion_rounds for all
  using (exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
              or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "answers readable by room members" on discussion_answers;
create policy "answers readable by room members" on discussion_answers for select
  using (exists (
    select 1 from discussion_rounds rd join discussion_room_members m on m.room_id = rd.room_id
    where rd.id = round_id and m.user_id = auth.uid()
  ) or exists (
    select 1 from discussion_rounds rd join discussion_rooms r on r.id = rd.room_id
    where rd.id = round_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())
  ) or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

-- SECURITY (#38): a student may only insert their OWN answer, only during
-- their OWN turn (or an open/untargeted round), and score columns default
-- to 0 regardless of what they send — see the trigger below that hard-locks
-- them for non-host/teacher inserts, so "score:1000" in a crafted request
-- is simply overwritten back to 0 before the row is ever stored.
drop policy if exists "members submit their own answer on their turn" on discussion_answers;
create policy "members submit their own answer on their turn" on discussion_answers for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from discussion_rounds rd
      join discussion_room_members m on m.room_id = rd.room_id and m.user_id = auth.uid()
      where rd.id = round_id and rd.status = 'active'
      and (rd.current_participant_id is null or rd.current_participant_id = auth.uid())
    )
  );
drop policy if exists "host or teacher can score an answer" on discussion_answers;
create policy "host or teacher can score an answer" on discussion_answers for update
  using (exists (
    select 1 from discussion_rounds rd join discussion_rooms r on r.id = rd.room_id
    where rd.id = round_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())
  ) or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

create or replace function public.protect_discussion_answer_scores()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_authorized boolean;
begin
  select exists (
    select 1 from discussion_rounds rd join discussion_rooms r on r.id = rd.room_id
    where rd.id = new.round_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())
  ) or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  into is_authorized;

  if tg_op = 'INSERT' and not is_authorized then
    -- a student's own submission always starts at zero score — only a
    -- follow-up UPDATE by the host/teacher (allowed by the policy above)
    -- can ever change these numbers.
    new.knowledge_score := 0; new.reasoning_score := 0; new.creativity_score := 0;
    new.relevance_score := 0; new.communication_score := 0; new.bonus_points := 0;
    new.evaluated_by := null; new.evaluated_at := null;
  end if;

  if tg_op = 'INSERT' and is_authorized then
    -- host/teacher/admin inserting directly: clamp scores to valid range
    new.evaluated_by := auth.uid();
    new.evaluated_at := now();
    new.knowledge_score := greatest(0, least(10, coalesce(new.knowledge_score,0)));
    new.reasoning_score := greatest(0, least(10, coalesce(new.reasoning_score,0)));
    new.creativity_score := greatest(0, least(10, coalesce(new.creativity_score,0)));
    new.relevance_score := greatest(0, least(10, coalesce(new.relevance_score,0)));
    new.communication_score := greatest(0, least(10, coalesce(new.communication_score,0)));
    new.bonus_points := greatest(0, least(20, coalesce(new.bonus_points,0)));
  end if;

  if tg_op = 'UPDATE' and not is_authorized then
    -- a student editing their own answer text can't smuggle in a score
    -- change either — scores are pinned to whatever they already were.
    new.knowledge_score := old.knowledge_score; new.reasoning_score := old.reasoning_score;
    new.creativity_score := old.creativity_score; new.relevance_score := old.relevance_score;
    new.communication_score := old.communication_score; new.bonus_points := old.bonus_points;
    new.evaluated_by := old.evaluated_by; new.evaluated_at := old.evaluated_at;
  end if;

  if tg_op = 'UPDATE' and is_authorized then
    new.evaluated_by := auth.uid();
    new.evaluated_at := now();
    -- clamp every score to the documented 0-10 range (0-50+bonus total)
    new.knowledge_score := greatest(0, least(10, coalesce(new.knowledge_score,0)));
    new.reasoning_score := greatest(0, least(10, coalesce(new.reasoning_score,0)));
    new.creativity_score := greatest(0, least(10, coalesce(new.creativity_score,0)));
    new.relevance_score := greatest(0, least(10, coalesce(new.relevance_score,0)));
    new.communication_score := greatest(0, least(10, coalesce(new.communication_score,0)));
    new.bonus_points := greatest(0, least(20, coalesce(new.bonus_points,0)));
  end if;

  return new;
end;
$$;
drop trigger if exists protect_discussion_answer_scores_trigger on discussion_answers;
create trigger protect_discussion_answer_scores_trigger
  before insert or update on discussion_answers
  for each row execute procedure public.protect_discussion_answer_scores();

drop policy if exists "polls readable by room members" on discussion_polls;
create policy "polls readable by room members" on discussion_polls for select
  using (
    exists (select 1 from discussion_room_members m where m.room_id = discussion_polls.room_id and m.user_id = auth.uid())
    or exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "host or teacher can manage polls" on discussion_polls;
create policy "host or teacher can manage polls" on discussion_polls for all
  using (exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())))
  with check (exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())));

drop policy if exists "poll options readable by room members" on discussion_poll_options;
create policy "poll options readable by room members" on discussion_poll_options for select
  using (exists (select 1 from discussion_polls pl where pl.id = poll_id));
drop policy if exists "host or teacher can manage poll options" on discussion_poll_options;
create policy "host or teacher can manage poll options" on discussion_poll_options for all
  using (exists (select 1 from discussion_polls pl join discussion_rooms r on r.id = pl.room_id where pl.id = poll_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())))
  with check (exists (select 1 from discussion_polls pl join discussion_rooms r on r.id = pl.room_id where pl.id = poll_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())));

drop policy if exists "poll votes readable by room members" on discussion_poll_votes;
create policy "poll votes readable by room members" on discussion_poll_votes for select
  using (
    exists (select 1 from discussion_polls pl join discussion_room_members m on m.room_id = pl.room_id where pl.id = poll_id and m.user_id = auth.uid())
    or exists (select 1 from discussion_polls pl join discussion_rooms r on r.id = pl.room_id where pl.id = poll_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "members vote once per poll" on discussion_poll_votes;
create policy "members vote once per poll" on discussion_poll_votes for insert
  with check (auth.uid() = user_id and exists (select 1 from discussion_polls pl join discussion_room_members m on m.room_id = pl.room_id where pl.id = poll_id and m.user_id = auth.uid()));

drop policy if exists "messages readable by room members" on discussion_messages;
create policy "messages readable by room members" on discussion_messages for select
  using (
    exists (select 1 from discussion_room_members m where m.room_id = discussion_messages.room_id and m.user_id = auth.uid())
    or exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "members can send messages" on discussion_messages;
create policy "members can send messages" on discussion_messages for insert
  with check (auth.uid() = sender_id and exists (select 1 from discussion_room_members m where m.room_id = room_id and m.user_id = auth.uid()));
drop policy if exists "host/teacher/author can pin or delete messages" on discussion_messages;
create policy "host/teacher/author can pin or delete messages" on discussion_messages for update
  using (auth.uid() = sender_id or exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())));
drop policy if exists "host/teacher/author can delete messages" on discussion_messages;
create policy "host/teacher/author can delete messages" on discussion_messages for delete
  using (auth.uid() = sender_id or exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
         or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "files readable by room members" on discussion_room_files;
create policy "files readable by room members" on discussion_room_files for select
  using (
    exists (select 1 from discussion_room_members m where m.room_id = discussion_room_files.room_id and m.user_id = auth.uid())
    or exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid()))
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "host or teacher can upload room files" on discussion_room_files;
create policy "host or teacher can upload room files" on discussion_room_files for insert
  with check (auth.uid() = uploaded_by and exists (select 1 from discussion_rooms r where r.id = room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())));

-- SECURITY (#39): achievements are readable by everyone (they show on
-- public profiles) but have NO insert/update policy for ordinary users at
-- all — the only way a row appears here is through the function below,
-- which runs with elevated privileges and is only callable by a room's
-- host/teacher/admin.
drop policy if exists "achievements readable by everyone" on discussion_achievements;
create policy "achievements readable by everyone" on discussion_achievements for select using (true);

-- SECURITY (#37): appointing/removing/changing a teacher is just an UPDATE
-- to discussion_rooms.teacher_id, already covered by "host or admin can
-- update room" above — so only the room's actual host (or a platform
-- admin) can ever change who the teacher is. A teacher can never appoint
-- themselves or another teacher, and appointing someone never touches
-- their global profiles.role, so they never become a global admin.

-- Computes and stores the winners for a finished discussion room. Callable
-- only by that room's host/teacher (or a platform admin) — this is the
-- ONLY path by which discussion_achievements ever gets a new row, which is
-- what actually prevents self-awarded medals (#39), not just a policy.
create or replace function public.award_discussion_winners(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  is_authorized boolean;
  r_code text; r_topic text;
begin
  select exists (
    select 1 from discussion_rooms r where r.id = p_room_id and (r.host_id = auth.uid() or r.teacher_id = auth.uid())
  ) or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  into is_authorized;
  if not is_authorized then
    raise exception 'Only the host or teacher can finalize this discussion.';
  end if;

  select room_code into r_code from discussion_rooms where id = p_room_id;
  select title into r_topic from discussion_topics where room_id = p_room_id and is_active = true order by created_at desc limit 1;

  -- 🏆 Discussion Champion — highest total score across the room
  insert into discussion_achievements (user_id, room_id, room_code, topic_title, award_type, medal_level, score)
  select a.user_id, p_room_id, r_code, r_topic, 'champion', 'champion', sum(a.total_score)
  from discussion_answers a join discussion_rounds rd on rd.id = a.round_id
  where rd.room_id = p_room_id
  group by a.user_id order by sum(a.total_score) desc limit 1;

  -- 🧠 Best Thinker — highest average reasoning score
  insert into discussion_achievements (user_id, room_id, room_code, topic_title, award_type, medal_level, score)
  select a.user_id, p_room_id, r_code, r_topic, 'best_thinker', 'gold', round(avg(a.reasoning_score))
  from discussion_answers a join discussion_rounds rd on rd.id = a.round_id
  where rd.room_id = p_room_id
  group by a.user_id order by avg(a.reasoning_score) desc limit 1;

  -- 💡 Most Creative
  insert into discussion_achievements (user_id, room_id, room_code, topic_title, award_type, medal_level, score)
  select a.user_id, p_room_id, r_code, r_topic, 'most_creative', 'gold', round(avg(a.creativity_score))
  from discussion_answers a join discussion_rounds rd on rd.id = a.round_id
  where rd.room_id = p_room_id
  group by a.user_id order by avg(a.creativity_score) desc limit 1;

  -- 📚 Knowledge Master
  insert into discussion_achievements (user_id, room_id, room_code, topic_title, award_type, medal_level, score)
  select a.user_id, p_room_id, r_code, r_topic, 'knowledge_master', 'gold', round(avg(a.knowledge_score))
  from discussion_answers a join discussion_rounds rd on rd.id = a.round_id
  where rd.room_id = p_room_id
  group by a.user_id order by avg(a.knowledge_score) desc limit 1;

  -- 🗣 Best Communicator
  insert into discussion_achievements (user_id, room_id, room_code, topic_title, award_type, medal_level, score)
  select a.user_id, p_room_id, r_code, r_topic, 'best_communicator', 'gold', round(avg(a.communication_score))
  from discussion_answers a join discussion_rounds rd on rd.id = a.round_id
  where rd.room_id = p_room_id
  group by a.user_id order by avg(a.communication_score) desc limit 1;

  update discussion_rooms set status = 'ended', ended_at = now() where id = p_room_id;
end;
$$;
grant execute on function public.award_discussion_winners(uuid) to authenticated;

-- ============================================================
-- DISCUSSION ROOM LEARNING — Revise, Memorise, Writing, Interview, Talks
-- ============================================================

-- Learning / revision sessions inside a discussion room
create table if not exists discussion_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references discussion_rooms(id) on delete cascade,
  title text not null,
  type text not null default 'revision', -- revision | interview | writing | talk
  topic text,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Interview scenarios / situations for practice
create table if not exists interview_scenarios (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references discussion_sessions(id) on delete cascade,
  title text not null,
  situation text not null,        -- e.g. "Job interview for software developer"
  user_role text,                 -- user's role in the interview
  ai_role text,                   -- interviewer / AI role
  difficulty text default 'medium',
  created_at timestamptz not null default now()
);

-- Turn-by-turn interview chat / voice
create table if not exists interview_turns (
  id uuid primary key default gen_random_uuid(),
  scenario_id uuid references interview_scenarios(id) on delete cascade,
  speaker text not null,          -- 'user' | 'interviewer' | 'ai'
  content text not null,
  audio_url text,
  created_at timestamptz not null default now()
);

-- Collaborative writing drafts per discussion room
create table if not exists discussion_writing_drafts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references discussion_rooms(id) on delete cascade,
  user_id uuid references profiles(id) on delete set null,
  title text,
  content text,
  topic text,
  is_pinned boolean default false,
  updated_at timestamptz not null default now()
);

-- Flashcards for Revise / Memorise (spaced repetition)
create table if not exists discussion_flashcards (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references discussion_rooms(id) on delete cascade,
  user_id uuid references profiles(id) on delete set null,
  question text not null,
  answer text not null,
  next_review timestamptz,
  interval_days int default 1,
  created_at timestamptz not null default now()
);

-- RLS
alter table discussion_sessions enable row level security;
alter table interview_scenarios enable row level security;
alter table interview_turns enable row level security;
alter table discussion_writing_drafts enable row level security;
alter table discussion_flashcards enable row level security;

-- Policies
drop policy if exists "discussion sessions readable by room members" on discussion_sessions;
create policy "discussion sessions readable by room members" on discussion_sessions for select
  using (
    exists (select 1 from discussion_room_members m where m.room_id = discussion_sessions.room_id and m.user_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "users can create discussion sessions" on discussion_sessions;
create policy "users can create discussion sessions" on discussion_sessions for insert
  with check (auth.uid() = created_by);

drop policy if exists "interview scenarios readable by room members" on interview_scenarios;
create policy "interview scenarios readable by room members" on interview_scenarios for select
  using (
    exists (select 1 from discussion_sessions s join discussion_room_members m on m.room_id = s.room_id and m.user_id = auth.uid() where s.id = interview_scenarios.session_id)
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "users can create interview scenarios" on interview_scenarios;
create policy "users can create interview scenarios" on interview_scenarios for insert
  with check (
    exists (select 1 from discussion_sessions s where s.id = interview_scenarios.session_id and s.created_by = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "interview turns readable by room members" on interview_turns;
create policy "interview turns readable by room members" on interview_turns for select
  using (
    exists (select 1 from interview_scenarios i join discussion_sessions s on s.id = i.session_id join discussion_room_members m on m.room_id = s.room_id and m.user_id = auth.uid() where i.id = interview_turns.scenario_id)
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "users can insert interview turns" on interview_turns;
create policy "users can insert interview turns" on interview_turns for insert
  with check (
    exists (select 1 from interview_scenarios i join discussion_sessions s on s.id = i.session_id join discussion_room_members m on m.room_id = s.room_id and m.user_id = auth.uid() where i.id = interview_turns.scenario_id)
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "writing drafts readable by room members" on discussion_writing_drafts;
create policy "writing drafts readable by room members" on discussion_writing_drafts for select
  using (
    exists (select 1 from discussion_room_members m where m.room_id = discussion_writing_drafts.room_id and m.user_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "users manage their own writing drafts" on discussion_writing_drafts;
create policy "users manage their own writing drafts" on discussion_writing_drafts for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "flashcards readable by room members" on discussion_flashcards;
create policy "flashcards readable by room members" on discussion_flashcards for select
  using (
    exists (select 1 from discussion_room_members m where m.room_id = discussion_flashcards.room_id and m.user_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  );
drop policy if exists "users manage their own flashcards" on discussion_flashcards;
create policy "users manage their own flashcards" on discussion_flashcards for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Realtime for new tables
do $$
begin
  begin alter publication supabase_realtime add table discussion_messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_rounds; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_answers; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_room_members; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_poll_votes; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_topics; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_polls; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_poll_options; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_room_files; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_achievements; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table app_settings; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table conversation_appearance; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_sessions; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table interview_scenarios; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table interview_turns; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_writing_drafts; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table discussion_flashcards; exception when duplicate_object then null; end;
end $$;

-- ===== 01_moderator_delete_policies.sql =====
-- ============================================================
-- Host / Teacher / Admin ko chat messages delete karne ki permission  (v3)
-- Supabase Dashboard -> SQL Editor mein poora paste karke Run karo.
-- Dobara chalaoge to bhi theek hai (purana kuch nahi hatata, data safe rehta hai).
--
-- schema.sql dekhne ke baad: tumhara live database schema.sql se peeche lag raha hai
-- (study_rooms / discussion_rooms mein teacher_id column nahi mila), isliye pehle
-- wo columns jod rahe hain. App ka code inhe pehle se maanta hai, to study room mein
-- teacher lagana bhi isse chalne lagega.
-- ============================================================

-- 0) Teacher wale columns (agar pehle se hain to kuch nahi hota)
alter table public.study_rooms      add column if not exists teacher_id uuid references public.profiles(id) on delete set null;
alter table public.study_rooms      add column if not exists teacher_type text;
alter table public.study_rooms      add column if not exists bot_teacher_id text;
alter table public.discussion_rooms add column if not exists teacher_id uuid references public.profiles(id) on delete set null;
alter table public.discussion_rooms add column if not exists teacher_type text;
alter table public.discussion_rooms add column if not exists bot_teacher_id text;

-- 1) Discussion room: host, teacher ya admin kisi bhi message ko delete kar sake
--    (schema.sql mein ye pehle se hai; yahan dobara isliye ki live DB mein na ho to bhi chale)
drop policy if exists "mods delete discussion messages" on public.discussion_messages;
create policy "mods delete discussion messages"
on public.discussion_messages for delete to authenticated
using (
  exists (
    select 1 from public.discussion_rooms r
    where r.id = discussion_messages.room_id
      and (r.host_id = auth.uid() or r.teacher_id = auth.uid())
  )
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
);

-- 2) Study room: host (room banane wala), teacher ya admin message delete kar sake
--    (schema.sql mein study room messages ki koi delete policy nahi thi — ye nayi hai)
drop policy if exists "mods delete study room messages" on public.study_room_messages;
create policy "mods delete study room messages"
on public.study_room_messages for delete to authenticated
using (
  exists (
    select 1 from public.study_rooms r
    where r.id = study_room_messages.room_id
      and (r.created_by = auth.uid() or r.teacher_id = auth.uid())
  )
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
);

-- 3) (Optional) Message delete hone par uski photo/video bhi storage se hat jaye, space bache.
--    Sirf chat ki files (chat-media/ aur room-files/) — avatars ya notes ko haath nahi lagta.
--    (Pehle se "users can delete their own uploaded files" policy hai jo uploader ko deti hai.)
drop policy if exists "mods delete chat files" on storage.objects;
create policy "mods delete chat files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'attachments'
  and (name like 'chat-media/%' or name like 'room-files/%')
  and (
    exists (select 1 from public.discussion_rooms r where r.host_id = auth.uid() or r.teacher_id = auth.uid())
    or exists (select 1 from public.study_rooms r where r.created_by = auth.uid() or r.teacher_id = auth.uid())
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  )
);


-- ===== 02_ncert_syllabus_phase1_class10_11_12.sql =====
-- ============================================================
-- NCERT syllabus — Phase 1: Class 10, 11, 12 (Science, Maths, Social Science / Physics, Chemistry, Maths, Biology)
-- Supabase Dashboard -> SQL Editor -> poora paste karke Run.
-- Dobara chalaana safe hai: kuch duplicate nahi banta, aur kuch delete nahi hota.
--
-- Chapter lists NCERT ki abhi chal rahi (2023 ke baad rationalised) books ke hisaab se hain.
-- Class 10 aur 11 ki nayi NCERT books 2027-28 se aayengi; Class 12 abhi purani wali hi chal rahi hai.
-- ============================================================

-- 1) Class / book / chapter-number ke liye naye columns
alter table public.subjects add column if not exists class_level text;      -- 'LKG','UKG','1'..'12'
alter table public.subjects add column if not exists board text default 'NCERT';
alter table public.subjects add column if not exists book text;
alter table public.topics   add column if not exists position int;          -- chapter number (order)

-- 2) Subjects + chapters daalo
do $$
declare
  d jsonb := $json$
[
 {
  "name": "Class 10 · Science",
  "icon": "🔬",
  "class_level": "10",
  "board": "NCERT",
  "book": "Science",
  "chapters": [
   "Chemical Reactions and Equations",
   "Acids, Bases and Salts",
   "Metals and Non-metals",
   "Carbon and its Compounds",
   "Life Processes",
   "Control and Coordination",
   "How do Organisms Reproduce?",
   "Heredity",
   "Light – Reflection and Refraction",
   "The Human Eye and the Colourful World",
   "Electricity",
   "Magnetic Effects of Electric Current",
   "Our Environment"
  ]
 },
 {
  "name": "Class 10 · Mathematics",
  "icon": "📐",
  "class_level": "10",
  "board": "NCERT",
  "book": "Mathematics",
  "chapters": [
   "Real Numbers",
   "Polynomials",
   "Pair of Linear Equations in Two Variables",
   "Quadratic Equations",
   "Arithmetic Progressions",
   "Triangles",
   "Coordinate Geometry",
   "Introduction to Trigonometry",
   "Some Applications of Trigonometry",
   "Circles",
   "Areas Related to Circles",
   "Surface Areas and Volumes",
   "Statistics",
   "Probability"
  ]
 },
 {
  "name": "Class 10 · History",
  "icon": "🏛️",
  "class_level": "10",
  "board": "NCERT",
  "book": "India and the Contemporary World – II",
  "chapters": [
   "The Rise of Nationalism in Europe",
   "Nationalism in India",
   "The Making of a Global World",
   "The Age of Industrialisation",
   "Print Culture and the Modern World"
  ]
 },
 {
  "name": "Class 10 · Geography",
  "icon": "🌏",
  "class_level": "10",
  "board": "NCERT",
  "book": "Contemporary India – II",
  "chapters": [
   "Resources and Development",
   "Forest and Wildlife Resources",
   "Water Resources",
   "Agriculture",
   "Minerals and Energy Resources",
   "Manufacturing Industries",
   "Lifelines of National Economy"
  ]
 },
 {
  "name": "Class 10 · Political Science",
  "icon": "⚖️",
  "class_level": "10",
  "board": "NCERT",
  "book": "Democratic Politics – II",
  "chapters": [
   "Power Sharing",
   "Federalism",
   "Gender, Religion and Caste",
   "Political Parties",
   "Outcomes of Democracy"
  ]
 },
 {
  "name": "Class 10 · Economics",
  "icon": "💹",
  "class_level": "10",
  "board": "NCERT",
  "book": "Understanding Economic Development",
  "chapters": [
   "Development",
   "Sectors of the Indian Economy",
   "Money and Credit",
   "Globalisation and the Indian Economy",
   "Consumer Rights"
  ]
 },
 {
  "name": "Class 11 · Physics",
  "icon": "⚛️",
  "class_level": "11",
  "board": "NCERT",
  "book": "Physics (Part 1 & 2)",
  "chapters": [
   "Units and Measurements",
   "Motion in a Straight Line",
   "Motion in a Plane",
   "Laws of Motion",
   "Work, Energy and Power",
   "System of Particles and Rotational Motion",
   "Gravitation",
   "Mechanical Properties of Solids",
   "Mechanical Properties of Fluids",
   "Thermal Properties of Matter",
   "Thermodynamics",
   "Kinetic Theory",
   "Oscillations",
   "Waves"
  ]
 },
 {
  "name": "Class 11 · Chemistry",
  "icon": "🧪",
  "class_level": "11",
  "board": "NCERT",
  "book": "Chemistry (Part 1 & 2)",
  "chapters": [
   "Some Basic Concepts of Chemistry",
   "Structure of Atom",
   "Classification of Elements and Periodicity in Properties",
   "Chemical Bonding and Molecular Structure",
   "Thermodynamics",
   "Equilibrium",
   "Redox Reactions",
   "Organic Chemistry – Some Basic Principles and Techniques",
   "Hydrocarbons"
  ]
 },
 {
  "name": "Class 11 · Mathematics",
  "icon": "📐",
  "class_level": "11",
  "board": "NCERT",
  "book": "Mathematics",
  "chapters": [
   "Sets",
   "Relations and Functions",
   "Trigonometric Functions",
   "Complex Numbers and Quadratic Equations",
   "Linear Inequalities",
   "Permutations and Combinations",
   "Binomial Theorem",
   "Sequences and Series",
   "Straight Lines",
   "Conic Sections",
   "Introduction to Three Dimensional Geometry",
   "Limits and Derivatives",
   "Statistics",
   "Probability"
  ]
 },
 {
  "name": "Class 11 · Biology",
  "icon": "🧬",
  "class_level": "11",
  "board": "NCERT",
  "book": "Biology",
  "chapters": [
   "The Living World",
   "Biological Classification",
   "Plant Kingdom",
   "Animal Kingdom",
   "Morphology of Flowering Plants",
   "Anatomy of Flowering Plants",
   "Structural Organisation in Animals",
   "Cell: The Unit of Life",
   "Biomolecules",
   "Cell Cycle and Cell Division",
   "Photosynthesis in Higher Plants",
   "Respiration in Plants",
   "Plant Growth and Development",
   "Breathing and Exchange of Gases",
   "Body Fluids and Circulation",
   "Excretory Products and their Elimination",
   "Locomotion and Movement",
   "Neural Control and Coordination",
   "Chemical Coordination and Integration"
  ]
 },
 {
  "name": "Class 12 · Physics",
  "icon": "⚛️",
  "class_level": "12",
  "board": "NCERT",
  "book": "Physics (Part 1 & 2)",
  "chapters": [
   "Electric Charges and Fields",
   "Electrostatic Potential and Capacitance",
   "Current Electricity",
   "Moving Charges and Magnetism",
   "Magnetism and Matter",
   "Electromagnetic Induction",
   "Alternating Current",
   "Electromagnetic Waves",
   "Ray Optics and Optical Instruments",
   "Wave Optics",
   "Dual Nature of Radiation and Matter",
   "Atoms",
   "Nuclei",
   "Semiconductor Electronics: Materials, Devices and Simple Circuits"
  ]
 },
 {
  "name": "Class 12 · Chemistry",
  "icon": "🧪",
  "class_level": "12",
  "board": "NCERT",
  "book": "Chemistry (Part 1 & 2)",
  "chapters": [
   "Solutions",
   "Electrochemistry",
   "Chemical Kinetics",
   "The d- and f-Block Elements",
   "Coordination Compounds",
   "Haloalkanes and Haloarenes",
   "Alcohols, Phenols and Ethers",
   "Aldehydes, Ketones and Carboxylic Acids",
   "Amines",
   "Biomolecules"
  ]
 },
 {
  "name": "Class 12 · Mathematics",
  "icon": "📐",
  "class_level": "12",
  "board": "NCERT",
  "book": "Mathematics (Part 1 & 2)",
  "chapters": [
   "Relations and Functions",
   "Inverse Trigonometric Functions",
   "Matrices",
   "Determinants",
   "Continuity and Differentiability",
   "Application of Derivatives",
   "Integrals",
   "Application of Integrals",
   "Differential Equations",
   "Vector Algebra",
   "Three Dimensional Geometry",
   "Linear Programming",
   "Probability"
  ]
 },
 {
  "name": "Class 12 · Biology",
  "icon": "🧬",
  "class_level": "12",
  "board": "NCERT",
  "book": "Biology",
  "chapters": [
   "Sexual Reproduction in Flowering Plants",
   "Human Reproduction",
   "Reproductive Health",
   "Principles of Inheritance and Variation",
   "Molecular Basis of Inheritance",
   "Evolution",
   "Human Health and Disease",
   "Microbes in Human Welfare",
   "Biotechnology: Principles and Processes",
   "Biotechnology and its Applications",
   "Organisms and Populations",
   "Ecosystem",
   "Biodiversity and Conservation"
  ]
 }
]
$json$::jsonb;
  item jsonb; sid int; i int; ch text;
begin
  for item in select * from jsonb_array_elements(d) loop
    insert into public.subjects (name, icon, class_level, board, book)
    values (item->>'name', item->>'icon', item->>'class_level', item->>'board', item->>'book')
    on conflict (name) do update
      set class_level = excluded.class_level, board = excluded.board, book = excluded.book,
          icon = coalesce(public.subjects.icon, excluded.icon)
    returning id into sid;

    i := 0;
    for ch in select jsonb_array_elements_text(item->'chapters') loop
      i := i + 1;
      update public.topics set position = i where subject_id = sid and name = ch;
      if not found then
        insert into public.topics (subject_id, name, position) values (sid, ch, i);
      end if;
    end loop;
  end loop;
end $$;


-- ===== 03_ncert_syllabus_phase2_class9.sql =====
-- ============================================================
-- NCERT syllabus — Phase 2: Class 9 (NAYA syllabus/nayi books + PURANA syllabus/purani books)
-- Supabase Dashboard -> SQL Editor -> poora paste karke Run. Dobara chalaana safe hai.
--
-- NAYA (2026-27 se): Science "Exploration" (13), Maths "Ganita Manjari" (14)
-- PURANA (rationalised books): Science, Maths, History, Geography, Political Science, Economics
-- Abhi baaki hai (agle phase mein): Naya Social Science, English "Kaveri", Hindi "Ganga", Sanskrit "Sharada" + purani English/Hindi.
-- ============================================================

alter table public.subjects add column if not exists class_level text;
alter table public.subjects add column if not exists board text default 'NCERT';
alter table public.subjects add column if not exists book text;
alter table public.subjects add column if not exists edition text;          -- 'new' (naya syllabus) / 'old' (purana syllabus)
alter table public.topics   add column if not exists position int;

do $$
declare
  d jsonb := $json$
[
 {
  "name": "Class 9 · Science (New)",
  "icon": "🔬",
  "class_level": "9",
  "edition": "new",
  "board": "NCERT",
  "book": "Exploration (Science, Grade 9)",
  "chapters": [
   "Exploration: Entering the World of Secondary Science",
   "Cell: The Building Block of Life",
   "Tissues in Action",
   "Describing Motion Around Us",
   "Exploring Mixtures and their Separation",
   "How Forces Affect Motion",
   "Work, Energy, and Simple Machines",
   "Journey Inside the Atom",
   "Atomic Foundations of Matter",
   "Sound Waves: Characteristics and Applications",
   "Reproduction: How Life Continues",
   "Patterns in Life: Diversity and Classification",
   "Earth as a System: Energy, Matter, and Life"
  ]
 },
 {
  "name": "Class 9 · Mathematics (New)",
  "icon": "📐",
  "class_level": "9",
  "edition": "new",
  "board": "NCERT",
  "book": "Ganita Manjari (Part 1 & 2)",
  "chapters": [
   "Orienting Yourself: The Use of Coordinates",
   "Introduction to Linear Polynomials",
   "The World of Numbers",
   "Exploring Algebraic Identities",
   "I’m Up and Down, and Round and Round",
   "Measuring Space: Perimeter and Area",
   "The Mathematics of Maybe: Introduction to Probability",
   "Predicting What Comes Next: Exploring Sequences and Progressions",
   "Propositions and their Converses",
   "How Quantities Combine: Understanding Data",
   "The World of Algorithms",
   "Quadrilaterals",
   "Two Variables, One Line",
   "Math of Space: Surface Area and Volume"
  ]
 },
 {
  "name": "Class 9 · Science (Old)",
  "icon": "🔬",
  "class_level": "9",
  "edition": "old",
  "board": "NCERT",
  "book": "Science (old NCERT)",
  "chapters": [
   "Matter in Our Surroundings",
   "Is Matter Around Us Pure?",
   "Atoms and Molecules",
   "Structure of the Atom",
   "The Fundamental Unit of Life",
   "Tissues",
   "Motion",
   "Force and Laws of Motion",
   "Gravitation",
   "Work and Energy",
   "Sound",
   "Improvement in Food Resources"
  ]
 },
 {
  "name": "Class 9 · Mathematics (Old)",
  "icon": "📐",
  "class_level": "9",
  "edition": "old",
  "board": "NCERT",
  "book": "Mathematics (old NCERT)",
  "chapters": [
   "Number Systems",
   "Polynomials",
   "Coordinate Geometry",
   "Linear Equations in Two Variables",
   "Introduction to Euclid’s Geometry",
   "Lines and Angles",
   "Triangles",
   "Quadrilaterals",
   "Circles",
   "Heron’s Formula",
   "Surface Areas and Volumes",
   "Statistics"
  ]
 },
 {
  "name": "Class 9 · History (Old)",
  "icon": "🏛️",
  "class_level": "9",
  "edition": "old",
  "board": "NCERT",
  "book": "India and the Contemporary World – I (old NCERT)",
  "chapters": [
   "The French Revolution",
   "Socialism in Europe and the Russian Revolution",
   "Nazism and the Rise of Hitler",
   "Forest Society and Colonialism",
   "Pastoralists in the Modern World"
  ]
 },
 {
  "name": "Class 9 · Geography (Old)",
  "icon": "🌏",
  "class_level": "9",
  "edition": "old",
  "board": "NCERT",
  "book": "Contemporary India – I (old NCERT)",
  "chapters": [
   "India – Size and Location",
   "Physical Features of India",
   "Drainage",
   "Climate",
   "Natural Vegetation and Wildlife",
   "Population"
  ]
 },
 {
  "name": "Class 9 · Political Science (Old)",
  "icon": "⚖️",
  "class_level": "9",
  "edition": "old",
  "board": "NCERT",
  "book": "Democratic Politics – I (old NCERT)",
  "chapters": [
   "What is Democracy? Why Democracy?",
   "Constitutional Design",
   "Electoral Politics",
   "Working of Institutions",
   "Democratic Rights"
  ]
 },
 {
  "name": "Class 9 · Economics (Old)",
  "icon": "💹",
  "class_level": "9",
  "edition": "old",
  "board": "NCERT",
  "book": "Economics (old NCERT)",
  "chapters": [
   "The Story of Village Palampur",
   "People as Resource",
   "Poverty as a Challenge",
   "Food Security in India"
  ]
 }
]
$json$::jsonb;
  item jsonb; sid int; i int; ch text;
begin
  for item in select * from jsonb_array_elements(d) loop
    insert into public.subjects (name, icon, class_level, board, book, edition)
    values (item->>'name', item->>'icon', item->>'class_level', item->>'board', item->>'book', item->>'edition')
    on conflict (name) do update
      set class_level = excluded.class_level, board = excluded.board, book = excluded.book, edition = excluded.edition,
          icon = coalesce(public.subjects.icon, excluded.icon)
    returning id into sid;

    i := 0;
    for ch in select jsonb_array_elements_text(item->'chapters') loop
      i := i + 1;
      update public.topics set position = i where subject_id = sid and name = ch;
      if not found then
        insert into public.topics (subject_id, name, position) values (sid, ch, i);
      end if;
    end loop;
  end loop;
end $$;


-- ===== 04_notes_mindmaps_class10.sql =====
-- ============================================================
-- Chapter-wise NOTES + MIND MAPS + DIAGRAMS (Class 10: Science 13 + Maths 14 chapters)  — v2
-- Supabase SQL Editor mein poora paste karke Run. Dobara chalaana safe hai
-- (same chapter ka note dobara nahi banta, sirf update ho jaata hai).
-- PEHLE ncert_syllabus_phase1.sql chal chuki honi chahiye.
--
-- Notes, mind maps aur diagrams is project ke liye naye likhe/banaaye gaye hain (NCERT book se copy nahi kiye).
-- ============================================================

alter table public.notes add column if not exists mindmap jsonb;       -- mind map (branches + leaves)
alter table public.notes add column if not exists diagrams jsonb;      -- labelled diagrams (SVG)
alter table public.notes add column if not exists chapter_key text;    -- duplicate rokne ke liye
create unique index if not exists notes_chapter_key_uidx on public.notes (chapter_key);

do $$
declare
  d jsonb := $json$
[{"subject":"Class 10 · Science","no":1,"key":"ncert|10|Science|01","title":"Ch 1 · Chemical Reactions and Equations","excerpt":"Signs of a chemical reaction, balancing equations, five types of reactions, oxidation-reduction, corrosion and rancidity.","content":"## Kya hota hai chemical reaction\n- Reactants break and form new substances (products). Signs: change in colour, gas evolved, precipitate formed, change in temperature or state.\n- A chemical equation shows this in symbols. It must be **balanced**: the number of atoms of each element is the same on both sides (law of conservation of mass).\n- Write physical states: (s) solid, (l) liquid, (g) gas, (aq) aqueous solution.\n## Types of reactions\n- **Combination:** two or more substances form one product. CaO + H₂O → Ca(OH)₂\n- **Decomposition:** one substance breaks into simpler ones – by heat (CaCO₃ → CaO + CO₂), electricity (2H₂O → 2H₂ + O₂) or light (2AgCl → 2Ag + Cl₂).\n- **Displacement:** a more reactive element displaces a less reactive one. Fe + CuSO₄ → FeSO₄ + Cu\n- **Double displacement:** two compounds exchange ions. Na₂SO₄ + BaCl₂ → BaSO₄↓ + 2NaCl\n- **Exothermic** reactions release heat (burning, respiration); **endothermic** reactions absorb heat.\n## Oxidation and reduction (redox)\n- Oxidation = gain of oxygen or loss of hydrogen. Reduction = loss of oxygen or gain of hydrogen. Both happen together.\n## In daily life\n- **Corrosion:** slow eating away of metals by air and moisture, e.g. rusting of iron.\n- **Rancidity:** oils and fats turn bad on oxidation. Prevent it with antioxidants, airtight containers and nitrogen flushing of chips packets.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Chemical Reactions & Equations","branches":[{"t":"Signs of reaction","c":["Colour change","Gas evolved","Precipitate formed","Temperature change"]},{"t":"Balancing","c":["Same atoms both sides","Law of conservation of mass","Write states (s)(l)(g)(aq)"]},{"t":"Types","c":["Combination","Decomposition (heat, light, electricity)","Displacement","Double displacement"]},{"t":"Energy","c":["Exothermic – gives heat","Endothermic – absorbs heat"]},{"t":"Redox","c":["Oxidation = gain of O / loss of H","Reduction = loss of O / gain of H"]},{"t":"Daily life","c":["Corrosion (rusting)","Rancidity of oils","Prevention: paint, antioxidants"]},{"t":"Key terms","c":["Reactant: substance that reacts","Product: new substance formed","Precipitate: insoluble solid formed","Catalyst: speeds up, not used up"]},{"t":"Exam tips","c":["Balance the equation before answering","Write physical states and conditions (heat, light, catalyst)","Corrosion and rancidity are oxidation examples"]}]},"diagrams":[{"t":"Types of chemical reactions","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 310\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"310\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Four types of chemical reactions</text><rect x=\"24\" y=\"46\" width=\"296\" height=\"112\" rx=\"12\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"1.5\"/><text x=\"172\" y=\"74\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Combination</text><text x=\"172\" y=\"104\" font-size=\"16\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">A + B → AB</text><text x=\"172\" y=\"134\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">e.g. CaO + H₂O → Ca(OH)₂</text><rect x=\"342\" y=\"46\" width=\"296\" height=\"112\" rx=\"12\" fill=\"#fff3e0\" stroke=\"#2f7df6\" stroke-width=\"1.5\"/><text x=\"490\" y=\"74\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Decomposition</text><text x=\"490\" y=\"104\" font-size=\"16\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">AB → A + B</text><text x=\"490\" y=\"134\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">e.g. CaCO₃ → CaO + CO₂</text><rect x=\"24\" y=\"174\" width=\"296\" height=\"112\" rx=\"12\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.5\"/><text x=\"172\" y=\"202\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Displacement</text><text x=\"172\" y=\"232\" font-size=\"16\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">A + BC → AC + B</text><text x=\"172\" y=\"262\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">e.g. Fe + CuSO₄ → FeSO₄ + Cu</text><rect x=\"342\" y=\"174\" width=\"296\" height=\"112\" rx=\"12\" fill=\"#fce4ec\" stroke=\"#2f7df6\" stroke-width=\"1.5\"/><text x=\"490\" y=\"202\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Double displacement</text><text x=\"490\" y=\"232\" font-size=\"16\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">AB + CD → AD + CB</text><text x=\"490\" y=\"262\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">e.g. Na₂SO₄ + BaCl₂ → BaSO₄↓ + 2NaCl</text></svg>"}]},{"subject":"Class 10 · Science","no":2,"key":"ncert|10|Science|02","title":"Ch 2 · Acids, Bases and Salts","excerpt":"Indicators, properties of acids and bases, pH scale and important salts like baking soda, washing soda and bleaching powder.","content":"## Acids and bases\n- Acids are sour, turn blue litmus red and give H⁺ ions in water. Bases are bitter and soapy, turn red litmus blue and give OH⁻ ions. A base soluble in water is an **alkali**.\n- Indicators: litmus, phenolphthalein (colourless in acid, pink in base), methyl orange, turmeric.\n## Reactions to remember\n- Acid + metal → salt + hydrogen gas (burns with a pop sound).\n- Acid + metal carbonate/hydrogencarbonate → salt + CO₂ + H₂O (CO₂ turns lime water milky).\n- Acid + base → salt + water (**neutralisation**).\n- Metal oxide + acid → salt + water; non-metal oxide + base → salt + water.\n## pH scale\n- pH 0–14. pH < 7 acidic, 7 neutral, > 7 basic. Lower pH = more H⁺ ions = stronger acid.\n- Uses: tooth decay starts below pH 5.5; antacids treat acidity; soil pH matters for crops.\n## Important salts\n- **Common salt (NaCl):** chlor-alkali process gives NaOH, Cl₂ and H₂.\n- **Baking soda (NaHCO₃):** antacid and in baking powder; mild non-corrosive base.\n- **Washing soda (Na₂CO₃·10H₂O):** made by heating baking soda, then crystallising; removes hardness of water.\n- **Bleaching powder (CaOCl₂):** Cl₂ + Ca(OH)₂; used for disinfecting water and bleaching.\n- **Plaster of Paris (CaSO₄·½H₂O):** from gypsum heated at 373 K; sets into a hard mass with water.\n- Water of crystallisation: CuSO₄·5H₂O is blue, turns white on heating.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Acids, Bases & Salts","branches":[{"t":"Indicators","c":["Litmus: red ↔ blue","Phenolphthalein: pink in base","Methyl orange","Turmeric"]},{"t":"Acids","c":["Sour taste, give H⁺","Blue litmus → red","HCl, H₂SO₄, HNO₃"]},{"t":"Bases","c":["Bitter, soapy, give OH⁻","Red litmus → blue","Alkali = soluble base"]},{"t":"Reactions","c":["Acid + metal → salt + H₂","Acid + carbonate → salt + CO₂ + H₂O","Acid + base → salt + water"]},{"t":"pH scale","c":["0–14","7 = neutral","Teeth, antacids, soil"]},{"t":"Key salts","c":["NaCl, baking soda, washing soda","Bleaching powder","Plaster of Paris"]},{"t":"Key terms","c":["Indicator: shows acid/base by colour","Neutralisation: acid + base → salt + water","Salt: product of acid-base reaction","Water of crystallisation: fixed water in crystals"]},{"t":"Exam tips","c":["Neutral pH = 7, acids below, bases above","Know formulae: NaHCO₃, Na₂CO₃·10H₂O, CaOCl₂","Plaster of Paris: CaSO₄·½H₂O from gypsum"]}]},"diagrams":[{"t":"pH scale with everyday examples","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 255\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"255\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">The pH scale</text><rect x=\"30\" y=\"70\" width=\"40\" height=\"40\" fill=\"#e53935\"/><text x=\"50\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">0</text><rect x=\"70\" y=\"70\" width=\"40\" height=\"40\" fill=\"#ef5350\"/><text x=\"90\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">1</text><rect x=\"110\" y=\"70\" width=\"40\" height=\"40\" fill=\"#f4511e\"/><text x=\"130\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">2</text><rect x=\"150\" y=\"70\" width=\"40\" height=\"40\" fill=\"#fb8c00\"/><text x=\"170\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">3</text><rect x=\"190\" y=\"70\" width=\"40\" height=\"40\" fill=\"#fdd835\"/><text x=\"210\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">4</text><rect x=\"230\" y=\"70\" width=\"40\" height=\"40\" fill=\"#c0ca33\"/><text x=\"250\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">5</text><rect x=\"270\" y=\"70\" width=\"40\" height=\"40\" fill=\"#7cb342\"/><text x=\"290\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">6</text><rect x=\"310\" y=\"70\" width=\"40\" height=\"40\" fill=\"#43a047\"/><text x=\"330\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">7</text><rect x=\"350\" y=\"70\" width=\"40\" height=\"40\" fill=\"#26a69a\"/><text x=\"370\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">8</text><rect x=\"390\" y=\"70\" width=\"40\" height=\"40\" fill=\"#26c6da\"/><text x=\"410\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">9</text><rect x=\"430\" y=\"70\" width=\"40\" height=\"40\" fill=\"#29b6f6\"/><text x=\"450\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">10</text><rect x=\"470\" y=\"70\" width=\"40\" height=\"40\" fill=\"#42a5f5\"/><text x=\"490\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">11</text><rect x=\"510\" y=\"70\" width=\"40\" height=\"40\" fill=\"#5c6bc0\"/><text x=\"530\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">12</text><rect x=\"550\" y=\"70\" width=\"40\" height=\"40\" fill=\"#5e35b1\"/><text x=\"570\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">13</text><rect x=\"590\" y=\"70\" width=\"40\" height=\"40\" fill=\"#4527a0\"/><text x=\"610\" y=\"96\" font-size=\"14\" text-anchor=\"middle\" fill=\"#fff\" font-weight=\"bold\">14</text><line x1=\"40\" y1=\"52\" x2=\"300\" y2=\"52\" stroke=\"#e53935\" stroke-width=\"2\" marker-end=\"url(#ar)\"/><text x=\"170\" y=\"46\" font-size=\"12\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">Acidic  (pH &lt; 7)</text><line x1=\"620\" y1=\"52\" x2=\"360\" y2=\"52\" stroke=\"#5e35b1\" stroke-width=\"2\" marker-end=\"url(#ab)\"/><text x=\"490\" y=\"46\" font-size=\"12\" text-anchor=\"middle\" fill=\"#5e35b1\" font-weight=\"bold\">Basic  (pH &gt; 7)</text><text x=\"330\" y=\"46\" font-size=\"12\" text-anchor=\"middle\" fill=\"#16a34a\" font-weight=\"bold\">7 = Neutral</text><line x1=\"90\" y1=\"112\" x2=\"90\" y2=\"138\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"90\" y=\"152\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Stomach</text><text x=\"90\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">acid</text><line x1=\"130\" y1=\"112\" x2=\"130\" y2=\"156\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"130\" y=\"170\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Lemon</text><text x=\"130\" y=\"184\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">juice</text><line x1=\"210\" y1=\"112\" x2=\"210\" y2=\"138\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"210\" y=\"152\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Tomato</text><text x=\"210\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">juice</text><line x1=\"290\" y1=\"112\" x2=\"290\" y2=\"138\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"290\" y=\"152\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Milk</text><line x1=\"330\" y1=\"112\" x2=\"330\" y2=\"138\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"330\" y=\"152\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Pure</text><text x=\"330\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">water</text><line x1=\"370\" y1=\"112\" x2=\"370\" y2=\"138\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"370\" y=\"152\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Baking</text><text x=\"370\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">soda</text><line x1=\"450\" y1=\"112\" x2=\"450\" y2=\"138\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"450\" y=\"152\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Milk of</text><text x=\"450\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">magnesia</text><line x1=\"570\" y1=\"112\" x2=\"570\" y2=\"138\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"570\" y=\"152\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Bleach</text><line x1=\"610\" y1=\"112\" x2=\"610\" y2=\"138\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><text x=\"610\" y=\"152\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">NaOH</text><text x=\"330\" y=\"236.0\" font-size=\"12.5\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Lower pH = more H+ ions = stronger acid.     Higher pH = more OH- ions = stronger base.</text></svg>"}]},{"subject":"Class 10 · Science","no":3,"key":"ncert|10|Science|03","title":"Ch 3 · Metals and Non-metals","excerpt":"Properties, reactivity series, ionic compounds, extraction of metals and prevention of corrosion.","content":"## Physical and chemical properties\n- Metals are lustrous, malleable, ductile and good conductors; non-metals are brittle and poor conductors (graphite is an exception).\n- Metals form basic oxides; some oxides (Al₂O₃, ZnO) are **amphoteric** – they react with both acids and bases.\n- Reactive metals react with water and dilute acids to release hydrogen.\n## Reactivity series\n- K > Na > Ca > Mg > Al > Zn > Fe > Pb > H > Cu > Hg > Ag > Au. A more reactive metal displaces a less reactive one from its salt solution.\n## Ionic compounds\n- Formed by transfer of electrons (metal + non-metal). They have high melting points, are brittle, soluble in water and conduct electricity in molten state or solution.\n## Extraction of metals\n- Ore → concentration → extraction → refining.\n- Highly reactive metals (Na, Mg, Al): electrolysis of molten compounds.\n- Medium reactivity (Zn, Fe, Pb): roast/calcine to oxide, then reduce with carbon.\n- Low reactivity (Hg, Cu): heating the ore.\n- Refining: electrolytic refining gives pure metal at the cathode.\n## Corrosion\n- Rusting needs air and water. Prevent by painting, oiling, **galvanisation** (zinc coating), alloying and tin-plating.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Metals & Non-metals","branches":[{"t":"Properties","c":["Metals: lustre, malleable, ductile","Non-metals: brittle, poor conductors","Amphoteric oxides: Al₂O₃, ZnO"]},{"t":"Reactivity series","c":["K Na Ca Mg Al Zn Fe Pb H Cu Hg Ag Au","Displacement reactions"]},{"t":"Ionic compounds","c":["Electron transfer","High melting point","Conduct when molten/dissolved"]},{"t":"Extraction","c":["Electrolysis (very reactive)","Reduce with carbon (medium)","Heating (least reactive)","Electrolytic refining"]},{"t":"Corrosion","c":["Needs air + water","Galvanisation","Painting, alloying"]},{"t":"Key terms","c":["Malleable: can be beaten into sheets","Ductile: can be drawn into wires","Alloy: mixture of metals","Ore: mineral from which metal is extracted"]},{"t":"Exam tips","c":["Learn the reactivity series with a mnemonic","Cu, Ag, Au do not react with dilute acids","Galvanisation = zinc coating on iron"]}]},"diagrams":[{"t":"Reactivity series","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 365\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"365\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Reactivity series and how metals are extracted</text><rect x=\"120\" y=\"44\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"59\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">K</text><rect x=\"120\" y=\"68\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"83\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Na</text><rect x=\"120\" y=\"92\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"107\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Ca</text><rect x=\"120\" y=\"116\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"131\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Mg</text><rect x=\"120\" y=\"140\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"155\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Al</text><rect x=\"120\" y=\"164\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"179\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Zn</text><rect x=\"120\" y=\"188\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"203\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Fe</text><rect x=\"120\" y=\"212\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"227\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Pb</text><rect x=\"120\" y=\"236\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#fff8e1\" stroke=\"#e8981f\" stroke-width=\"1.4\"/><text x=\"165\" y=\"251\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">H (hydrogen)</text><rect x=\"120\" y=\"260\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"275\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Cu</text><rect x=\"120\" y=\"284\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"299\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Hg</text><rect x=\"120\" y=\"308\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"323\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Ag</text><rect x=\"120\" y=\"332\" width=\"90\" height=\"21\" rx=\"5\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.4\"/><text x=\"165\" y=\"347\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Au</text><line x1=\"70\" y1=\"52\" x2=\"70\" y2=\"340\" stroke=\"#e53935\" stroke-width=\"3\" marker-end=\"url(#ar)\"/><text x=\"52\" y=\"200\" font-size=\"12\" fill=\"#e53935\" font-weight=\"bold\" text-anchor=\"middle\" transform=\"rotate(-90 52 200)\">Reactivity decreases</text><path d=\"M222,44 L232,44 L232,161 L222,161\" fill=\"none\" stroke=\"#e53935\" stroke-width=\"2.5\"/><text x=\"245\" y=\"96.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#e53935\" font-weight=\"bold\">Electrolysis of molten</text><text x=\"245\" y=\"111.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#e53935\" font-weight=\"bold\">compounds</text><text x=\"245\" y=\"126.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#e53935\" font-weight=\"bold\">(very reactive)</text><path d=\"M222,164 L232,164 L232,233 L222,233\" fill=\"none\" stroke=\"#e8981f\" stroke-width=\"2.5\"/><text x=\"245\" y=\"192.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#e8981f\" font-weight=\"bold\">Roast / calcine to oxide,</text><text x=\"245\" y=\"207.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#e8981f\" font-weight=\"bold\">then reduce with carbon</text><text x=\"245\" y=\"222.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#e8981f\" font-weight=\"bold\">(moderately reactive)</text><path d=\"M222,260 L232,260 L232,353 L222,353\" fill=\"none\" stroke=\"#16a34a\" stroke-width=\"2.5\"/><text x=\"245\" y=\"300.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#16a34a\" font-weight=\"bold\">Heat the ore</text><text x=\"245\" y=\"315.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#16a34a\" font-weight=\"bold\">(Cu, Hg) / found free</text><text x=\"245\" y=\"330.5\" font-size=\"12\" text-anchor=\"start\" fill=\"#16a34a\" font-weight=\"bold\">in nature (Ag, Au)</text></svg>"}]},{"subject":"Class 10 · Science","no":4,"key":"ncert|10|Science|04","title":"Ch 4 · Carbon and its Compounds","excerpt":"Covalent bonding, versatility of carbon, hydrocarbons, functional groups, ethanol, ethanoic acid, soaps and detergents.","content":"## Why carbon is special\n- Carbon forms **covalent bonds** by sharing electrons. It is tetravalent and shows **catenation** (long chains, branches, rings), so it forms millions of compounds.\n- Allotropes: diamond (hard, each C bonded to 4 others), graphite (layers, conducts electricity), fullerene C-60.\n## Hydrocarbons\n- Saturated (single bonds): alkanes CₙH₂ₙ₊₂. Unsaturated: alkenes CₙH₂ₙ (double bond), alkynes CₙH₂ₙ₋₂ (triple bond).\n- Functional groups: halo (–Cl, –Br), alcohol (–OH), aldehyde (–CHO), ketone (>C=O), carboxylic acid (–COOH).\n- **Homologous series:** same functional group, successive members differ by –CH₂–.\n## Chemical properties\n- Combustion: burns to give CO₂, water, heat and light (saturated compounds burn with a clean flame).\n- Addition: unsaturated + H₂ (nickel catalyst) → saturated, used to make vanaspati ghee.\n- Substitution: CH₄ + Cl₂ → CH₃Cl + HCl in sunlight.\n## Ethanol and ethanoic acid\n- Ethanol reacts with sodium to give hydrogen, and on heating with conc. H₂SO₄ gives ethene.\n- Ethanoic acid reacts with carbonates to give CO₂. Acid + alcohol → **ester** (sweet smell); esters with NaOH give soap (saponification).\n## Soaps and detergents\n- Soap molecules form **micelles** that trap oily dirt. Soap forms scum with hard water; detergents do not.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Carbon & its Compounds","branches":[{"t":"Bonding","c":["Covalent (sharing)","Tetravalency","Catenation"]},{"t":"Allotropes","c":["Diamond","Graphite","Fullerene C-60"]},{"t":"Hydrocarbons","c":["Alkanes CₙH₂ₙ₊₂","Alkenes CₙH₂ₙ","Alkynes CₙH₂ₙ₋₂"]},{"t":"Functional groups","c":["–OH alcohol","–CHO aldehyde",">C=O ketone","–COOH acid"]},{"t":"Reactions","c":["Combustion","Addition (hydrogenation)","Substitution","Oxidation"]},{"t":"Ethanol & ethanoic acid","c":["Esterification","Reaction with Na","Soaps, micelles, detergents"]},{"t":"Key terms","c":["Catenation: carbon joins carbon in chains","Functional group: decides properties","Homologous series: differ by –CH₂–","Micelle: cluster that traps grease"]},{"t":"Exam tips","c":["Alkane CₙH₂ₙ₊₂, alkene CₙH₂ₙ, alkyne CₙH₂ₙ₋₂","Practise electron-dot structures of CH₄ and C₂H₄","Soap forms micelles; detergents work in hard water"]}]},"diagrams":[{"t":"Structures of ethane, ethene and ethyne","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 245\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"245\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Saturated and unsaturated hydrocarbons</text><text x=\"70\" y=\"125\" font-size=\"18\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">C</text><text x=\"150\" y=\"125\" font-size=\"18\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">C</text><line x1=\"84\" y1=\"120.0\" x2=\"136\" y2=\"120.0\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"30\" y=\"125\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"57.0\" y1=\"120.0\" x2=\"40.0\" y2=\"120.0\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"70\" y=\"81\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"70.0\" y1=\"107.0\" x2=\"70.0\" y2=\"86.0\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"70\" y=\"169\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"70.0\" y1=\"133.0\" x2=\"70.0\" y2=\"154.0\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"190\" y=\"125\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"163.0\" y1=\"120.0\" x2=\"180.0\" y2=\"120.0\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"150\" y=\"81\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"150.0\" y1=\"107.0\" x2=\"150.0\" y2=\"86.0\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"150\" y=\"169\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"150.0\" y1=\"133.0\" x2=\"150.0\" y2=\"154.0\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"110\" y=\"205\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Ethane  C₂H₆</text><text x=\"110\" y=\"224\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">single bond (alkane)</text><text x=\"290\" y=\"125\" font-size=\"18\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">C</text><text x=\"370\" y=\"125\" font-size=\"18\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">C</text><line x1=\"304\" y1=\"116.5\" x2=\"356\" y2=\"116.5\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"304\" y1=\"123.5\" x2=\"356\" y2=\"123.5\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"256\" y=\"91\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"280.80761184457486\" y1=\"110.80761184457488\" x2=\"263.0710678118655\" y2=\"93.07106781186548\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"256\" y=\"159\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"280.80761184457486\" y1=\"129.1923881554251\" x2=\"263.0710678118655\" y2=\"146.92893218813452\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"404\" y=\"91\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"379.19238815542514\" y1=\"110.80761184457488\" x2=\"396.9289321881345\" y2=\"93.07106781186548\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"404\" y=\"159\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"379.19238815542514\" y1=\"129.1923881554251\" x2=\"396.9289321881345\" y2=\"146.92893218813452\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"330\" y=\"205\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Ethene  C₂H₄</text><text x=\"330\" y=\"224\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">double bond (alkene)</text><text x=\"510\" y=\"125\" font-size=\"18\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">C</text><text x=\"590\" y=\"125\" font-size=\"18\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">C</text><line x1=\"524\" y1=\"113.0\" x2=\"576\" y2=\"113.0\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"524\" y1=\"120.0\" x2=\"576\" y2=\"120.0\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"524\" y1=\"127.0\" x2=\"576\" y2=\"127.0\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"470\" y=\"125\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"497.0\" y1=\"120.0\" x2=\"480.0\" y2=\"120.0\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"630\" y=\"125\" font-size=\"15\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">H</text><line x1=\"603.0\" y1=\"120.0\" x2=\"620.0\" y2=\"120.0\" stroke=\"#1b2240\" stroke-width=\"1.6\"/><text x=\"550\" y=\"205\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Ethyne  C₂H₂</text><text x=\"550\" y=\"224\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">triple bond (alkyne)</text></svg>"}]},{"subject":"Class 10 · Science","no":5,"key":"ncert|10|Science|05","title":"Ch 5 · Life Processes","excerpt":"Nutrition, respiration, transportation and excretion in plants and humans.","content":"## Nutrition\n- **Autotrophs** make food by photosynthesis: 6CO₂ + 12H₂O → C₆H₁₂O₆ + 6O₂ + 6H₂O (needs chlorophyll, sunlight, CO₂, water). Gases enter through **stomata**.\n- **Heterotrophs** depend on others for food.\n- Human digestion: mouth (saliva amylase breaks starch) → oesophagus → stomach (HCl, pepsin, mucus) → small intestine (bile emulsifies fats, pancreatic and intestinal enzymes; absorption through villi) → large intestine (water absorbed).\n## Respiration\n- Aerobic: glucose → pyruvate (cytoplasm) → CO₂ + H₂O + energy (mitochondria). Anaerobic: yeast gives ethanol + CO₂; muscles give lactic acid.\n- Energy is stored as **ATP**. Humans breathe through nose, trachea, bronchi and alveoli (gas exchange).\n## Transportation\n- Heart has four chambers; **double circulation** keeps oxygenated and deoxygenated blood separate. Vessels: arteries, veins, capillaries. Blood = plasma, RBC (haemoglobin), WBC, platelets.\n- Plants: **xylem** carries water and minerals (transpiration pull); **phloem** carries food (translocation).\n## Excretion\n- Humans: kidneys (nephrons filter blood) → ureter → bladder → urethra. Dialysis works as an artificial kidney.\n- Plants remove waste as gases, resins, gums and in old leaves/bark.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Life Processes","branches":[{"t":"Nutrition","c":["Photosynthesis","Heterotrophic nutrition","Digestive system: mouth → stomach → intestines"]},{"t":"Respiration","c":["Aerobic vs anaerobic","ATP","Alveoli gas exchange"]},{"t":"Transportation","c":["Heart & double circulation","Blood components","Xylem (water), phloem (food)"]},{"t":"Excretion","c":["Nephron filtration","Kidney → ureter → bladder","Plants: resins, gums, leaves"]},{"t":"Key terms","c":["Stomata: pores for gas exchange","Peristalsis: wave-like movement of gut","Alveoli: air sacs for gas exchange","Nephron: filtering unit of kidney"]},{"t":"Exam tips","c":["Draw and label the digestive system and nephron","Xylem carries water up; phloem carries food","Anaerobic products differ in yeast and muscles"]}]},"diagrams":[{"t":"Digestive pathway","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 285\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"285\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Path of food in the human digestive system</text><rect x=\"20.0\" y=\"46\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"115.0\" y=\"70.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Mouth</text><text x=\"115.0\" y=\"85.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">saliva amylase:</text><text x=\"115.0\" y=\"100.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">starch → sugar</text><rect x=\"235.0\" y=\"46\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"330.0\" y=\"70.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Oesophagus</text><text x=\"330.0\" y=\"85.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">peristaltic</text><text x=\"330.0\" y=\"100.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">movement</text><rect x=\"450.0\" y=\"46\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#fff3e0\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"545.0\" y=\"70.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Stomach</text><text x=\"545.0\" y=\"85.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">HCl, pepsin,</text><text x=\"545.0\" y=\"100.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">mucus: proteins</text><rect x=\"20.0\" y=\"150\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"115.0\" y=\"166.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Small intestine</text><text x=\"115.0\" y=\"181.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">bile, pancreatic &amp;</text><text x=\"115.0\" y=\"196.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">intestinal juice;</text><text x=\"115.0\" y=\"211.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">absorption (villi)</text><rect x=\"235.0\" y=\"150\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"330.0\" y=\"174.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Large intestine</text><text x=\"330.0\" y=\"189.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">water is</text><text x=\"330.0\" y=\"204.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">absorbed</text><rect x=\"450.0\" y=\"150\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#fce4ec\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"545.0\" y=\"174.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Anus</text><text x=\"545.0\" y=\"189.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">egestion of</text><text x=\"545.0\" y=\"204.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">waste</text><line x1=\"212.0\" y1=\"81.0\" x2=\"233.0\" y2=\"81.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"427.0\" y1=\"81.0\" x2=\"448.0\" y2=\"81.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"545.0\" y1=\"118\" x2=\"545.0\" y2=\"133.0\" stroke=\"#6b7280\" stroke-width=\"2\"/><line x1=\"545.0\" y1=\"133.0\" x2=\"115.0\" y2=\"133.0\" stroke=\"#6b7280\" stroke-width=\"2\"/><line x1=\"115.0\" y1=\"133.0\" x2=\"115.0\" y2=\"148\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"212.0\" y1=\"185.0\" x2=\"233.0\" y2=\"185.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"427.0\" y1=\"185.0\" x2=\"448.0\" y2=\"185.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/></svg>"}]},{"subject":"Class 10 · Science","no":6,"key":"ncert|10|Science|06","title":"Ch 6 · Control and Coordination","excerpt":"Nervous system, reflex action, brain, plant hormones and animal hormones.","content":"## Nervous system\n- **Neuron:** dendrite (receives) → cell body → axon (carries impulse). Nerves carry messages between receptors, brain/spinal cord and effectors.\n- **Reflex action:** quick, automatic response (touching a hot object). Path: receptor → sensory neuron → spinal cord → motor neuron → effector (reflex arc).\n- Brain: fore-brain (thinking, memory, hunger), mid-brain, hind-brain (cerebellum – balance; medulla – involuntary actions like heartbeat). Protected by skull and cerebrospinal fluid.\n## Plants\n- Movements: **phototropism** (light), **geotropism** (gravity), **hydrotropism** (water), **chemotropism**. Touch-me-not leaves droop on touch.\n- Hormones: auxin (growth of stem tip), gibberellins (stem growth), cytokinins (cell division), abscisic acid (inhibits growth, wilting), ethylene (ripening).\n## Animal hormones\n- Thyroxine (needs iodine; deficiency causes goitre), insulin (lowers blood sugar; shortage causes diabetes), growth hormone, adrenaline (fight or flight), sex hormones.\n- Hormone level is controlled by **feedback mechanism**.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Control & Coordination","branches":[{"t":"Neuron","c":["Dendrite","Cell body","Axon"]},{"t":"Reflex arc","c":["Receptor","Sensory neuron","Spinal cord","Motor neuron","Effector"]},{"t":"Brain","c":["Fore-brain","Mid-brain","Hind-brain: cerebellum, medulla"]},{"t":"Plant response","c":["Tropisms","Auxin, gibberellin, cytokinin","Abscisic acid, ethylene"]},{"t":"Animal hormones","c":["Thyroxine – goitre","Insulin – diabetes","Adrenaline","Feedback control"]},{"t":"Key terms","c":["Neuron: nerve cell","Synapse: gap between two neurons","Tropism: directional growth response","Hormone: chemical messenger"]},{"t":"Exam tips","c":["Learn the reflex arc order by heart","Auxin = stem growth; abscisic acid = stress, wilting","Insulin from pancreas; thyroxine needs iodine"]}]},"diagrams":[{"t":"Reflex arc","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 235\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"235\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Reflex arc: touching a hot object</text><rect x=\"20.0\" y=\"50\" width=\"140\" height=\"56\" rx=\"9\" fill=\"#fce4ec\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"90.0\" y=\"74.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Stimulus</text><text x=\"90.0\" y=\"89.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">(heat)</text><rect x=\"180.0\" y=\"50\" width=\"140\" height=\"56\" rx=\"9\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"250.0\" y=\"74.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Receptor</text><text x=\"250.0\" y=\"89.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">(skin)</text><rect x=\"340.0\" y=\"50\" width=\"140\" height=\"56\" rx=\"9\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"410.0\" y=\"82.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Sensory neuron</text><rect x=\"500.0\" y=\"50\" width=\"140\" height=\"56\" rx=\"9\" fill=\"#fff3e0\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"570.0\" y=\"82.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Spinal cord</text><rect x=\"20.0\" y=\"146\" width=\"140\" height=\"56\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"90.0\" y=\"178.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Motor neuron</text><rect x=\"180.0\" y=\"146\" width=\"140\" height=\"56\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"250.0\" y=\"170.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Effector</text><text x=\"250.0\" y=\"185.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">(muscle)</text><rect x=\"340.0\" y=\"146\" width=\"140\" height=\"56\" rx=\"9\" fill=\"#fce4ec\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"410.0\" y=\"170.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Response</text><text x=\"410.0\" y=\"185.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">(hand pulled back)</text><line x1=\"162.0\" y1=\"78.0\" x2=\"178.0\" y2=\"78.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"322.0\" y1=\"78.0\" x2=\"338.0\" y2=\"78.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"482.0\" y1=\"78.0\" x2=\"498.0\" y2=\"78.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"570.0\" y1=\"108\" x2=\"570.0\" y2=\"126.0\" stroke=\"#6b7280\" stroke-width=\"2\"/><line x1=\"570.0\" y1=\"126.0\" x2=\"90.0\" y2=\"126.0\" stroke=\"#6b7280\" stroke-width=\"2\"/><line x1=\"90.0\" y1=\"126.0\" x2=\"90.0\" y2=\"144\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"162.0\" y1=\"174.0\" x2=\"178.0\" y2=\"174.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"322.0\" y1=\"174.0\" x2=\"338.0\" y2=\"174.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><text x=\"330\" y=\"215\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\" font-style=\"italic\">The brain is informed too, but the reflex happens first – it saves time.</text></svg>"}]},{"subject":"Class 10 · Science","no":7,"key":"ncert|10|Science|07","title":"Ch 7 · How do Organisms Reproduce?","excerpt":"Asexual and sexual reproduction, reproduction in flowers and humans, and reproductive health.","content":"## Why reproduce\n- Reproduction copies DNA and creates **variation**, which helps species survive changes.\n## Asexual reproduction (one parent)\n- Fission (Amoeba – binary, Plasmodium – multiple), fragmentation (Spirogyra), regeneration (Planaria), budding (Hydra, yeast), vegetative propagation (cutting, layering, grafting in rose, sugarcane), spore formation (Rhizopus).\n## Sexual reproduction in plants\n- Flower parts: sepals, petals, stamens (anther makes pollen), carpel (stigma, style, ovary with ovules).\n- **Pollination** (transfer of pollen to stigma) → **fertilisation** → zygote → embryo; ovule becomes seed, ovary becomes fruit.\n## Human reproduction\n- Male: testes (sperms, testosterone), vas deferens, urethra. Female: ovaries (eggs), oviduct (fertilisation), uterus (embryo grows).\n- Placenta gives nourishment to the embryo. If no fertilisation, the uterine lining breaks down – menstruation (about every 28 days).\n## Reproductive health\n- Contraception: barrier methods, pills, loop/copper-T, surgery. Some methods also prevent infections. Female foeticide is illegal and harms the sex ratio.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"How do Organisms Reproduce?","branches":[{"t":"Importance","c":["DNA copying","Variation"]},{"t":"Asexual","c":["Fission","Budding","Fragmentation & regeneration","Vegetative propagation","Spores"]},{"t":"Flowering plants","c":["Pollination","Fertilisation","Seed and fruit formation"]},{"t":"Humans","c":["Testes, sperms","Ovary, uterus","Placenta","Menstrual cycle"]},{"t":"Health","c":["Contraception","Prevent infections","Stop foeticide"]},{"t":"Key terms","c":["Gamete: sex cell","Zygote: fertilised egg","Placenta: links embryo to mother","Pollination: pollen reaches stigma"]},{"t":"Exam tips","c":["Budding in Hydra, fragmentation in Spirogyra","Pollination comes before fertilisation","Contraception: barrier, hormonal, surgical"]}]},"diagrams":[{"t":"Reproduction in flowering plants","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 275\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"275\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">From pollination to seed and fruit</text><rect x=\"20.0\" y=\"46\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#fff8e1\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"115.0\" y=\"70.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Pollen lands</text><text x=\"115.0\" y=\"85.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">on stigma</text><text x=\"115.0\" y=\"100.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">(pollination)</text><rect x=\"235.0\" y=\"46\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#fff8e1\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"330.0\" y=\"77.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Pollen tube grows</text><text x=\"330.0\" y=\"92.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">through the style</text><rect x=\"450.0\" y=\"46\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"545.0\" y=\"77.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Male gamete reaches</text><text x=\"545.0\" y=\"92.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">ovule in ovary</text><rect x=\"20.0\" y=\"146\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"115.0\" y=\"170.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Fertilisation:</text><text x=\"115.0\" y=\"185.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">male gamete + egg</text><text x=\"115.0\" y=\"200.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">= zygote</text><rect x=\"235.0\" y=\"146\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"330.0\" y=\"170.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Zygote →</text><text x=\"330.0\" y=\"185.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">embryo →</text><text x=\"330.0\" y=\"200.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">seed</text><rect x=\"450.0\" y=\"146\" width=\"190\" height=\"70\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"545.0\" y=\"185.2\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Ovary → fruit</text><line x1=\"212.0\" y1=\"81.0\" x2=\"233.0\" y2=\"81.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"427.0\" y1=\"81.0\" x2=\"448.0\" y2=\"81.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"545.0\" y1=\"118\" x2=\"545.0\" y2=\"131.0\" stroke=\"#6b7280\" stroke-width=\"2\"/><line x1=\"545.0\" y1=\"131.0\" x2=\"115.0\" y2=\"131.0\" stroke=\"#6b7280\" stroke-width=\"2\"/><line x1=\"115.0\" y1=\"131.0\" x2=\"115.0\" y2=\"144\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"212.0\" y1=\"181.0\" x2=\"233.0\" y2=\"181.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"427.0\" y1=\"181.0\" x2=\"448.0\" y2=\"181.0\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/></svg>"}]},{"subject":"Class 10 · Science","no":8,"key":"ncert|10|Science|08","title":"Ch 8 · Heredity","excerpt":"Mendel's experiments, dominant and recessive traits, 3:1 and 9:3:3:1 ratios and sex determination.","content":"## Basics\n- Traits pass from parents to offspring through genes on chromosomes. Variation arises from small changes in DNA copying and from sexual reproduction.\n## Mendel's work with pea plants\n- **Monohybrid cross** (tall × dwarf): F₁ all tall; F₂ ratio 3 tall : 1 dwarf (phenotype) = 1 TT : 2 Tt : 1 tt (genotype).\n- **Dihybrid cross** (round yellow × wrinkled green): F₂ ratio 9 : 3 : 3 : 1 – traits are inherited independently.\n- Dominant trait shows in F₁ (T); recessive trait (t) reappears in F₂.\n## Sex determination in humans\n- 23 pairs of chromosomes; the sex chromosomes are XX in females and XY in males.\n- Mother always gives X. The **father's sperm (X or Y)** decides the sex of the child.\n## Key terms\n- Gene, allele, genotype, phenotype, dominant, recessive.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Heredity","branches":[{"t":"Basics","c":["Genes on chromosomes","Variation"]},{"t":"Mendel's cross","c":["Monohybrid: 3 : 1","Dihybrid: 9 : 3 : 3 : 1","Dominant vs recessive"]},{"t":"Sex determination","c":["XX = girl","XY = boy","Father decides"]},{"t":"Terms","c":["Genotype","Phenotype","Allele"]},{"t":"Key terms","c":["Gene: unit of heredity","Allele: alternative form of a gene","Genotype: genes; phenotype: visible trait","Dominant: expressed in F₁"]},{"t":"Exam tips","c":["Practise Punnett squares for 3:1 and 9:3:3:1","The father decides the sex of the child","Phenotype ratio differs from genotype ratio"]}]},"diagrams":[{"t":"Punnett square","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 300\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"300\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Monohybrid cross: Tt × Tt (tall × tall)</text><text x=\"250\" y=\"64\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Gametes of parent 1</text><text x=\"120\" y=\"86\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Parent 2 gametes</text><rect x=\"180\" y=\"92\" width=\"100\" height=\"34\" rx=\"9\" fill=\"#fff8e1\" stroke=\"#e8981f\" stroke-width=\"1.6\"/><text x=\"230.0\" y=\"114.6\" font-size=\"16\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">T</text><rect x=\"290\" y=\"92\" width=\"100\" height=\"34\" rx=\"9\" fill=\"#fff8e1\" stroke=\"#e8981f\" stroke-width=\"1.6\"/><text x=\"340.0\" y=\"114.6\" font-size=\"16\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">t</text><rect x=\"70\" y=\"132\" width=\"100\" height=\"70\" rx=\"9\" fill=\"#fff8e1\" stroke=\"#e8981f\" stroke-width=\"1.6\"/><text x=\"120.0\" y=\"172.6\" font-size=\"16\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">T</text><rect x=\"70\" y=\"208\" width=\"100\" height=\"70\" rx=\"9\" fill=\"#fff8e1\" stroke=\"#e8981f\" stroke-width=\"1.6\"/><text x=\"120.0\" y=\"248.6\" font-size=\"16\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">t</text><rect x=\"180\" y=\"132\" width=\"100\" height=\"70\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#16a34a\" stroke-width=\"1.6\"/><text x=\"230.0\" y=\"163.25\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">TT</text><text x=\"230.0\" y=\"181.25\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Tall</text><rect x=\"290\" y=\"132\" width=\"100\" height=\"70\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#16a34a\" stroke-width=\"1.6\"/><text x=\"340.0\" y=\"163.25\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Tt</text><text x=\"340.0\" y=\"181.25\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Tall</text><rect x=\"180\" y=\"208\" width=\"100\" height=\"70\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#16a34a\" stroke-width=\"1.6\"/><text x=\"230.0\" y=\"239.25\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Tt</text><text x=\"230.0\" y=\"257.25\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Tall</text><rect x=\"290\" y=\"208\" width=\"100\" height=\"70\" rx=\"9\" fill=\"#fce4ec\" stroke=\"#e53935\" stroke-width=\"1.6\"/><text x=\"340.0\" y=\"239.25\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">tt</text><text x=\"340.0\" y=\"257.25\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Dwarf</text><text x=\"480\" y=\"150\" font-size=\"13\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">Phenotype ratio</text><text x=\"480\" y=\"170\" font-size=\"15\" text-anchor=\"start\" fill=\"#2f7df6\" font-weight=\"bold\">3 Tall : 1 Dwarf</text><text x=\"480\" y=\"210\" font-size=\"13\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">Genotype ratio</text><text x=\"480\" y=\"230\" font-size=\"15\" text-anchor=\"start\" fill=\"#2f7df6\" font-weight=\"bold\">1 TT : 2 Tt : 1 tt</text></svg>"}]},{"subject":"Class 10 · Science","no":9,"key":"ncert|10|Science|09","title":"Ch 9 · Light – Reflection and Refraction","excerpt":"Laws of reflection, mirror and lens formulae, refractive index, power of a lens.","content":"## Reflection\n- Laws: angle of incidence = angle of reflection; incident ray, reflected ray and normal lie in one plane.\n- **Concave mirror** converges light (shaving mirror, torch, headlight); **convex mirror** diverges light (rear-view mirror, wide field of view).\n- Mirror formula: **1/v + 1/u = 1/f**; magnification **m = h′/h = −v/u**; f = R/2.\n- Sign convention: distances measured from the pole; towards the object (left) negative; in the direction of incident light positive.\n## Refraction\n- Bending of light when it passes from one medium to another. **Snell's law:** sin i / sin r = constant (n).\n- Refractive index n = speed of light in vacuum / speed in the medium (c/v). Light bends towards the normal in a denser medium.\n## Lenses\n- Lens formula: **1/v − 1/u = 1/f**; magnification m = v/u.\n- **Power** P = 1/f (f in metres); unit dioptre (D). Convex lens: positive power; concave lens: negative.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Light: Reflection & Refraction","branches":[{"t":"Reflection","c":["Angle i = angle r","Plane mirror","Concave and convex mirrors"]},{"t":"Mirror formulae","c":["1/v + 1/u = 1/f","m = −v/u","f = R/2"]},{"t":"Refraction","c":["Snell's law","n = c/v","Denser: bends towards normal"]},{"t":"Lenses","c":["1/v − 1/u = 1/f","m = v/u","Convex converges, concave diverges"]},{"t":"Power","c":["P = 1/f","Unit: dioptre"]},{"t":"Key terms","c":["Principal focus: where parallel rays meet","Focal length: pole to focus distance","Refraction: bending of light","Real image: can be caught on a screen"]},{"t":"Exam tips","c":["Follow the sign convention (u is negative)","Concave mirror: shaving mirror, torch","n = c/v; P = 1/f with f in metres"]}]},"diagrams":[{"t":"Ray diagram for a convex lens","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 620 310\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"620\" height=\"310\" rx=\"14\" fill=\"#ffffff\"/><text x=\"310.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Convex lens: object beyond 2F₁</text><line x1=\"10\" y1=\"150\" x2=\"610\" y2=\"150\" stroke=\"#6b7280\" stroke-width=\"1.5\"/><path d=\"M300,62 Q330,150 300,238 Q270,150 300,62 Z\" fill=\"#bbdefb\" stroke=\"#2f7df6\" stroke-width=\"2\"/><line x1=\"100\" y1=\"145\" x2=\"100\" y2=\"155\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"100\" y=\"172\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">2F₁</text><line x1=\"200\" y1=\"145\" x2=\"200\" y2=\"155\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"200\" y=\"172\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">F₁</text><line x1=\"400\" y1=\"145\" x2=\"400\" y2=\"155\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"400\" y=\"172\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">F₂</text><line x1=\"500\" y1=\"145\" x2=\"500\" y2=\"155\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"500\" y=\"172\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">2F₂</text><text x=\"300\" y=\"172\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">O</text><line x1=\"40\" y1=\"150\" x2=\"40\" y2=\"90\" stroke=\"#1b2240\" stroke-width=\"3\" marker-end=\"url(#ab)\"/><text x=\"40\" y=\"82\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">A</text><text x=\"40\" y=\"168\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">B</text><line x1=\"40\" y1=\"90\" x2=\"300\" y2=\"90\" stroke=\"#e8981f\" stroke-width=\"1.8\"/><line x1=\"300\" y1=\"90\" x2=\"462.5\" y2=\"187.5\" stroke=\"#e8981f\" stroke-width=\"1.8\" marker-end=\"url(#a)\"/><line x1=\"40\" y1=\"90\" x2=\"300\" y2=\"150\" stroke=\"#16a34a\" stroke-width=\"1.8\"/><line x1=\"300\" y1=\"150\" x2=\"462.5\" y2=\"187.5\" stroke=\"#16a34a\" stroke-width=\"1.8\" marker-end=\"url(#a)\"/><line x1=\"462.5\" y1=\"150\" x2=\"462.5\" y2=\"187.5\" stroke=\"#e53935\" stroke-width=\"3\" marker-end=\"url(#ar)\"/><text x=\"480\" y=\"200\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">A&#x27;</text><text x=\"480\" y=\"144\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">B&#x27;</text><text x=\"310\" y=\"276\" font-size=\"13\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">Image: between F₂ and 2F₂ · real · inverted · diminished</text><text x=\"310\" y=\"296\" font-size=\"11\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Orange ray: parallel to axis → passes through F₂.   Green ray: through optical centre → undeviated.</text></svg>"}]},{"subject":"Class 10 · Science","no":10,"key":"ncert|10|Science|10","title":"Ch 10 · The Human Eye and the Colourful World","excerpt":"Parts of the eye, defects of vision, dispersion, rainbow, scattering and atmospheric refraction.","content":"## The human eye\n- Light enters through the **cornea**, passes the pupil (size set by the iris) and the **lens**, and forms an image on the **retina** (rods for dim light, cones for colour). The optic nerve carries signals to the brain.\n- **Accommodation:** the ciliary muscles change the lens thickness to focus near and far objects. Near point of a normal eye is 25 cm; far point is infinity.\n## Defects and correction\n- **Myopia** (short-sightedness): distant objects blurred; corrected with a concave lens.\n- **Hypermetropia** (long-sightedness): near objects blurred; corrected with a convex lens.\n- **Presbyopia:** old age, both problems; bifocal lenses. **Cataract:** cloudy lens, treated by surgery.\n## Dispersion and atmospheric effects\n- A prism splits white light into VIBGYOR (violet bends most, red least). **Rainbow:** dispersion + internal reflection in water droplets after rain, seen with the Sun behind you.\n- Atmospheric refraction: twinkling of stars, advanced sunrise and delayed sunset.\n- **Scattering (Tyndall effect):** blue light scatters more, so the sky looks blue; at sunrise/sunset red light travels farthest, so the Sun looks red.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Human Eye & Colourful World","branches":[{"t":"Eye parts","c":["Cornea","Iris and pupil","Lens","Retina","Optic nerve"]},{"t":"Accommodation","c":["Ciliary muscles","Near point 25 cm"]},{"t":"Defects","c":["Myopia → concave lens","Hypermetropia → convex lens","Presbyopia → bifocal"]},{"t":"Dispersion","c":["Prism: VIBGYOR","Rainbow"]},{"t":"Scattering","c":["Tyndall effect","Blue sky","Red sunrise/sunset"]},{"t":"Key terms","c":["Accommodation: eye changes lens focus","Near point: 25 cm for normal eye","Dispersion: splitting of white light","Tyndall effect: scattering by tiny particles"]},{"t":"Exam tips","c":["Myopia needs concave, hypermetropia needs convex lens","Rainbow: sunlight behind you + water droplets","Sky is blue because blue light scatters more"]}]},"diagrams":[{"t":"Cross-section of the eye","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 350\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"350\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Parts of the human eye</text><ellipse cx=\"270\" cy=\"165\" rx=\"135\" ry=\"105\" fill=\"#fffdf5\" stroke=\"#1b2240\" stroke-width=\"2.5\"/><path d=\"M143,120 Q112,165 143,210\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"3\"/><line x1=\"172\" y1=\"123\" x2=\"172\" y2=\"145\" stroke=\"#1b2240\" stroke-width=\"4\"/><line x1=\"172\" y1=\"185\" x2=\"172\" y2=\"207\" stroke=\"#1b2240\" stroke-width=\"4\"/><ellipse cx=\"190\" cy=\"165\" rx=\"13\" ry=\"38\" fill=\"#bbdefb\" stroke=\"#2f7df6\" stroke-width=\"2\"/><path d=\"M385,105 Q420,165 385,225\" fill=\"none\" stroke=\"#e53935\" stroke-width=\"6\"/><line x1=\"404\" y1=\"173\" x2=\"470\" y2=\"195\" stroke=\"#e8981f\" stroke-width=\"8\"/><line x1=\"70\" y1=\"98\" x2=\"120\" y2=\"150\" stroke=\"#6b7280\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><text x=\"70\" y=\"92\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Cornea</text><line x1=\"110\" y1=\"52\" x2=\"172\" y2=\"127\" stroke=\"#6b7280\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><text x=\"110\" y=\"46\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Iris</text><line x1=\"285\" y1=\"52\" x2=\"192\" y2=\"128\" stroke=\"#6b7280\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><text x=\"285\" y=\"46\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Ciliary muscles</text><line x1=\"60\" y1=\"222\" x2=\"172\" y2=\"165\" stroke=\"#6b7280\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><text x=\"60\" y=\"236\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Pupil</text><line x1=\"200\" y1=\"292\" x2=\"191\" y2=\"203\" stroke=\"#6b7280\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><text x=\"200\" y=\"306\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Lens</text><line x1=\"516\" y1=\"106\" x2=\"414\" y2=\"140\" stroke=\"#6b7280\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><text x=\"520\" y=\"100\" font-size=\"12\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">Retina</text><line x1=\"516\" y1=\"256\" x2=\"448\" y2=\"190\" stroke=\"#6b7280\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><text x=\"520\" y=\"250\" font-size=\"12\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">Optic nerve</text><text x=\"330\" y=\"332\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Light path: cornea → pupil → lens → image on retina → optic nerve → brain</text></svg>"}]},{"subject":"Class 10 · Science","no":11,"key":"ncert|10|Science|11","title":"Ch 11 · Electricity","excerpt":"Current, potential difference, Ohm's law, resistance, series and parallel circuits, heating effect and power.","content":"## Basic ideas\n- **Current** I = Q/t (ampere). **Potential difference** V = W/Q (volt). Charge flows from higher to lower potential; conventional current is from + to −.\n- Ammeter is connected in series; voltmeter in parallel.\n## Ohm's law and resistance\n- **V = IR** at constant temperature. Resistance R = ρl/A: increases with length and falls with area; resistivity ρ depends on the material.\n## Combinations\n- Series: R = R₁ + R₂ + … (same current). Parallel: 1/R = 1/R₁ + 1/R₂ + … (same voltage); total resistance is less than the smallest one.\n## Heating effect and power\n- **H = I²Rt** (Joule's law). Used in heaters, bulbs and fuses.\n- **P = VI = I²R = V²/R** (watt). Energy = P × t; 1 kWh = 3.6 × 10⁶ J (one \"unit\" of electricity).","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Electricity","branches":[{"t":"Basics","c":["I = Q/t","V = W/Q","Ammeter series, voltmeter parallel"]},{"t":"Ohm's law","c":["V = IR","R = ρl/A"]},{"t":"Series","c":["R = R₁ + R₂","Same current"]},{"t":"Parallel","c":["1/R = 1/R₁ + 1/R₂","Same voltage"]},{"t":"Heating & power","c":["H = I²Rt","P = VI","1 kWh = 3.6 × 10⁶ J"]},{"t":"Key terms","c":["Ampere: unit of current","Volt: unit of potential difference","Ohm: unit of resistance","Watt: unit of power"]},{"t":"Exam tips","c":["Series: same current; parallel: same voltage","1 kWh = 3.6 × 10⁶ J","Resistance rises with length, falls with area"]}]},"diagrams":[{"t":"Series and parallel circuits","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 250\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"250\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Resistors in series and in parallel</text><text x=\"165\" y=\"58\" font-size=\"14\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">SERIES</text><line x1=\"30\" y1=\"120\" x2=\"60\" y2=\"120\" stroke=\"#1b2240\" stroke-width=\"2\"/><rect x=\"60\" y=\"109\" width=\"46\" height=\"22\" fill=\"#fff3e0\" stroke=\"#e8981f\" stroke-width=\"2\"/><text x=\"83\" y=\"124\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">R₁</text><line x1=\"106\" y1=\"120\" x2=\"140\" y2=\"120\" stroke=\"#1b2240\" stroke-width=\"2\"/><rect x=\"140\" y=\"109\" width=\"46\" height=\"22\" fill=\"#fff3e0\" stroke=\"#e8981f\" stroke-width=\"2\"/><text x=\"163\" y=\"124\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">R₂</text><line x1=\"186\" y1=\"120\" x2=\"300\" y2=\"120\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"165\" y=\"170\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">R = R₁ + R₂</text><text x=\"165\" y=\"192\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Same current in each</text><text x=\"165\" y=\"210\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Voltage divides: V = V₁ + V₂</text><text x=\"495\" y=\"58\" font-size=\"14\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">PARALLEL</text><line x1=\"370\" y1=\"120\" x2=\"420\" y2=\"120\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"420\" y1=\"86\" x2=\"420\" y2=\"154\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"420\" y1=\"86\" x2=\"450\" y2=\"86\" stroke=\"#1b2240\" stroke-width=\"2\"/><rect x=\"450\" y=\"75\" width=\"46\" height=\"22\" fill=\"#fff3e0\" stroke=\"#e8981f\" stroke-width=\"2\"/><text x=\"473\" y=\"90\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">R₁</text><line x1=\"496\" y1=\"86\" x2=\"540\" y2=\"86\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"420\" y1=\"154\" x2=\"450\" y2=\"154\" stroke=\"#1b2240\" stroke-width=\"2\"/><rect x=\"450\" y=\"143\" width=\"46\" height=\"22\" fill=\"#fff3e0\" stroke=\"#e8981f\" stroke-width=\"2\"/><text x=\"473\" y=\"158\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">R₂</text><line x1=\"496\" y1=\"154\" x2=\"540\" y2=\"154\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"540\" y1=\"86\" x2=\"540\" y2=\"154\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"540\" y1=\"120\" x2=\"600\" y2=\"120\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"495\" y=\"190\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">1/R = 1/R₁ + 1/R₂</text><text x=\"495\" y=\"212\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Same voltage across each</text><text x=\"495\" y=\"230\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Current divides: I = I₁ + I₂</text></svg>"}]},{"subject":"Class 10 · Science","no":12,"key":"ncert|10|Science|12","title":"Ch 12 · Magnetic Effects of Electric Current","excerpt":"Magnetic field, rules for direction, electric motor, electromagnetic induction, generator and household circuits.","content":"## Magnetic field\n- Oersted showed that a current-carrying wire produces a magnetic field. Field lines go from N to S outside the magnet, never cross, and are closer where the field is stronger.\n- **Right-hand thumb rule:** thumb along the current, curled fingers show the field direction. A **solenoid** carrying current behaves like a bar magnet; with a soft iron core it becomes an electromagnet.\n## Force on a conductor\n- A current-carrying conductor in a magnetic field feels a force – direction by **Fleming's left-hand rule** (thumb = force, forefinger = field, middle finger = current).\n- **Electric motor** converts electrical energy to mechanical energy (uses a split-ring commutator).\n## Electromagnetic induction\n- Changing magnetic field around a coil induces a current (Faraday). Direction by **Fleming's right-hand rule**.\n- **Generator** converts mechanical energy to electrical energy. AC changes direction (India: 50 Hz); DC flows one way.\n## Household circuits\n- Wires: live (red), neutral (black), earth (green). **Earthing** protects from shocks; a **fuse** melts on short-circuit or overloading.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Magnetic Effects of Current","branches":[{"t":"Field","c":["Oersted's discovery","Field lines: N → S","Right-hand thumb rule","Solenoid"]},{"t":"Force","c":["Fleming's left-hand rule","Electric motor"]},{"t":"Induction","c":["Faraday","Generator","Fleming's right-hand rule","AC and DC"]},{"t":"Safety","c":["Live, neutral, earth wires","Fuse","Short circuit & overloading"]},{"t":"Key terms","c":["Solenoid: coil that acts like a magnet","Electromagnet: solenoid with iron core","Induction: current from changing field","Commutator: split ring in a motor"]},{"t":"Exam tips","c":["Left-hand rule = motor; right-hand rule = generator","Wires: live red, neutral black, earth green","A fuse melts on overload and protects appliances"]}]},"diagrams":[{"t":"Fleming's left-hand rule","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 310\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"310\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Fleming&#x27;s left-hand rule (motor rule)</text><line x1=\"190\" y1=\"210\" x2=\"190\" y2=\"70\" stroke=\"#e53935\" stroke-width=\"5\" marker-end=\"url(#ar)\"/><text x=\"190\" y=\"56\" font-size=\"14\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">FORCE (thumb)</text><line x1=\"190\" y1=\"210\" x2=\"380\" y2=\"210\" stroke=\"#2f7df6\" stroke-width=\"5\" marker-end=\"url(#ab)\"/><text x=\"392\" y=\"214\" font-size=\"13\" text-anchor=\"start\" fill=\"#2f7df6\" font-weight=\"bold\">MAGNETIC FIELD</text><text x=\"392\" y=\"232\" font-size=\"12\" text-anchor=\"start\" fill=\"#2f7df6\" font-weight=\"normal\">(fore-finger)  N to S</text><line x1=\"190\" y1=\"210\" x2=\"90\" y2=\"270\" stroke=\"#16a34a\" stroke-width=\"5\" marker-end=\"url(#a)\"/><text x=\"90\" y=\"292\" font-size=\"13\" text-anchor=\"middle\" fill=\"#16a34a\" font-weight=\"bold\">CURRENT (middle finger)</text><rect x=\"181\" y=\"201\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"#1b2240\" stroke-width=\"1.5\"/><text x=\"400\" y=\"90\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">Stretch the thumb, fore-finger</text><text x=\"400\" y=\"105\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">and middle finger of the LEFT</text><text x=\"400\" y=\"120\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">hand so that they are mutually</text><text x=\"400\" y=\"135\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">perpendicular.</text><text x=\"400\" y=\"160\" font-size=\"12\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">Used for: electric motor,</text><text x=\"400\" y=\"175\" font-size=\"12\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">force on a current-carrying wire.</text></svg>"}]},{"subject":"Class 10 · Science","no":13,"key":"ncert|10|Science|13","title":"Ch 13 · Our Environment","excerpt":"Ecosystem, food chains and webs, 10 per cent law, ozone depletion and waste management.","content":"## Ecosystem\n- Ecosystem = living (biotic) + non-living (abiotic) components. Producers (green plants) make food; consumers (herbivores, carnivores, omnivores) eat; decomposers (bacteria, fungi) break down dead matter.\n## Food chains and webs\n- Grass → grasshopper → frog → snake → eagle is a **food chain**. Many interlinked chains form a **food web**.\n- Each step is a **trophic level**. Only about **10 per cent** of energy passes to the next level, so food chains are short.\n- Harmful chemicals (pesticides) build up along the chain – **biological magnification** – highest in top consumers, including humans.\n## Ozone and waste\n- Ozone (O₃) in the stratosphere shields us from UV rays. **CFCs** from refrigerators and aerosols damage it.\n- **Biodegradable** waste (food, paper) is broken down by microbes; **non-biodegradable** waste (plastic, glass) stays for long. Reduce, reuse, recycle.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Our Environment","branches":[{"t":"Ecosystem","c":["Biotic and abiotic","Producers","Consumers","Decomposers"]},{"t":"Food chain","c":["Trophic levels","Food web","10 per cent law"]},{"t":"Pollution","c":["Biological magnification","Ozone layer and CFCs"]},{"t":"Waste","c":["Biodegradable","Non-biodegradable","Reduce, reuse, recycle"]},{"t":"Key terms","c":["Producer: makes its own food","Consumer: eats other organisms","Decomposer: recycles dead matter","Trophic level: step in a food chain"]},{"t":"Exam tips","c":["Only 10% energy moves to the next level","Biomagnification is highest in top consumers","CFCs damage the ozone layer"]}]},"diagrams":[{"t":"Energy flow in a food chain","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 315\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"315\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Energy pyramid - the 10 per cent law</text><polygon points=\"185.0,46 215.0,46 250.0,96 150.0,96\" fill=\"#fce4ec\" stroke=\"#16a34a\" stroke-width=\"1.6\"/><text x=\"200\" y=\"76\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">10 J</text><text x=\"400\" y=\"76.0\" font-size=\"12.5\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"normal\">Tertiary consumer (hawk)</text><line x1=\"250.0\" y1=\"71\" x2=\"392\" y2=\"71\" stroke=\"#cbd5e1\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><polygon points=\"150.0,100 250.0,100 285.0,150 115.0,150\" fill=\"#fff3e0\" stroke=\"#16a34a\" stroke-width=\"1.6\"/><text x=\"200\" y=\"130\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">100 J</text><text x=\"400\" y=\"130.0\" font-size=\"12.5\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"normal\">Secondary consumer (snake)</text><line x1=\"285.0\" y1=\"125\" x2=\"392\" y2=\"125\" stroke=\"#cbd5e1\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><polygon points=\"115.0,154 285.0,154 320.0,204 80.0,204\" fill=\"#e8f5e9\" stroke=\"#16a34a\" stroke-width=\"1.6\"/><text x=\"200\" y=\"184\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">1,000 J</text><text x=\"400\" y=\"184.0\" font-size=\"12.5\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"normal\">Primary consumer (grasshopper)</text><line x1=\"320.0\" y1=\"179\" x2=\"392\" y2=\"179\" stroke=\"#cbd5e1\" stroke-width=\"1\" stroke-dasharray=\"3 3\"/><polygon points=\"80.0,208 320.0,208 355.0,258 45.0,258\" fill=\"#c8e6c9\" stroke=\"#16a34a\" stroke-width=\"1.6\"/><text x=\"200\" y=\"238\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">10,000 J</text><text x=\"400\" y=\"238.0\" font-size=\"12.5\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"normal\">Producer (grass)</text><line x1=\"30\" y1=\"262\" x2=\"30\" y2=\"50\" stroke=\"#e53935\" stroke-width=\"3\" marker-end=\"url(#ar)\"/><text x=\"16\" y=\"160\" font-size=\"11\" fill=\"#e53935\" font-weight=\"bold\" text-anchor=\"middle\" transform=\"rotate(-90 16 160)\">Energy decreases</text><text x=\"330\" y=\"296\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Only about 10% of energy passes to the next level; the rest is used in life processes or lost as heat.</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":1,"key":"ncert|10|Mathematics|01","title":"Ch 1 · Real Numbers","excerpt":"Euclid's division lemma, HCF and LCM, fundamental theorem of arithmetic, irrational numbers and decimal expansions.","content":"## Key ideas\n- **Euclid's division lemma:** for positive integers a and b, there are unique q and r with **a = bq + r**, 0 ≤ r < b. Repeating it gives the **HCF** (Euclid's algorithm).\n- **Fundamental Theorem of Arithmetic:** every composite number is a product of primes in a unique way (apart from order).\n- HCF = product of smallest powers of common primes; LCM = product of greatest powers of all primes. For two numbers: **HCF × LCM = a × b**.\n## Irrational numbers\n- √2, √3, √5 and similar are irrational. If p is a prime that divides a², then p divides a – used in proofs by contradiction.\n- Sum of a rational and an irrational is irrational.\n## Decimal expansions\n- A rational number p/q (in lowest form) has a **terminating** decimal if q = 2ᵐ5ⁿ; otherwise it is non-terminating and repeating.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Real Numbers","branches":[{"t":"Euclid's lemma","c":["a = bq + r","HCF by division"]},{"t":"Prime factorisation","c":["Unique factorisation","HCF, LCM","HCF × LCM = a × b"]},{"t":"Irrational numbers","c":["√2, √3, √5","Proof by contradiction"]},{"t":"Decimals","c":["Terminating if q = 2ᵐ5ⁿ","Else non-terminating repeating"]},{"t":"Key terms","c":["Lemma: a helping theorem","Algorithm: step-by-step procedure","Co-prime numbers: HCF = 1","Composite: more than two factors"]},{"t":"Exam tips","c":["HCF × LCM = a × b (only for two numbers)","Prove irrationality by contradiction","Terminating decimal if denominator is 2ᵐ5ⁿ"]}]},"diagrams":[{"t":"Family of numbers","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 395\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"395\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">The number system</text><rect x=\"250\" y=\"44\" width=\"160\" height=\"40\" rx=\"9\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"330.0\" y=\"68.9\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Real numbers</text><rect x=\"110\" y=\"120\" width=\"170\" height=\"40\" rx=\"9\" fill=\"#e8f5e9\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"195.0\" y=\"144.55\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Rational  (p/q)</text><rect x=\"380\" y=\"120\" width=\"200\" height=\"40\" rx=\"9\" fill=\"#fce4ec\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"480.0\" y=\"136.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Irrational</text><text x=\"480.0\" y=\"151.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">√2, √3, π</text><rect x=\"60\" y=\"200\" width=\"150\" height=\"38\" rx=\"9\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"135.0\" y=\"223.55\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Integers</text><rect x=\"250\" y=\"200\" width=\"150\" height=\"38\" rx=\"9\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"325.0\" y=\"215.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Fractions</text><text x=\"325.0\" y=\"230.7\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">½, ¾ …</text><rect x=\"60\" y=\"272\" width=\"150\" height=\"38\" rx=\"9\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"135.0\" y=\"295.55\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Whole numbers</text><rect x=\"60\" y=\"344\" width=\"150\" height=\"38\" rx=\"9\" fill=\"#e8f0ff\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"135.0\" y=\"367.55\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Natural numbers</text><line x1=\"330\" y1=\"84\" x2=\"195\" y2=\"120\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"330\" y1=\"84\" x2=\"480\" y2=\"120\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"195\" y1=\"160\" x2=\"135\" y2=\"200\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"195\" y1=\"160\" x2=\"325\" y2=\"200\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"135\" y1=\"238\" x2=\"135\" y2=\"272\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><line x1=\"135\" y1=\"310\" x2=\"135\" y2=\"344\" stroke=\"#6b7280\" stroke-width=\"2\" marker-end=\"url(#a)\"/><text x=\"440\" y=\"230\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">Irrational numbers have</text><text x=\"440\" y=\"245\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">non-terminating, non-repeating</text><text x=\"440\" y=\"260\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">decimals.</text><text x=\"440\" y=\"290\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">Rational numbers have terminating</text><text x=\"440\" y=\"305\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">or repeating decimals.</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":2,"key":"ncert|10|Mathematics|02","title":"Ch 2 · Polynomials","excerpt":"Zeroes of a polynomial, graphs, and relation between zeroes and coefficients.","content":"## Key ideas\n- A polynomial p(x) of degree n has at most n zeroes. Zero of p(x) is a value k such that p(k) = 0; geometrically, where the graph cuts the x-axis.\n- Graphs: linear is a straight line (1 zero); quadratic is a parabola (0, 1 or 2 zeroes; opens up if a > 0, down if a < 0); cubic cuts the x-axis at most 3 times.\n## Relation between zeroes and coefficients\n- Quadratic ax² + bx + c with zeroes α, β: **α + β = −b/a**, **αβ = c/a**. Quadratic with sum S and product P: x² − Sx + P.\n- Cubic ax³ + bx² + cx + d: α + β + γ = −b/a, αβ + βγ + γα = c/a, αβγ = −d/a.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Polynomials","branches":[{"t":"Zeroes","c":["p(k) = 0","Where graph cuts x-axis","Degree n → at most n zeroes"]},{"t":"Graphs","c":["Linear: line","Quadratic: parabola","Cubic: up to 3 cuts"]},{"t":"Quadratic relations","c":["α + β = −b/a","αβ = c/a","x² − Sx + P"]},{"t":"Cubic relations","c":["Sum = −b/a","Pair sum = c/a","Product = −d/a"]},{"t":"Key terms","c":["Degree: highest power of x","Zero: value that makes p(x) = 0","Coefficient: number multiplying a variable","Monomial, binomial, trinomial: 1, 2, 3 terms"]},{"t":"Exam tips","c":["Sum of zeroes = −b/a, product = c/a","Number of zeroes = number of x-axis cuts","Polynomial from zeroes: x² − (sum)x + product"]}]},"diagrams":[{"t":"Graph of a quadratic polynomial","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 285\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"285\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Zeroes of a quadratic polynomial = where the graph cuts the x-axis</text><line x1=\"30\" y1=\"175\" x2=\"500\" y2=\"175\" stroke=\"#1b2240\" stroke-width=\"1.5\" marker-end=\"url(#a)\"/><line x1=\"100\" y1=\"250\" x2=\"100\" y2=\"50\" stroke=\"#1b2240\" stroke-width=\"1.5\" marker-end=\"url(#a)\"/><text x=\"510\" y=\"179\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">x</text><text x=\"88\" y=\"56\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">y</text><polyline points=\"76.8,76.4 79.7,81.0 82.6,85.6 85.5,90.0 88.4,94.4 91.3,98.6 94.2,102.8 97.1,107.0 100.0,111.0 102.9,115.0 105.8,118.8 108.7,122.6 111.6,126.4 114.5,130.0 117.4,133.6 120.3,137.0 123.2,140.4 126.1,143.8 129.0,147.0 131.9,150.2 134.8,153.2 137.7,156.2 140.6,159.2 143.5,162.0 146.4,164.8 149.3,167.4 152.2,170.0 155.1,172.6 158.0,175.0 160.9,177.4 163.8,179.6 166.7,181.8 169.6,184.0 172.5,186.0 175.4,188.0 178.3,189.8 181.2,191.6 184.1,193.4 187.0,195.0 189.9,196.6 192.8,198.0 195.7,199.4 198.6,200.8 201.5,202.0 204.4,203.2 207.3,204.2 210.2,205.2 213.1,206.2 216.0,207.0 218.9,207.8 221.8,208.4 224.7,209.0 227.6,209.6 230.5,210.0 233.4,210.4 236.3,210.6 239.2,210.8 242.1,211.0 245.0,211.0 247.9,211.0 250.8,210.8 253.7,210.6 256.6,210.4 259.5,210.0 262.4,209.6 265.3,209.0 268.2,208.4 271.1,207.8 274.0,207.0 276.9,206.2 279.8,205.2 282.7,204.2 285.6,203.2 288.5,202.0 291.4,200.8 294.3,199.4 297.2,198.0 300.1,196.6 303.0,195.0 305.9,193.4 308.8,191.6 311.7,189.8 314.6,188.0 317.5,186.0 320.4,184.0 323.3,181.8 326.2,179.6 329.1,177.4 332.0,175.0 334.9,172.6 337.8,170.0 340.7,167.4 343.6,164.8 346.5,162.0 349.4,159.2 352.3,156.2 355.2,153.2 358.1,150.2 361.0,147.0 363.9,143.8 366.8,140.4 369.7,137.0 372.6,133.6 375.5,130.0 378.4,126.4 381.3,122.6 384.2,118.8 387.1,115.0 390.0,111.0 392.9,107.0 395.8,102.8 398.7,98.6 401.6,94.4 404.5,90.0\" fill=\"none\" stroke=\"#2f7df6\" stroke-width=\"3\"/><circle cx=\"158\" cy=\"175\" r=\"5\" fill=\"#e53935\"/><text x=\"158\" y=\"163\" font-size=\"14\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">α</text><circle cx=\"332\" cy=\"175\" r=\"5\" fill=\"#e53935\"/><text x=\"332\" y=\"163\" font-size=\"14\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">β</text><text x=\"245.0\" y=\"231.0\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">minimum (a &gt; 0: opens upward)</text><text x=\"480\" y=\"92\" font-size=\"14\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">p(x) = ax² + bx + c</text><text x=\"480\" y=\"120\" font-size=\"14\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"normal\">α + β = −b/a</text><text x=\"480\" y=\"144\" font-size=\"14\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"normal\">αβ = c/a</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":3,"key":"ncert|10|Mathematics|03","title":"Ch 3 · Pair of Linear Equations in Two Variables","excerpt":"Graphical method, consistency and solving by substitution and elimination.","content":"## Key ideas\n- Pair: a₁x + b₁y + c₁ = 0 and a₂x + b₂y + c₂ = 0. Each is a line.\n- **Consistency:**\n- a₁/a₂ ≠ b₁/b₂ → lines intersect: **one unique solution** (consistent).\n- a₁/a₂ = b₁/b₂ = c₁/c₂ → coincident lines: **infinitely many solutions** (consistent, dependent).\n- a₁/a₂ = b₁/b₂ ≠ c₁/c₂ → parallel lines: **no solution** (inconsistent).\n## Methods\n- **Graphical:** plot both lines, read the point of intersection.\n- **Substitution:** express one variable in terms of the other and substitute.\n- **Elimination:** make coefficients of one variable equal and add or subtract.\n- Word problems: define variables, form two equations, solve, and check in the story.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Pair of Linear Equations","branches":[{"t":"Conditions","c":["Intersecting → unique solution","Coincident → infinite solutions","Parallel → no solution"]},{"t":"Methods","c":["Graphical","Substitution","Elimination"]},{"t":"Word problems","c":["Define variables","Form two equations","Verify answer"]},{"t":"Key terms","c":["Consistent: has a solution","Inconsistent: no solution","Dependent: infinitely many solutions","Elimination and substitution methods"]},{"t":"Exam tips","c":["Compare a₁/a₂, b₁/b₂, c₁/c₂ first","Verify the answer by substitution","Define variables clearly in word problems"]}]},"diagrams":[{"t":"Consistency of a pair of linear equations","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 300\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"300\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Pair of linear equations – three possibilities</text><rect x=\"18\" y=\"40\" width=\"200\" height=\"190\" rx=\"10\" fill=\"#fafbff\" stroke=\"#2f7df6\" stroke-width=\"1.5\"/><line x1=\"32\" y1=\"190\" x2=\"204\" y2=\"190\" stroke=\"#cbd5e1\" stroke-width=\"1\"/><line x1=\"48\" y1=\"222\" x2=\"48\" y2=\"54\" stroke=\"#cbd5e1\" stroke-width=\"1\"/><line x1=\"58\" y1=\"80\" x2=\"188\" y2=\"180\" stroke=\"#2f7df6\" stroke-width=\"3\"/><line x1=\"58\" y1=\"185\" x2=\"188\" y2=\"70\" stroke=\"#e53935\" stroke-width=\"3\"/><circle cx=\"123\" cy=\"130\" r=\"5\" fill=\"#1b2240\"/><text x=\"118\" y=\"250\" font-size=\"13\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">Intersecting lines</text><text x=\"118\" y=\"268\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">a₁/a₂ ≠ b₁/b₂</text><text x=\"118\" y=\"284.0\" font-size=\"11.5\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Unique solution</text><rect x=\"230\" y=\"40\" width=\"200\" height=\"190\" rx=\"10\" fill=\"#fafbff\" stroke=\"#e53935\" stroke-width=\"1.5\"/><line x1=\"244\" y1=\"190\" x2=\"416\" y2=\"190\" stroke=\"#cbd5e1\" stroke-width=\"1\"/><line x1=\"260\" y1=\"222\" x2=\"260\" y2=\"54\" stroke=\"#cbd5e1\" stroke-width=\"1\"/><line x1=\"270\" y1=\"90\" x2=\"400\" y2=\"150\" stroke=\"#2f7df6\" stroke-width=\"3\"/><line x1=\"270\" y1=\"125\" x2=\"400\" y2=\"185\" stroke=\"#e53935\" stroke-width=\"3\"/><text x=\"330\" y=\"250\" font-size=\"13\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">Parallel lines</text><text x=\"330\" y=\"268\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">a₁/a₂ = b₁/b₂ ≠ c₁/c₂</text><text x=\"330\" y=\"284.0\" font-size=\"11.5\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">No solution</text><rect x=\"442\" y=\"40\" width=\"200\" height=\"190\" rx=\"10\" fill=\"#fafbff\" stroke=\"#16a34a\" stroke-width=\"1.5\"/><line x1=\"456\" y1=\"190\" x2=\"628\" y2=\"190\" stroke=\"#cbd5e1\" stroke-width=\"1\"/><line x1=\"472\" y1=\"222\" x2=\"472\" y2=\"54\" stroke=\"#cbd5e1\" stroke-width=\"1\"/><line x1=\"482\" y1=\"170\" x2=\"612\" y2=\"90\" stroke=\"#2f7df6\" stroke-width=\"6\"/><line x1=\"482\" y1=\"170\" x2=\"612\" y2=\"90\" stroke=\"#e53935\" stroke-width=\"2\" stroke-dasharray=\"6 5\"/><text x=\"542\" y=\"250\" font-size=\"13\" text-anchor=\"middle\" fill=\"#16a34a\" font-weight=\"bold\">Coincident lines</text><text x=\"542\" y=\"268\" font-size=\"11\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">a₁/a₂ = b₁/b₂ = c₁/c₂</text><text x=\"542\" y=\"284.0\" font-size=\"11.5\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Infinitely many solutions</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":4,"key":"ncert|10|Mathematics|04","title":"Ch 4 · Quadratic Equations","excerpt":"Standard form, solving by factorisation and formula, and nature of roots using the discriminant.","content":"## Key ideas\n- Standard form: **ax² + bx + c = 0** (a ≠ 0). Roots are the values of x that satisfy it.\n- **Factorisation:** split the middle term, then use \"product is zero ⇒ one factor is zero\".\n- **Quadratic formula:** x = (−b ± √(b² − 4ac)) / 2a.\n- **Discriminant D = b² − 4ac**\n- D > 0 → two distinct real roots; D = 0 → two equal real roots; D < 0 → no real roots.\n- Word problems (speed–time, area, numbers): form the equation, solve, and reject roots that do not make sense (like negative length).","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Quadratic Equations","branches":[{"t":"Standard form","c":["ax² + bx + c = 0","a ≠ 0"]},{"t":"Solving","c":["Factorisation (split middle term)","Quadratic formula"]},{"t":"Discriminant","c":["D = b² − 4ac","D > 0: two real roots","D = 0: equal roots","D < 0: no real roots"]},{"t":"Applications","c":["Speed, area, numbers","Reject impossible roots"]},{"t":"Key terms","c":["Root: value that satisfies the equation","Discriminant: D = b² − 4ac","Quadratic formula","Standard form: ax² + bx + c = 0"]},{"t":"Exam tips","c":["Calculate D before using the formula","Reject negative length or time","Split the middle term to factorise"]}]},"diagrams":[{"t":"Discriminant and nature of roots","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 290\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"290\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Nature of roots and the discriminant  D = b² − 4ac</text><line x1=\"20\" y1=\"150\" x2=\"200\" y2=\"150\" stroke=\"#1b2240\" stroke-width=\"1.5\"/><polyline points=\"40.0,124.0 42.3,127.9 44.7,131.7 47.0,135.4 49.3,138.9 51.7,142.3 54.0,145.6 56.3,148.7 58.7,151.7 61.0,154.6 63.3,157.3 65.7,159.9 68.0,162.4 70.3,164.7 72.7,166.9 75.0,169.0 77.3,170.9 79.7,172.7 82.0,174.4 84.3,175.9 86.7,177.3 89.0,178.6 91.3,179.7 93.7,180.7 96.0,181.6 98.3,182.3 100.7,182.9 103.0,183.4 105.3,183.7 107.7,183.9 110.0,184.0 112.3,183.9 114.7,183.7 117.0,183.4 119.3,182.9 121.7,182.3 124.0,181.6 126.3,180.7 128.7,179.7 131.0,178.6 133.3,177.3 135.7,175.9 138.0,174.4 140.3,172.7 142.7,170.9 145.0,169.0 147.3,166.9 149.7,164.7 152.0,162.4 154.3,159.9 156.7,157.3 159.0,154.6 161.3,151.7 163.7,148.7 166.0,145.6 168.3,142.3 170.7,138.9 173.0,135.4 175.3,131.7 177.7,127.9 180.0,124.0\" fill=\"none\" stroke=\"#2f7df6\" stroke-width=\"3\"/><text x=\"110\" y=\"222\" font-size=\"15\" text-anchor=\"middle\" fill=\"#16a34a\" font-weight=\"bold\">D &gt; 0</text><text x=\"110\" y=\"242\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Two distinct real roots</text><line x1=\"240\" y1=\"150\" x2=\"420\" y2=\"150\" stroke=\"#1b2240\" stroke-width=\"1.5\"/><polyline points=\"260.0,90.0 262.3,93.9 264.7,97.7 267.0,101.4 269.3,104.9 271.7,108.3 274.0,111.6 276.3,114.7 278.7,117.7 281.0,120.6 283.3,123.3 285.7,125.9 288.0,128.4 290.3,130.7 292.7,132.9 295.0,135.0 297.3,136.9 299.7,138.7 302.0,140.4 304.3,141.9 306.7,143.3 309.0,144.6 311.3,145.7 313.7,146.7 316.0,147.6 318.3,148.3 320.7,148.9 323.0,149.4 325.3,149.7 327.7,149.9 330.0,150.0 332.3,149.9 334.7,149.7 337.0,149.4 339.3,148.9 341.7,148.3 344.0,147.6 346.3,146.7 348.7,145.7 351.0,144.6 353.3,143.3 355.7,141.9 358.0,140.4 360.3,138.7 362.7,136.9 365.0,135.0 367.3,132.9 369.7,130.7 372.0,128.4 374.3,125.9 376.7,123.3 379.0,120.6 381.3,117.7 383.7,114.7 386.0,111.6 388.3,108.3 390.7,104.9 393.0,101.4 395.3,97.7 397.7,93.9 400.0,90.0\" fill=\"none\" stroke=\"#2f7df6\" stroke-width=\"3\"/><text x=\"330\" y=\"222\" font-size=\"15\" text-anchor=\"middle\" fill=\"#e8981f\" font-weight=\"bold\">D = 0</text><text x=\"330\" y=\"242\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Two equal real roots</text><line x1=\"460\" y1=\"150\" x2=\"640\" y2=\"150\" stroke=\"#1b2240\" stroke-width=\"1.5\"/><polyline points=\"480.0,56.0 482.3,59.9 484.7,63.7 487.0,67.4 489.3,70.9 491.7,74.3 494.0,77.6 496.3,80.7 498.7,83.7 501.0,86.6 503.3,89.3 505.7,91.9 508.0,94.4 510.3,96.7 512.7,98.9 515.0,101.0 517.3,102.9 519.7,104.7 522.0,106.4 524.3,107.9 526.7,109.3 529.0,110.6 531.3,111.7 533.7,112.7 536.0,113.6 538.3,114.3 540.7,114.9 543.0,115.4 545.3,115.7 547.7,115.9 550.0,116.0 552.3,115.9 554.7,115.7 557.0,115.4 559.3,114.9 561.7,114.3 564.0,113.6 566.3,112.7 568.7,111.7 571.0,110.6 573.3,109.3 575.7,107.9 578.0,106.4 580.3,104.7 582.7,102.9 585.0,101.0 587.3,98.9 589.7,96.7 592.0,94.4 594.3,91.9 596.7,89.3 599.0,86.6 601.3,83.7 603.7,80.7 606.0,77.6 608.3,74.3 610.7,70.9 613.0,67.4 615.3,63.7 617.7,59.9 620.0,56.0\" fill=\"none\" stroke=\"#2f7df6\" stroke-width=\"3\"/><text x=\"550\" y=\"222\" font-size=\"15\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">D &lt; 0</text><text x=\"550\" y=\"242\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">No real roots</text><circle cx=\"57.3\" cy=\"150\" r=\"5\" fill=\"#e53935\"/><circle cx=\"162.7\" cy=\"150\" r=\"5\" fill=\"#e53935\"/><circle cx=\"330\" cy=\"150\" r=\"5\" fill=\"#e53935\"/><text x=\"330\" y=\"272\" font-size=\"13\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">Formula: x = (−b ± √D) / 2a</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":5,"key":"ncert|10|Mathematics|05","title":"Ch 5 · Arithmetic Progressions","excerpt":"nth term and sum of n terms of an AP.","content":"## Key ideas\n- An AP is a list where each term differs from the previous by a constant **common difference d**: a, a + d, a + 2d, …\n- **nth term:** aₙ = a + (n − 1)d.\n- **Sum of first n terms:** Sₙ = n/2 [2a + (n − 1)d] = n/2 (a + l), where l is the last term.\n- Check whether a list is an AP by seeing that the differences are equal. aₙ = Sₙ − Sₙ₋₁.\n- Three numbers a, b, c are in AP if 2b = a + c.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Arithmetic Progressions","branches":[{"t":"Definition","c":["Constant difference d","a, a+d, a+2d …"]},{"t":"nth term","c":["aₙ = a + (n − 1)d"]},{"t":"Sum","c":["Sₙ = n/2 [2a + (n−1)d]","Sₙ = n/2 (a + l)"]},{"t":"Tricks","c":["aₙ = Sₙ − Sₙ₋₁","a, b, c in AP ⇒ 2b = a + c"]},{"t":"Key terms","c":["First term a","Common difference d","nth term aₙ","Sum of n terms Sₙ"]},{"t":"Exam tips","c":["List a, d, n before using formulae","aₙ = Sₙ − Sₙ₋₁","AP test: constant difference"]}]},"diagrams":[{"t":"AP: common difference d","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 235\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"235\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Arithmetic progression on a number line</text><line x1=\"30\" y1=\"120\" x2=\"630\" y2=\"120\" stroke=\"#1b2240\" stroke-width=\"2\" marker-end=\"url(#a)\"/><circle cx=\"70\" cy=\"120\" r=\"6\" fill=\"#2f7df6\"/><text x=\"70\" y=\"148\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">a</text><text x=\"70\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">a₁</text><circle cx=\"170\" cy=\"120\" r=\"6\" fill=\"#2f7df6\"/><text x=\"170\" y=\"148\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">a + d</text><text x=\"170\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">a₂</text><circle cx=\"270\" cy=\"120\" r=\"6\" fill=\"#2f7df6\"/><text x=\"270\" y=\"148\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">a + 2d</text><text x=\"270\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">a₃</text><circle cx=\"370\" cy=\"120\" r=\"6\" fill=\"#2f7df6\"/><text x=\"370\" y=\"148\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">a + 3d</text><text x=\"370\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">a₄</text><text x=\"450\" y=\"125\" font-size=\"16\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">· · ·</text><circle cx=\"560\" cy=\"120\" r=\"6\" fill=\"#2f7df6\"/><text x=\"560\" y=\"148\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">a + (n−1)d</text><text x=\"560\" y=\"166\" font-size=\"11\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">aₙ</text><path d=\"M76,108 Q120.0,68 164,108\" fill=\"none\" stroke=\"#e8981f\" stroke-width=\"2\" marker-end=\"url(#a)\"/><text x=\"120.0\" y=\"78\" font-size=\"13\" text-anchor=\"middle\" fill=\"#e8981f\" font-weight=\"bold\">+ d</text><path d=\"M176,108 Q220.0,68 264,108\" fill=\"none\" stroke=\"#e8981f\" stroke-width=\"2\" marker-end=\"url(#a)\"/><text x=\"220.0\" y=\"78\" font-size=\"13\" text-anchor=\"middle\" fill=\"#e8981f\" font-weight=\"bold\">+ d</text><path d=\"M276,108 Q320.0,68 364,108\" fill=\"none\" stroke=\"#e8981f\" stroke-width=\"2\" marker-end=\"url(#a)\"/><text x=\"320.0\" y=\"78\" font-size=\"13\" text-anchor=\"middle\" fill=\"#e8981f\" font-weight=\"bold\">+ d</text><text x=\"330\" y=\"210\" font-size=\"14\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">aₙ = a + (n − 1)d        Sₙ = n/2 [2a + (n − 1)d] = n/2 (a + l)</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":6,"key":"ncert|10|Mathematics|06","title":"Ch 6 · Triangles","excerpt":"Similar triangles, criteria for similarity, Thales theorem, areas of similar triangles and the Pythagoras theorem.","content":"## Key ideas\n- Similar figures have the same shape: corresponding angles equal and sides in the same ratio.\n- **Basic Proportionality Theorem (Thales):** a line parallel to one side of a triangle divides the other two sides in the same ratio. The converse is also true.\n- **Criteria for similarity:** AA (two angles), SSS (sides in proportion), SAS (one angle equal and sides including it in proportion).\n- **Areas:** ratio of areas of similar triangles = (ratio of corresponding sides)².\n- **Pythagoras theorem:** in a right triangle, hypotenuse² = sum of squares of the other two sides. Converse: if this holds, the angle opposite the longest side is 90°.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Triangles","branches":[{"t":"Similarity","c":["Equal angles","Sides in proportion"]},{"t":"Thales / BPT","c":["Line ∥ side divides sides in same ratio","Converse"]},{"t":"Criteria","c":["AA","SSS","SAS"]},{"t":"Areas","c":["Ratio of areas = (ratio of sides)²"]},{"t":"Pythagoras","c":["H² = P² + B²","Converse"]},{"t":"Key terms","c":["Similar: same shape","Congruent: same shape and size","Corresponding sides","Hypotenuse: longest side of a right triangle"]},{"t":"Exam tips","c":["Name corresponding vertices in order","Area ratio = square of side ratio","Triples: 3-4-5, 5-12-13, 8-15-17"]}]},"diagrams":[{"t":"Thales theorem","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 285\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"285\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Basic Proportionality Theorem (Thales)</text><polygon points=\"250,60 80,250 420,250\" fill=\"#f3f7ff\" stroke=\"#1b2240\" stroke-width=\"2.2\"/><line x1=\"182.0\" y1=\"136.0\" x2=\"318.0\" y2=\"136.0\" stroke=\"#e53935\" stroke-width=\"3\"/><circle cx=\"250\" cy=\"60\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"250\" y=\"50\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">A</text><circle cx=\"80\" cy=\"250\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"66\" y=\"264\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">B</text><circle cx=\"420\" cy=\"250\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"434\" y=\"264\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">C</text><circle cx=\"182.0\" cy=\"136.0\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"166.0\" y=\"140.0\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">D</text><circle cx=\"318.0\" cy=\"136.0\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"334.0\" y=\"140.0\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">E</text><text x=\"520\" y=\"120\" font-size=\"14\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">If DE || BC, then</text><text x=\"520\" y=\"148\" font-size=\"17\" text-anchor=\"start\" fill=\"#e53935\" font-weight=\"bold\">AD/DB = AE/EC</text><text x=\"520\" y=\"190\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">The converse is also true.</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":7,"key":"ncert|10|Mathematics|07","title":"Ch 7 · Coordinate Geometry","excerpt":"Distance formula, section formula and midpoint.","content":"## Key ideas\n- A point is written (x, y) on the Cartesian plane.\n- **Distance formula:** d = √[(x₂ − x₁)² + (y₂ − y₁)²]. Distance of a point from the origin = √(x² + y²).\n- **Section formula** (internal division in ratio m : n): ( (m x₂ + n x₁)/(m + n) , (m y₂ + n y₁)/(m + n) ).\n- **Midpoint** (m = n): ( (x₁ + x₂)/2 , (y₁ + y₂)/2 ).\n- Use: to show that three points are collinear, a triangle is isosceles or right-angled, or four points make a parallelogram, rectangle or square.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Coordinate Geometry","branches":[{"t":"Distance","c":["d = √[(x₂−x₁)² + (y₂−y₁)²]","From origin: √(x² + y²)"]},{"t":"Section formula","c":["Ratio m : n","((m x₂ + n x₁)/(m+n), (m y₂ + n y₁)/(m+n))"]},{"t":"Midpoint","c":["((x₁+x₂)/2, (y₁+y₂)/2)"]},{"t":"Uses","c":["Collinear points","Types of triangles","Types of quadrilaterals"]},{"t":"Key terms","c":["Origin: the point (0, 0)","Abscissa: the x-coordinate","Ordinate: the y-coordinate","Collinear: lying on one line"]},{"t":"Exam tips","c":["Write coordinates as (x, y)","Distance is always positive","Midpoint = section formula with m = n"]}]},"diagrams":[{"t":"Distance between two points","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 305\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"305\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Distance formula</text><line x1=\"40\" y1=\"250\" x2=\"620\" y2=\"250\" stroke=\"#cbd5e1\" stroke-width=\"1.2\"/><line x1=\"60\" y1=\"270\" x2=\"60\" y2=\"50\" stroke=\"#cbd5e1\" stroke-width=\"1.2\"/><line x1=\"150\" y1=\"210\" x2=\"430\" y2=\"210\" stroke=\"#16a34a\" stroke-width=\"2.5\" stroke-dasharray=\"6 4\"/><line x1=\"430\" y1=\"210\" x2=\"430\" y2=\"90\" stroke=\"#e8981f\" stroke-width=\"2.5\" stroke-dasharray=\"6 4\"/><line x1=\"150\" y1=\"210\" x2=\"430\" y2=\"90\" stroke=\"#2f7df6\" stroke-width=\"3.5\"/><rect x=\"416\" y=\"196\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"#1b2240\"/><circle cx=\"150\" cy=\"210\" r=\"5\" fill=\"#1b2240\"/><text x=\"146\" y=\"232\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">P(x₁, y₁)</text><circle cx=\"430\" cy=\"90\" r=\"5\" fill=\"#1b2240\"/><text x=\"430\" y=\"78\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Q(x₂, y₂)</text><text x=\"290\" y=\"232\" font-size=\"13\" text-anchor=\"middle\" fill=\"#16a34a\" font-weight=\"bold\">|x₂ − x₁|</text><text x=\"500\" y=\"155\" font-size=\"13\" text-anchor=\"start\" fill=\"#e8981f\" font-weight=\"bold\">|y₂ − y₁|</text><text x=\"270\" y=\"135\" font-size=\"16\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">d</text><text x=\"330\" y=\"290\" font-size=\"16\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">d = √[(x₂ − x₁)² + (y₂ − y₁)²]</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":8,"key":"ncert|10|Mathematics|08","title":"Ch 8 · Introduction to Trigonometry","excerpt":"Trigonometric ratios, values for standard angles, complementary angles and identities.","content":"## Key ideas\n- In a right triangle: **sin θ = P/H, cos θ = B/H, tan θ = P/B**; cosec, sec, cot are the reciprocals.\n- tan θ = sin θ / cos θ. Values do not depend on the size of the triangle.\n- Standard values (0°, 30°, 45°, 60°, 90°): sin = 0, ½, 1/√2, √3/2, 1; cos is the reverse; tan = 0, 1/√3, 1, √3, not defined.\n- **Complementary angles:** sin(90° − θ) = cos θ, tan(90° − θ) = cot θ, sec(90° − θ) = cosec θ.\n- **Identities:** sin²θ + cos²θ = 1; 1 + tan²θ = sec²θ; 1 + cot²θ = cosec²θ.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Introduction to Trigonometry","branches":[{"t":"Ratios","c":["sin = P/H","cos = B/H","tan = P/B","cosec, sec, cot"]},{"t":"Standard angles","c":["0°, 30°, 45°, 60°, 90°","tan 90° undefined"]},{"t":"Complementary","c":["sin(90°−θ) = cos θ","tan(90°−θ) = cot θ"]},{"t":"Identities","c":["sin² + cos² = 1","1 + tan² = sec²","1 + cot² = cosec²"]},{"t":"Key terms","c":["Opposite, adjacent, hypotenuse","Identity: true for every angle","Complementary angles: sum 90°","cosec, sec, cot: reciprocal ratios"]},{"t":"Exam tips","c":["Memorise the standard-angle table","Use identities to simplify","sin θ = cos(90° − θ)"]}]},"diagrams":[{"t":"Right triangle and ratios","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 275\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"275\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Trigonometric ratios in a right triangle</text><polygon points=\"70,230 360,70 360,230\" fill=\"#f3f7ff\" stroke=\"#1b2240\" stroke-width=\"2.4\"/><rect x=\"344\" y=\"214\" width=\"16\" height=\"16\" fill=\"none\" stroke=\"#1b2240\"/><path d=\"M114,230 A44,44 0 0 0 110,212\" fill=\"none\" stroke=\"#e53935\" stroke-width=\"2.5\"/><text x=\"134\" y=\"222\" font-size=\"16\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">θ</text><text x=\"375\" y=\"155\" font-size=\"12\" text-anchor=\"start\" fill=\"#16a34a\" font-weight=\"bold\">Perpendicular (opposite)</text><text x=\"215\" y=\"252\" font-size=\"12\" text-anchor=\"middle\" fill=\"#e8981f\" font-weight=\"bold\">Base (adjacent)</text><text x=\"190\" y=\"128\" font-size=\"12\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">Hypotenuse</text><text x=\"430\" y=\"60\" font-size=\"15\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">sin θ = P / H</text><text x=\"430\" y=\"90\" font-size=\"15\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">cos θ = B / H</text><text x=\"430\" y=\"120\" font-size=\"15\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">tan θ = P / B</text><text x=\"530\" y=\"196\" font-size=\"13\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">sin²θ + cos²θ = 1</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":9,"key":"ncert|10|Mathematics|09","title":"Ch 9 · Some Applications of Trigonometry","excerpt":"Heights and distances using angles of elevation and depression.","content":"## Key ideas\n- **Line of sight:** line from the eye to the object. **Angle of elevation:** angle above the horizontal when looking up. **Angle of depression:** angle below the horizontal when looking down (equal to the angle of elevation from the lower point).\n## How to solve\n- Draw a neat figure and mark the right triangle.\n- Pick the ratio that links the known and unknown sides: height and distance → **tan**; height and line of sight → **sin**; distance and line of sight → **cos**.\n- Use tan 30° = 1/√3, tan 45° = 1, tan 60° = √3.\n- Remember to add the height of the observer when needed.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Applications of Trigonometry","branches":[{"t":"Terms","c":["Line of sight","Angle of elevation","Angle of depression"]},{"t":"Choose ratio","c":["tan: height ÷ distance","sin: height ÷ line of sight","cos: distance ÷ line of sight"]},{"t":"Values","c":["tan 30° = 1/√3","tan 45° = 1","tan 60° = √3"]},{"t":"Steps","c":["Draw figure","Mark right triangle","Solve and add observer height"]},{"t":"Key terms","c":["Line of sight","Angle of elevation","Angle of depression","Horizontal line"]},{"t":"Exam tips","c":["Draw a neat figure first","tan links height and distance","Add the observer height when given"]}]},"diagrams":[{"t":"Heights and distances","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 305\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"305\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Angle of elevation – height and distance</text><line x1=\"30\" y1=\"240\" x2=\"630\" y2=\"240\" stroke=\"#1b2240\" stroke-width=\"2\"/><rect x=\"440\" y=\"70\" width=\"26\" height=\"170\" fill=\"#e3f2fd\" stroke=\"#1b2240\" stroke-width=\"2\"/><text x=\"453\" y=\"60\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Tower</text><circle cx=\"90\" cy=\"198\" r=\"9\" fill=\"#ffe0b2\" stroke=\"#1b2240\"/><line x1=\"90\" y1=\"207\" x2=\"90\" y2=\"240\" stroke=\"#1b2240\" stroke-width=\"2.5\"/><line x1=\"90\" y1=\"218\" x2=\"76\" y2=\"236\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"90\" y1=\"218\" x2=\"104\" y2=\"236\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"98\" y1=\"198\" x2=\"440\" y2=\"198\" stroke=\"#6b7280\" stroke-width=\"1.6\" stroke-dasharray=\"6 4\"/><line x1=\"98\" y1=\"198\" x2=\"440\" y2=\"74\" stroke=\"#2f7df6\" stroke-width=\"2.6\"/><path d=\"M150,198 A52,52 0 0 0 144,172\" fill=\"none\" stroke=\"#e53935\" stroke-width=\"2.5\"/><text x=\"168\" y=\"190\" font-size=\"16\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">θ</text><text x=\"290\" y=\"126\" font-size=\"12\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">line of sight</text><text x=\"268\" y=\"218\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">horizontal distance (d)</text><text x=\"480\" y=\"160\" font-size=\"12\" text-anchor=\"start\" fill=\"#16a34a\" font-weight=\"bold\">height (h)</text><text x=\"90\" y=\"262\" font-size=\"11\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">observer</text><text x=\"330\" y=\"290\" font-size=\"13\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">tan θ = h / d      (angle of depression from the top = θ as well)</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":10,"key":"ncert|10|Mathematics|10","title":"Ch 10 · Circles","excerpt":"Tangent to a circle and the lengths of tangents.","content":"## Key ideas\n- A **tangent** touches the circle at exactly one point (the point of contact); a **secant** cuts it at two points.\n- The tangent at any point is **perpendicular to the radius** through the point of contact.\n- From an external point, exactly two tangents can be drawn, and their **lengths are equal**.\n- The centre lies on the bisector of the angle between the two tangents.\n- Use right triangles (radius ⟂ tangent) and the Pythagoras theorem to find lengths.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Circles","branches":[{"t":"Terms","c":["Tangent: one point","Secant: two points","Point of contact"]},{"t":"Theorem 1","c":["Tangent ⟂ radius"]},{"t":"Theorem 2","c":["Two tangents from outside point","Equal lengths"]},{"t":"Use","c":["Right triangles","Pythagoras theorem"]},{"t":"Key terms","c":["Tangent: touches at one point","Secant: cuts at two points","Chord: joins two points of the circle","Point of contact"]},{"t":"Exam tips","c":["Tangent is perpendicular to the radius","Tangents from an outside point are equal","Use Pythagoras in the radius-tangent triangle"]}]},"diagrams":[{"t":"Tangent properties","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 300\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"300\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Tangent to a circle</text><circle cx=\"130\" cy=\"160\" r=\"70\" fill=\"#f3f7ff\" stroke=\"#1b2240\" stroke-width=\"2.2\"/><line x1=\"200\" y1=\"70\" x2=\"200\" y2=\"250\" stroke=\"#e53935\" stroke-width=\"3\"/><line x1=\"130\" y1=\"160\" x2=\"200\" y2=\"160\" stroke=\"#2f7df6\" stroke-width=\"2.5\"/><rect x=\"186\" y=\"146\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"#1b2240\"/><circle cx=\"130\" cy=\"160\" r=\"3.5\" fill=\"#1b2240\"/><circle cx=\"200\" cy=\"160\" r=\"4\" fill=\"#e53935\"/><text x=\"122\" y=\"178\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">O</text><text x=\"215\" y=\"164\" font-size=\"13\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">P</text><text x=\"215\" y=\"90\" font-size=\"12\" text-anchor=\"start\" fill=\"#e53935\" font-weight=\"bold\">tangent</text><text x=\"160\" y=\"148\" font-size=\"13\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">r</text><text x=\"130\" y=\"268\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Tangent is perpendicular to the radius</text><text x=\"130\" y=\"284\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">at the point of contact</text><circle cx=\"470\" cy=\"160\" r=\"60\" fill=\"#f3f7ff\" stroke=\"#1b2240\" stroke-width=\"2.2\"/><line x1=\"610\" y1=\"160\" x2=\"495.7142857142857\" y2=\"105.78952582568492\" stroke=\"#e53935\" stroke-width=\"2.8\"/><line x1=\"610\" y1=\"160\" x2=\"495.7142857142857\" y2=\"214.2104741743151\" stroke=\"#e53935\" stroke-width=\"2.8\"/><line x1=\"470\" y1=\"160\" x2=\"495.7142857142857\" y2=\"105.78952582568492\" stroke=\"#2f7df6\" stroke-width=\"1.6\" stroke-dasharray=\"4 3\"/><line x1=\"470\" y1=\"160\" x2=\"495.7142857142857\" y2=\"214.2104741743151\" stroke=\"#2f7df6\" stroke-width=\"1.6\" stroke-dasharray=\"4 3\"/><circle cx=\"470.0\" cy=\"160.0\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"456\" y=\"165\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">O</text><circle cx=\"495.7\" cy=\"105.8\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"489.7142857142857\" y=\"97.78952582568492\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">A</text><circle cx=\"495.7\" cy=\"214.2\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"489.7142857142857\" y=\"232.2104741743151\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">B</text><circle cx=\"610.0\" cy=\"160.0\" r=\"3.5\" fill=\"#1b2240\"/><text x=\"624\" y=\"165\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">P</text><text x=\"520\" y=\"268\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">PA = PB</text><text x=\"520\" y=\"284\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">(tangents from an outside point are equal)</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":11,"key":"ncert|10|Mathematics|11","title":"Ch 11 · Areas Related to Circles","excerpt":"Circumference, area, sector, segment and combination figures.","content":"## Key ideas\n- Circumference = **2πr**; area = **πr²** (π ≈ 22/7).\n- **Sector** with angle θ: area = (θ/360) × πr²; arc length = (θ/360) × 2πr.\n- **Segment** area = area of sector − area of triangle (for the minor segment).\n- Area of a ring (annulus) = π(R² − r²).\n- In combination problems, add or subtract areas of simple shapes (squares, triangles, circles).\n- Clock hand problems: minute hand moves 360° in 60 minutes (6° per minute).","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Areas Related to Circles","branches":[{"t":"Basics","c":["Circumference 2πr","Area πr²"]},{"t":"Sector","c":["Area = (θ/360) πr²","Arc length = (θ/360) 2πr"]},{"t":"Segment","c":["Sector − triangle"]},{"t":"Ring","c":["π(R² − r²)"]},{"t":"Combinations","c":["Add / subtract areas"]},{"t":"Key terms","c":["Sector: region between two radii and an arc","Segment: region between a chord and an arc","Arc: part of the circumference","Annulus: ring between two circles"]},{"t":"Exam tips","c":["Use π = 22/7 unless told otherwise","Segment = sector − triangle","Angle ÷ 360 gives the fraction of the circle"]}]},"diagrams":[{"t":"Sector and segment","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 285\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"285\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Sector and segment of a circle</text><circle cx=\"190\" cy=\"155\" r=\"100\" fill=\"#fafbff\" stroke=\"#1b2240\" stroke-width=\"2\"/><path d=\"M190,155 L271.9,97.6 A100,100 0 0 1 271.9,212.4 Z\" fill=\"#bbdefb\" stroke=\"#2f7df6\" stroke-width=\"2\"/><path d=\"M271.9,97.6 A100,100 0 0 1 271.9,212.4 Z\" fill=\"#ffcc80\" stroke=\"#e8981f\" stroke-width=\"2\"/><text x=\"224\" y=\"160\" font-size=\"16\" text-anchor=\"middle\" fill=\"#e53935\" font-weight=\"bold\">θ</text><text x=\"300\" y=\"159\" font-size=\"12\" text-anchor=\"start\" fill=\"#2f7df6\" font-weight=\"bold\">arc</text><text x=\"240.0\" y=\"119.0\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">r</text><text x=\"184\" y=\"175\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">O</text><rect x=\"340\" y=\"62\" width=\"290\" height=\"50\" rx=\"9\" fill=\"#e3f2fd\" stroke=\"#2f7df6\" stroke-width=\"1.6\"/><text x=\"485.0\" y=\"83.55\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Sector area = (θ/360) × πr²</text><text x=\"485.0\" y=\"99.55\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Arc length = (θ/360) × 2πr</text><rect x=\"340\" y=\"128\" width=\"290\" height=\"40\" rx=\"9\" fill=\"#fff3e0\" stroke=\"#e8981f\" stroke-width=\"1.6\"/><text x=\"485.0\" y=\"152.55\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Minor segment = sector − triangle OAB</text><text x=\"340\" y=\"205\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">Blue = triangle OAB,  Orange = segment</text><text x=\"340\" y=\"222\" font-size=\"12\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">Sector OAB = blue + orange</text><text x=\"340\" y=\"250\" font-size=\"13\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">Circumference 2πr  ·  Area πr²</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":12,"key":"ncert|10|Mathematics|12","title":"Ch 12 · Surface Areas and Volumes","excerpt":"Surface area and volume of solids and their combinations.","content":"## Formulae (r = radius, h = height, l = slant height)\n- **Cuboid:** TSA = 2(lb + bh + hl); volume = lbh. **Cube:** TSA = 6a², volume = a³.\n- **Cylinder:** CSA = 2πrh; TSA = 2πr(r + h); volume = πr²h.\n- **Cone:** l = √(r² + h²); CSA = πrl; TSA = πr(r + l); volume = ⅓πr²h.\n- **Sphere:** surface area = 4πr²; volume = ⁴⁄₃πr³. **Hemisphere:** CSA = 2πr²; TSA = 3πr²; volume = ⅔πr³.\n## Combination and conversion\n- For combined solids (cone on a hemisphere, cylinder with hemispherical ends), add the **curved** surface areas but not the joined faces.\n- When a solid is melted and recast, its **volume stays the same**.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Surface Areas & Volumes","branches":[{"t":"Cuboid / cube","c":["TSA = 2(lb + bh + hl)","V = lbh","Cube: 6a², a³"]},{"t":"Cylinder","c":["CSA = 2πrh","TSA = 2πr(r + h)","V = πr²h"]},{"t":"Cone","c":["l = √(r² + h²)","CSA = πrl","V = ⅓πr²h"]},{"t":"Sphere & hemisphere","c":["4πr², ⁴⁄₃πr³","2πr², 3πr², ⅔πr³"]},{"t":"Combinations","c":["Add curved areas","Melting: volume same"]},{"t":"Key terms","c":["CSA: curved surface area","TSA: total surface area","Slant height l of a cone","Volume: space occupied"]},{"t":"Exam tips","c":["TSA = all faces; CSA = curved part only","Melting and recasting keeps volume same","Area in cm², volume in cm³"]}]},"diagrams":[{"t":"Cylinder, cone and sphere","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 310\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"310\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Common solids and their formulae</text><ellipse cx=\"100\" cy=\"80\" rx=\"46\" ry=\"14\" fill=\"#e3f2fd\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"54\" y1=\"80\" x2=\"54\" y2=\"190\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"146\" y1=\"80\" x2=\"146\" y2=\"190\" stroke=\"#1b2240\" stroke-width=\"2\"/><path d=\"M54,190 A46,14 0 0 0 146,190\" fill=\"none\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"100\" y1=\"80\" x2=\"146\" y2=\"80\" stroke=\"#2f7df6\" stroke-width=\"2\"/><text x=\"123\" y=\"72\" font-size=\"12\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">r</text><line x1=\"162\" y1=\"80\" x2=\"162\" y2=\"190\" stroke=\"#16a34a\" stroke-width=\"2\" marker-end=\"url(#a)\"/><text x=\"174\" y=\"138\" font-size=\"13\" text-anchor=\"start\" fill=\"#16a34a\" font-weight=\"bold\">h</text><text x=\"100\" y=\"225\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Cylinder</text><text x=\"100\" y=\"245\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">CSA = 2πrh</text><text x=\"100\" y=\"260\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">TSA = 2πr(r + h)</text><text x=\"100\" y=\"275\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">V = πr²h</text><polygon points=\"330,60 280,190 380,190\" fill=\"#fff3e0\" stroke=\"#1b2240\" stroke-width=\"2\"/><path d=\"M280,190 A50,14 0 0 0 380,190\" fill=\"none\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"330\" y1=\"60\" x2=\"330\" y2=\"190\" stroke=\"#16a34a\" stroke-width=\"2\" stroke-dasharray=\"5 4\"/><text x=\"338\" y=\"130\" font-size=\"13\" text-anchor=\"start\" fill=\"#16a34a\" font-weight=\"bold\">h</text><text x=\"364\" y=\"118\" font-size=\"13\" text-anchor=\"start\" fill=\"#e53935\" font-weight=\"bold\">l</text><line x1=\"330\" y1=\"190\" x2=\"380\" y2=\"190\" stroke=\"#2f7df6\" stroke-width=\"2\"/><text x=\"355\" y=\"184\" font-size=\"12\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">r</text><text x=\"330\" y=\"225\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Cone</text><text x=\"330\" y=\"245\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">l = √(r² + h²)</text><text x=\"330\" y=\"260\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">CSA = πrl   TSA = πr(r + l)</text><text x=\"330\" y=\"275\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">V = ⅓πr²h</text><circle cx=\"550\" cy=\"125\" r=\"62\" fill=\"#e8f5e9\" stroke=\"#1b2240\" stroke-width=\"2\"/><ellipse cx=\"550\" cy=\"125\" rx=\"62\" ry=\"16\" fill=\"none\" stroke=\"#1b2240\" stroke-width=\"1.5\" stroke-dasharray=\"5 4\"/><line x1=\"550\" y1=\"125\" x2=\"612\" y2=\"125\" stroke=\"#2f7df6\" stroke-width=\"2\"/><text x=\"581\" y=\"118\" font-size=\"12\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">r</text><text x=\"550\" y=\"225\" font-size=\"14\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Sphere</text><text x=\"550\" y=\"245\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Surface area = 4πr²</text><text x=\"550\" y=\"260\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">V = ⁴⁄₃πr³</text><text x=\"550\" y=\"275\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">Hemisphere: CSA 2πr²,</text><text x=\"550\" y=\"290\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">V = ⅔πr³</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":13,"key":"ncert|10|Mathematics|13","title":"Ch 13 · Statistics","excerpt":"Mean, median and mode of grouped data.","content":"## Key ideas\n- **Mean (direct):** x̄ = Σfᵢxᵢ / Σfᵢ, where xᵢ is the class mark = (upper + lower)/2.\n- **Assumed mean:** x̄ = a + Σfᵢdᵢ / Σfᵢ, with dᵢ = xᵢ − a. **Step deviation:** x̄ = a + h × Σfᵢuᵢ / Σfᵢ.\n- **Mode:** modal class has the highest frequency. Mode = l + [(f₁ − f₀) / (2f₁ − f₀ − f₂)] × h.\n- **Median:** find cumulative frequency, locate the median class (n/2). Median = l + [(n/2 − cf) / f] × h.\n- Empirical relation: Mode = 3 Median − 2 Mean.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Statistics","branches":[{"t":"Mean","c":["Direct method","Assumed mean","Step deviation","Class mark"]},{"t":"Mode","c":["Modal class","l + (f₁−f₀)/(2f₁−f₀−f₂) × h"]},{"t":"Median","c":["Cumulative frequency","Median class n/2","l + (n/2 − cf)/f × h"]},{"t":"Relation","c":["Mode = 3 Median − 2 Mean"]},{"t":"Key terms","c":["Class mark: mid-value of a class","Cumulative frequency: running total","Modal class: highest frequency","Median class: contains the n/2 term"]},{"t":"Exam tips","c":["Class mark = (upper + lower) / 2","Modal class has the highest frequency","Mode = 3 Median − 2 Mean"]}]},"diagrams":[{"t":"Histogram and modal class","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 305\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"305\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Frequency distribution - modal class</text><text x=\"330\" y=\"50.0\" font-size=\"12.5\" text-anchor=\"middle\" fill=\"#e8981f\" font-weight=\"bold\">Modal class = class with the highest frequency</text><text x=\"330\" y=\"70.0\" font-size=\"12.5\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Mode = l + (f₁ − f₀) / (2f₁ − f₀ − f₂) × h</text><line x1=\"60\" y1=\"250\" x2=\"610\" y2=\"250\" stroke=\"#1b2240\" stroke-width=\"2\"/><line x1=\"60\" y1=\"250\" x2=\"60\" y2=\"90\" stroke=\"#1b2240\" stroke-width=\"2\"/><rect x=\"70\" y=\"200\" width=\"96\" height=\"50\" fill=\"#90caf9\" stroke=\"#1b2240\" stroke-width=\"1.4\"/><text x=\"118\" y=\"194\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">5</text><text x=\"118\" y=\"268\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">0–10</text><rect x=\"170\" y=\"170\" width=\"96\" height=\"80\" fill=\"#90caf9\" stroke=\"#1b2240\" stroke-width=\"1.4\"/><text x=\"218\" y=\"164\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">8</text><text x=\"218\" y=\"268\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">10–20</text><rect x=\"270\" y=\"100\" width=\"96\" height=\"150\" fill=\"#e8981f\" stroke=\"#1b2240\" stroke-width=\"1.4\"/><text x=\"318\" y=\"94\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">15</text><text x=\"318\" y=\"268\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">20–30</text><rect x=\"370\" y=\"160\" width=\"96\" height=\"90\" fill=\"#90caf9\" stroke=\"#1b2240\" stroke-width=\"1.4\"/><text x=\"418\" y=\"154\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">9</text><text x=\"418\" y=\"268\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">30–40</text><rect x=\"470\" y=\"220\" width=\"96\" height=\"30\" fill=\"#90caf9\" stroke=\"#1b2240\" stroke-width=\"1.4\"/><text x=\"518\" y=\"214\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">3</text><text x=\"518\" y=\"268\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"normal\">40–50</text><text x=\"335\" y=\"290\" font-size=\"12\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Class intervals</text><text x=\"40\" y=\"170\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">f</text></svg>"}]},{"subject":"Class 10 · Mathematics","no":14,"key":"ncert|10|Mathematics|14","title":"Ch 14 · Probability","excerpt":"Probability of an event, complementary events and simple experiments with coins, dice and cards.","content":"## Key ideas\n- **Probability** of an event E: P(E) = number of favourable outcomes / total number of equally likely outcomes.\n- 0 ≤ P(E) ≤ 1. A **sure** event has probability 1; an **impossible** event has 0.\n- **Complementary events:** P(E) + P(not E) = 1.\n- Sum of probabilities of all outcomes of an experiment = 1.\n## Standard experiments\n- Coin: 2 outcomes (H, T). Die: 6 outcomes. Two coins: 4 outcomes. Two dice: 36 outcomes.\n- Pack of cards: 52 cards; 4 suits of 13; 26 red, 26 black; 12 face cards; 4 aces.","tags":["NCERT","Class 10","Mind map","Diagram"],"mindmap":{"center":"Probability","branches":[{"t":"Definition","c":["P(E) = favourable ÷ total","0 ≤ P(E) ≤ 1"]},{"t":"Special events","c":["Sure event = 1","Impossible event = 0"]},{"t":"Complement","c":["P(E) + P(not E) = 1"]},{"t":"Experiments","c":["Coin: 2","Die: 6","Two dice: 36","Cards: 52"]},{"t":"Key terms","c":["Sample space: all possible outcomes","Event: a set of outcomes","Equally likely outcomes","Complementary event: \"not E\""]},{"t":"Exam tips","c":["Probability is always between 0 and 1","Write the sample space first","P(E) + P(not E) = 1"]}]},"diagrams":[{"t":"Probability from 0 to 1","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 660 255\" font-family=\"Arial,Helvetica,sans-serif\"><defs><marker id=\"a\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#6b7280\"/></marker><marker id=\"ab\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#2f7df6\"/></marker><marker id=\"ar\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"#e53935\"/></marker></defs><rect width=\"660\" height=\"255\" rx=\"14\" fill=\"#ffffff\"/><text x=\"330.0\" y=\"24\" font-size=\"15\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">The probability scale</text><rect x=\"40\" y=\"60\" width=\"116\" height=\"30\" fill=\"#e53935\"/><rect x=\"156\" y=\"60\" width=\"116\" height=\"30\" fill=\"#fb8c00\"/><rect x=\"272\" y=\"60\" width=\"116\" height=\"30\" fill=\"#fdd835\"/><rect x=\"388\" y=\"60\" width=\"116\" height=\"30\" fill=\"#7cb342\"/><rect x=\"504\" y=\"60\" width=\"116\" height=\"30\" fill=\"#43a047\"/><line x1=\"40\" y1=\"90\" x2=\"40\" y2=\"106\" stroke=\"#1b2240\" stroke-width=\"1.8\"/><text x=\"40\" y=\"124\" font-size=\"12\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">0</text><text x=\"40\" y=\"139\" font-size=\"12\" text-anchor=\"start\" fill=\"#1b2240\" font-weight=\"bold\">Impossible</text><text x=\"40\" y=\"170.0\" font-size=\"11.5\" text-anchor=\"start\" fill=\"#6b7280\" font-weight=\"normal\">Sun rises in the west</text><line x1=\"185.0\" y1=\"90\" x2=\"185.0\" y2=\"106\" stroke=\"#1b2240\" stroke-width=\"1.8\"/><text x=\"185.0\" y=\"124\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">0.25</text><text x=\"185.0\" y=\"139\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Unlikely</text><line x1=\"330.0\" y1=\"90\" x2=\"330.0\" y2=\"106\" stroke=\"#1b2240\" stroke-width=\"1.8\"/><text x=\"330.0\" y=\"124\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">0.5</text><text x=\"330.0\" y=\"139\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Equally likely</text><text x=\"330.0\" y=\"170.0\" font-size=\"11.5\" text-anchor=\"middle\" fill=\"#6b7280\" font-weight=\"normal\">Head on a coin toss</text><line x1=\"475.0\" y1=\"90\" x2=\"475.0\" y2=\"106\" stroke=\"#1b2240\" stroke-width=\"1.8\"/><text x=\"475.0\" y=\"124\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">0.75</text><text x=\"475.0\" y=\"139\" font-size=\"12\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">Likely</text><line x1=\"620\" y1=\"90\" x2=\"620\" y2=\"106\" stroke=\"#1b2240\" stroke-width=\"1.8\"/><text x=\"620\" y=\"124\" font-size=\"12\" text-anchor=\"end\" fill=\"#1b2240\" font-weight=\"bold\">1</text><text x=\"620\" y=\"139\" font-size=\"12\" text-anchor=\"end\" fill=\"#1b2240\" font-weight=\"bold\">Certain</text><text x=\"620\" y=\"170.0\" font-size=\"11.5\" text-anchor=\"end\" fill=\"#6b7280\" font-weight=\"normal\">Sun rises in the east</text><text x=\"330\" y=\"216.0\" font-size=\"13.5\" text-anchor=\"middle\" fill=\"#2f7df6\" font-weight=\"bold\">P(E) = favourable outcomes / total outcomes        0 ≤ P(E) ≤ 1</text><text x=\"330\" y=\"238\" font-size=\"13\" text-anchor=\"middle\" fill=\"#1b2240\" font-weight=\"bold\">P(E) + P(not E) = 1</text></svg>"}]}]
$json$::jsonb;
  item jsonb; sid int; tid int;
begin
  for item in select * from jsonb_array_elements(d) loop
    select id into sid from public.subjects where name = item->>'subject';
    if sid is null then
      raise exception 'Subject "%" nahi mila — pehle ncert_syllabus_phase1.sql chalao', item->>'subject';
    end if;
    select id into tid from public.topics where subject_id = sid and position = (item->>'no')::int;

    insert into public.notes (author_id, subject_id, topic_id, title, excerpt, content, tags, is_premium, is_public, mindmap, diagrams, chapter_key)
    values (null, sid, tid, item->>'title', item->>'excerpt', item->>'content',
            array(select jsonb_array_elements_text(item->'tags')), false, true, item->'mindmap', item->'diagrams', item->>'key')
    on conflict (chapter_key) do update
      set subject_id = excluded.subject_id, topic_id = excluded.topic_id, title = excluded.title,
          excerpt = excluded.excerpt, content = excluded.content, tags = excluded.tags,
          mindmap = excluded.mindmap, diagrams = excluded.diagrams;
  end loop;
end $$;


-- ===== 05_support.sql =====
-- schema.sql aur 01_moderator_delete_policies.sql ke BAAD chalao
begin;

create table if not exists public.study_room_board (
  room_id uuid primary key references public.study_rooms(id) on delete cascade,
  active_tab text not null default 'whiteboard',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.study_room_board enable row level security;

drop policy if exists "board read" on public.study_room_board;
create policy "board read" on public.study_room_board for select
  using (auth.uid() is not null);

drop policy if exists "board control" on public.study_room_board;
create policy "board control" on public.study_room_board for all
  using (
    exists (select 1 from public.study_rooms r where r.id = room_id
            and (r.created_by = auth.uid() or r.teacher_id = auth.uid()))
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  )
  with check (
    exists (select 1 from public.study_rooms r where r.id = room_id
            and (r.created_by = auth.uid() or r.teacher_id = auth.uid()))
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic text not null,
  message text not null,
  status text not null default 'open' check (status in ('open','answered','solved')),
  admin_reply text,
  replied_by uuid references public.profiles(id),
  replied_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.support_tickets enable row level security;

drop policy if exists "support read" on public.support_tickets;
create policy "support read" on public.support_tickets for select
  using (user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "support create" on public.support_tickets;
create policy "support create" on public.support_tickets for insert
  with check (user_id = auth.uid());

drop policy if exists "support admin update" on public.support_tickets;
create policy "support admin update" on public.support_tickets for update
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

do $$ begin
  alter publication supabase_realtime add table public.study_room_board;
exception when duplicate_object then null;
end $$;

commit;
notify pgrst, 'reload schema';
