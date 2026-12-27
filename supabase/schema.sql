-- Daybook / QuietPages Supabase PostgreSQL Schema & Row Level Security Policies
-- Run this entire script once in your Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper trigger function to keep updated_at fresh on every row update
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. User Profiles (replaces Firestore /users/{uid})
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  uid text primary key,
  display_name text not null default 'Study Writer' check (char_length(display_name) <= 120),
  avatar_url text not null default '' check (char_length(avatar_url) <= 400000),
  bio text not null default '' check (char_length(bio) <= 400),
  table_style text not null default 'oak' check (table_style in ('oak', 'walnut', 'modern', 'mahogany', 'banker-felt', 'carrara-marble')),
  bookshelf_style text not null default 'classic' check (bookshelf_style in ('classic', 'dark', 'minimal', 'heritage-green', 'aged-pine', 'ebony-brass')),
  theme text not null default 'warm-ivory' check (theme in ('warm-ivory', 'soft-sage', 'coastal-slate', 'terracotta-sun', 'evening-study', 'midnight-indigo')),
  sound_enabled boolean not null default true,
  sound_volume double precision not null default 0.5 check (sound_volume >= 0 and sound_volume <= 1),
  animation_mode text not null default 'full' check (animation_mode in ('full', 'reduced', 'none')),
  default_pen_color text not null default '#2C2623' check (char_length(default_pen_color) <= 32),
  default_page_color text not null default '#FAF6F0' check (char_length(default_page_color) <= 32),
  default_font_family text not null default 'Caveat' check (char_length(default_font_family) <= 64),
  has_seen_room_intro boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Notebooks (replaces Firestore /notebooks/{notebookId})
-- ---------------------------------------------------------------------------
create table if not exists public.notebooks (
  id text primary key check (char_length(id) between 1 and 128),
  owner_id text not null check (char_length(owner_id) between 1 and 128),
  title text not null default 'Untitled Notebook' check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  notebook_type text not null default 'free' check (notebook_type in ('daily', 'free', 'notes')),
  journal_year integer not null default 2026 check (journal_year between 1970 and 2100),
  cover_color text not null default '#EFE6D8' check (char_length(cover_color) <= 32),
  cover_material text not null default 'linen' check (cover_material in ('linen', 'leather', 'kraft', 'buckram')),
  cover_accent text not null default 'none' check (cover_accent in ('botanical', 'minimal-frame', 'celestial', 'monogram', 'none')),
  binding_style text not null default 'spiral' check (binding_style in ('spiral', 'top-bound', 'stitched', 'hardcover', 'softcover')),
  default_paper_style text not null default 'ruled' check (default_paper_style in ('ruled', 'dotted', 'blank')),
  default_page_color text not null default '#FAF6F0' check (char_length(default_page_color) <= 32),
  default_font_family text not null default 'Caveat' check (char_length(default_font_family) <= 64),
  cover_elements jsonb not null default '[]'::jsonb,
  title_offset_x double precision not null default 50 check (title_offset_x between 0 and 100),
  title_offset_y double precision not null default 36 check (title_offset_y between 0 and 100),
  title_bg_color text not null default '' check (char_length(title_bg_color) <= 32),
  title_text_color text not null default '' check (char_length(title_text_color) <= 32),
  hide_title_box boolean not null default false,
  page_count integer not null default 1 check (page_count between 1 and 2000),
  last_opened_page integer not null default 1 check (last_opened_page between 1 and 2000),
  last_viewed_date text not null default '' check (char_length(last_viewed_date) <= 32),
  archived boolean not null default false,
  desk_position_x double precision not null default 0 check (desk_position_x between -50 and 50),
  desk_position_z double precision not null default 0 check (desk_position_z between -50 and 50),
  desk_rotation_y double precision not null default 0 check (desk_rotation_y between -10 and 10),
  bookmark_ids jsonb not null default '[]'::jsonb,
  is_public boolean not null default false,
  likes_count integer not null default 0 check (likes_count >= 0),
  liked_by jsonb not null default '[]'::jsonb,
  author_name text not null default '' check (char_length(author_name) <= 120),
  author_avatar_url text not null default '' check (char_length(author_avatar_url) <= 400000),
  author_bio text not null default '' check (char_length(author_bio) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_notebooks_owner_id on public.notebooks(owner_id);

drop trigger if exists trg_notebooks_updated_at on public.notebooks;
create trigger trg_notebooks_updated_at
  before update on public.notebooks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Notebook Pages (replaces Firestore /notebooks/{notebookId}/pages/{pageId})
-- ---------------------------------------------------------------------------
create table if not exists public.notebook_pages (
  id text not null check (char_length(id) between 1 and 128),
  notebook_id text not null references public.notebooks(id) on delete cascade,
  owner_id text not null check (char_length(owner_id) between 1 and 128),
  page_number integer not null default 1 check (page_number between 1 and 2000),
  entry_date text not null default '' check (char_length(entry_date) <= 32),
  title text not null default '' check (char_length(title) <= 200),
  paper_style text not null default 'ruled' check (paper_style in ('ruled', 'dotted', 'blank')),
  page_color text not null default '#FAF6F0' check (char_length(page_color) <= 32),
  bookmark_title text not null default '' check (char_length(bookmark_title) <= 120),
  bookmark_color text not null default '' check (char_length(bookmark_color) <= 32),
  bookmark_style text not null default 'none' check (bookmark_style in ('satin', 'linen', 'velvet', 'none')),
  text_blocks jsonb not null default '[]'::jsonb,
  shapes jsonb not null default '[]'::jsonb,
  strokes jsonb not null default '[]'::jsonb,
  photos jsonb not null default '[]'::jsonb,
  word_count integer not null default 0 check (word_count between 0 and 500000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (notebook_id, id)
);

create index if not exists idx_notebook_pages_owner_nb on public.notebook_pages(owner_id, notebook_id, page_number);

drop trigger if exists trg_notebook_pages_updated_at on public.notebook_pages;
create trigger trg_notebook_pages_updated_at
  before update on public.notebook_pages
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Public Community Writers & Notebooks (replaces Firestore /publicNotebooks)
-- ---------------------------------------------------------------------------
create table if not exists public.public_writers (
  uid text primary key check (char_length(uid) between 1 and 128),
  display_name text not null default 'Study Writer' check (char_length(display_name) between 1 and 120),
  avatar_url text not null default '' check (char_length(avatar_url) <= 400000),
  bio text not null default '' check (char_length(bio) <= 400),
  updated_at timestamptz not null default now()
);

create table if not exists public.public_notebooks (
  notebook_id text primary key check (char_length(notebook_id) between 1 and 128),
  owner_uid text not null check (char_length(owner_uid) between 1 and 128),
  author_name text not null default 'Writer' check (char_length(author_name) between 1 and 120),
  author_avatar_url text not null default '' check (char_length(author_avatar_url) <= 400000),
  author_bio text not null default '' check (char_length(author_bio) <= 400),
  notebook jsonb not null,
  pages jsonb not null default '[]'::jsonb,
  likes_count integer not null default 0 check (likes_count between 0 and 500),
  liked_by text[] not null default array[]::text[],
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_public_notebooks_updated_at on public.public_notebooks(updated_at desc);

drop trigger if exists trg_public_notebooks_updated_at on public.public_notebooks;
create trigger trg_public_notebooks_updated_at
  before update on public.public_notebooks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. Shared Notebook Loans (replaces .shared_loans_store.json)
-- ---------------------------------------------------------------------------
create table if not exists public.notebook_loans (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{4,64}$'),
  owner_uid text not null check (char_length(owner_uid) between 1 and 128),
  notebook_id text not null check (char_length(notebook_id) between 1 and 128),
  loan jsonb not null,
  notebook jsonb not null,
  pages jsonb not null default '[]'::jsonb,
  revoked boolean not null default false,
  expires_at bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_notebook_loans_owner_uid on public.notebook_loans(owner_uid);

drop trigger if exists trg_notebook_loans_updated_at on public.notebook_loans;
create trigger trg_notebook_loans_updated_at
  before update on public.notebook_loans
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Optional Server-Only Email Verification Accounts (SMTP 6-digit code flow)
-- ---------------------------------------------------------------------------
create table if not exists public.email_accounts (
  email text primary key,
  uid text not null unique,
  display_name text not null,
  password_hash text not null default '',
  verified boolean not null default false,
  verification_code text,
  verification_expires_at bigint,
  verification_attempts integer not null default 0,
  last_code_sent_at bigint,
  created_at bigint not null
);

-- ---------------------------------------------------------------------------
-- 7. Atomic RPC: Toggle like on a public notebook for the authenticated user
-- ---------------------------------------------------------------------------
create or replace function public.toggle_public_notebook_like(p_notebook_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid text := auth.uid()::text;
  v_liked_by text[];
  v_liked boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select liked_by into v_liked_by
  from public.public_notebooks
  where notebook_id = p_notebook_id
  for update;

  if not found then
    return null;
  end if;

  if v_uid = any(v_liked_by) then
    v_liked_by := array_remove(v_liked_by, v_uid);
    v_liked := false;
  else
    if coalesce(array_length(v_liked_by, 1), 0) >= 500 then
      raise exception 'Like limit reached for this notebook';
    end if;
    v_liked_by := array_append(v_liked_by, v_uid);
    v_liked := true;
  end if;

  update public.public_notebooks
  set
    liked_by = v_liked_by,
    likes_count = coalesce(array_length(v_liked_by, 1), 0),
    notebook = jsonb_set(
      jsonb_set(notebook, '{likesCount}', to_jsonb(coalesce(array_length(v_liked_by, 1), 0))),
      '{likedBy}',
      to_jsonb(v_liked_by)
    ),
    updated_at = now()
  where notebook_id = p_notebook_id;

  return jsonb_build_object(
    'ok', true,
    'liked', v_liked,
    'likesCount', coalesce(array_length(v_liked_by, 1), 0),
    'likedBy', to_jsonb(v_liked_by)
  );
end;
$$;

grant execute on function public.toggle_public_notebook_like(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Row Level Security (RLS) Policies
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.notebooks enable row level security;
alter table public.notebook_pages enable row level security;
alter table public.public_writers enable row level security;
alter table public.public_notebooks enable row level security;
alter table public.notebook_loans enable row level security;
alter table public.email_accounts enable row level security;

-- profiles: owner-only read/insert/update
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid()::text = uid);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid()::text = uid);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid()::text = uid) with check (auth.uid()::text = uid);

-- notebooks: owner-only full CRUD
drop policy if exists "notebooks_select_own" on public.notebooks;
create policy "notebooks_select_own" on public.notebooks
  for select using (auth.uid()::text = owner_id);

drop policy if exists "notebooks_insert_own" on public.notebooks;
create policy "notebooks_insert_own" on public.notebooks
  for insert with check (auth.uid()::text = owner_id);

drop policy if exists "notebooks_update_own" on public.notebooks;
create policy "notebooks_update_own" on public.notebooks
  for update using (auth.uid()::text = owner_id) with check (auth.uid()::text = owner_id);

drop policy if exists "notebooks_delete_own" on public.notebooks;
create policy "notebooks_delete_own" on public.notebooks
  for delete using (auth.uid()::text = owner_id);

-- notebook_pages: owner-only full CRUD with parent notebook ownership verification
drop policy if exists "pages_select_own" on public.notebook_pages;
create policy "pages_select_own" on public.notebook_pages
  for select using (
    auth.uid()::text = owner_id
    and exists (
      select 1 from public.notebooks n
      where n.id = notebook_id and n.owner_id = auth.uid()::text
    )
  );

drop policy if exists "pages_insert_own" on public.notebook_pages;
create policy "pages_insert_own" on public.notebook_pages
  for insert with check (
    auth.uid()::text = owner_id
    and exists (
      select 1 from public.notebooks n
      where n.id = notebook_id and n.owner_id = auth.uid()::text
    )
  );

drop policy if exists "pages_update_own" on public.notebook_pages;
create policy "pages_update_own" on public.notebook_pages
  for update using (
    auth.uid()::text = owner_id
    and exists (
      select 1 from public.notebooks n
      where n.id = notebook_id and n.owner_id = auth.uid()::text
    )
  ) with check (
    auth.uid()::text = owner_id
    and exists (
      select 1 from public.notebooks n
      where n.id = notebook_id and n.owner_id = auth.uid()::text
    )
  );

drop policy if exists "pages_delete_own" on public.notebook_pages;
create policy "pages_delete_own" on public.notebook_pages
  for delete using (
    auth.uid()::text = owner_id
    and exists (
      select 1 from public.notebooks n
      where n.id = notebook_id and n.owner_id = auth.uid()::text
    )
  );

-- public_writers: public read, owner-only write
drop policy if exists "public_writers_select_all" on public.public_writers;
create policy "public_writers_select_all" on public.public_writers
  for select using (true);

drop policy if exists "public_writers_insert_own" on public.public_writers;
create policy "public_writers_insert_own" on public.public_writers
  for insert with check (auth.uid()::text = uid);

drop policy if exists "public_writers_update_own" on public.public_writers;
create policy "public_writers_update_own" on public.public_writers
  for update using (auth.uid()::text = uid) with check (auth.uid()::text = uid);

-- public_notebooks: public read, owner-only insert/update/delete
-- Likes by other users go through the toggle_public_notebook_like() RPC above.
drop policy if exists "public_notebooks_select_all" on public.public_notebooks;
create policy "public_notebooks_select_all" on public.public_notebooks
  for select using (true);

drop policy if exists "public_notebooks_insert_own" on public.public_notebooks;
create policy "public_notebooks_insert_own" on public.public_notebooks
  for insert with check (auth.uid()::text = owner_uid);

drop policy if exists "public_notebooks_update_own" on public.public_notebooks;
create policy "public_notebooks_update_own" on public.public_notebooks
  for update using (auth.uid()::text = owner_uid) with check (auth.uid()::text = owner_uid);

drop policy if exists "public_notebooks_delete_own" on public.public_notebooks;
create policy "public_notebooks_delete_own" on public.public_notebooks
  for delete using (auth.uid()::text = owner_uid);

-- notebook_loans: owner-only CRUD via RLS; borrower reads go through /api/loans/:loanId
-- using the server's service role key so revocation and expiry are strictly enforced.
drop policy if exists "loans_select_own" on public.notebook_loans;
create policy "loans_select_own" on public.notebook_loans
  for select using (auth.uid()::text = owner_uid);

drop policy if exists "loans_insert_own" on public.notebook_loans;
create policy "loans_insert_own" on public.notebook_loans
  for insert with check (auth.uid()::text = owner_uid);

drop policy if exists "loans_update_own" on public.notebook_loans;
create policy "loans_update_own" on public.notebook_loans
  for update using (auth.uid()::text = owner_uid) with check (auth.uid()::text = owner_uid);

drop policy if exists "loans_delete_own" on public.notebook_loans;
create policy "loans_delete_own" on public.notebook_loans
  for delete using (auth.uid()::text = owner_uid);

-- email_accounts: NO direct client access (service role only from server API)
drop policy if exists "email_accounts_deny_all" on public.email_accounts;
create policy "email_accounts_deny_all" on public.email_accounts
  for all using (false) with check (false);
