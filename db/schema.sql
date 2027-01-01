-- DLS Builder schema (Neon Postgres). Idempotent: safe to re-run.
create extension if not exists pg_trgm;
create extension if not exists unaccent;

create table if not exists game_versions (
  key text primary key,
  game text not null,
  label text not null,
  game_build text,
  source text,
  captured_at timestamptz,
  note text
);

create table if not exists teams (
  id integer primary key,
  name text not null,
  full_name text not null,
  slug text not null unique,
  kind text not null,            -- club | national
  league text,
  formation text,
  rating smallint,
  attack smallint,
  midfield smallint,
  defence smallint
);

create table if not exists players (
  id bigint primary key,
  name text not null,
  fname text,
  lname text,
  display_name text not null,
  pos text not null,
  sec_pos text,
  year text,
  rating smallint not null,
  final_ovr smallint not null,
  ovr_exact numeric(6,3),        -- decimal OVR derived from the game's weighting
  card_type text not null,
  card_type_priority smallint,
  pos_priority smallint,
  team_name text,
  team_id integer,
  country text,
  flag_code text,
  height smallint,
  weight smallint,
  birth_year smallint,
  birth_month smallint,
  birth_day smallint,
  foot text,
  spe smallint, acc smallint, sta smallint, str smallint,
  con smallint, pas smallint, sho smallint, tac smallint,
  gkr smallint, gkh smallint, gkp smallint,
  total_stat smallint,
  stats jsonb not null,
  on_market boolean,
  jersey_number smallint,
  boot smallint,
  dynamic_level smallint,
  has_photo boolean not null default false,
  retired boolean not null default false,
  hidden boolean not null default false,
  game_version text,
  squads text[],
  search_text text not null,
  synced_at timestamptz
);
create index if not exists players_rank_idx on players (final_ovr desc, total_stat desc, id);
create index if not exists players_pos_idx on players (pos, final_ovr desc);
create index if not exists players_card_idx on players (card_type, final_ovr desc);
create index if not exists players_team_idx on players (team_name, final_ovr desc);
create index if not exists players_country_idx on players (country, final_ovr desc);
create index if not exists players_search_trgm on players using gin (search_text gin_trgm_ops);

create table if not exists player_versions (
  version_key text not null references game_versions(key),
  player_id bigint not null,
  name text,
  pos text,
  card_type text,
  rating smallint,
  final_ovr smallint,
  stats jsonb,
  team_name text,
  primary key (player_id, version_key)
);
create index if not exists player_versions_version_idx on player_versions (version_key, final_ovr desc);

create table if not exists player_version_changes (
  player_id bigint not null,
  from_key text not null,
  to_key text not null,
  direction text,
  ovr_delta smallint,
  stat_delta smallint,
  primary key (player_id, from_key, to_key)
);
create index if not exists pvc_to_idx on player_version_changes (to_key, ovr_delta desc);

create table if not exists player_version_new (
  version_key text not null,
  player_id bigint not null,
  primary key (version_key, player_id)
);

create table if not exists seasons (
  id integer primary key, name text, names jsonb, tiers smallint, start_date date,
  logo_key text, color_top text, color_bottom text, text_color text, prizes jsonb, tier_length smallint,
  synced_at timestamptz
);
create table if not exists events (
  id integer primary key, name text, names jsonb, type_names jsonb, starts_at timestamptz, ends_at timestamptz,
  logo_key text, team_ids integer[], data jsonb, source text, synced_at timestamptz
);
create table if not exists drafts (
  id integer primary key, name text, names jsonb, type_names jsonb, starts_at timestamptz, ends_at timestamptz,
  star_ids integer[], data jsonb, source text, synced_at timestamptz
);
create table if not exists classic_tours (
  id text primary key, name text, starts_at timestamptz, ends_at timestamptz,
  players jsonb, tiers jsonb, match_points jsonb, synced_at timestamptz
);

-- User-generated content -------------------------------------------------
create table if not exists squads (
  id text primary key,                 -- short share id
  name text not null,
  formation text not null,
  payload jsonb not null,              -- { slots: [{ slot, playerId }], bench: [...] }
  avg_ovr numeric(5,2),
  views integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists squads_created_idx on squads (created_at desc);

create table if not exists player_reviews (
  id bigserial primary key,
  player_id bigint not null references players(id) on delete cascade,
  author text not null,
  score smallint not null check (score between 1 and 10),
  body text not null,
  client_hash text not null,
  created_at timestamptz not null default now(),
  unique (player_id, client_hash)
);
create index if not exists player_reviews_player_idx on player_reviews (player_id, created_at desc);

create table if not exists sync_runs (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  counts jsonb,
  source text
);

-- Accounts (username + password; optional) --------------------------------
create table if not exists users (
  id bigserial primary key,
  username text not null,
  username_lc text generated always as (lower(username)) stored,
  password_hash text not null,
  created_at timestamptz not null default now(),
  unique (username_lc)
);
create table if not exists sessions (
  token_hash text primary key,
  user_id bigint not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);

-- Community squads --------------------------------------------------------
alter table squads add column if not exists user_id bigint references users(id) on delete set null;
alter table squads add column if not exists is_public boolean not null default false;
alter table squads add column if not exists likes integer not null default 0;
alter table squads add column if not exists published_at timestamptz;
create index if not exists squads_public_idx on squads (likes desc, published_at desc) where is_public;
create index if not exists squads_user_idx on squads (user_id, created_at desc);
create table if not exists squad_votes (
  squad_id text not null references squads(id) on delete cascade,
  voter text not null,
  created_at timestamptz not null default now(),
  primary key (squad_id, voter)
);

-- Review moderation -------------------------------------------------------
alter table player_reviews add column if not exists status text not null default 'visible';
alter table player_reviews add column if not exists user_id bigint references users(id) on delete set null;
create index if not exists player_reviews_status_idx on player_reviews (status, created_at desc);
create table if not exists review_reports (
  review_id bigint not null references player_reviews(id) on delete cascade,
  reporter text not null,
  reason text,
  created_at timestamptz not null default now(),
  primary key (review_id, reporter)
);

-- Latest change first: saving over a squad or publishing it bumps updated_at.
alter table squads add column if not exists updated_at timestamptz;
update squads set updated_at = created_at where updated_at is null;
alter table squads alter column updated_at set default now();
alter table squads alter column updated_at set not null;
create index if not exists squads_updated_idx on squads (updated_at desc);

-- Public names -----------------------------------------------------------
-- Usernames can be an email address on older accounts, so nothing public ever shows one: see publicName() in auth.ts.
alter table users add column if not exists display_name text;
create unique index if not exists users_display_name_lc_idx on users (lower(display_name));

-- Favourites that follow the account --------------------------------------
create table if not exists favourites (
  user_id bigint not null references users(id) on delete cascade,
  player_id bigint not null references players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, player_id)
);

-- Community reports: enough distinct reports take a squad out of the listing until a moderator looks. ------
alter table squads add column if not exists hidden boolean not null default false;
create table if not exists squad_reports (
  squad_id text not null references squads(id) on delete cascade,
  reporter text not null,
  created_at timestamptz not null default now(),
  primary key (squad_id, reporter)
);
create index if not exists sessions_expires_idx on sessions (expires_at);

-- Reviews keep the author's name as text. Older ones by people whose username is an email would show it, so use the public name.
update player_reviews r set author = coalesce(u.display_name, 'Player ' || u.id)
from users u where u.id = r.user_id and r.author like '%@%';

-- Special cards arrive from the source without a club. Show the club of the same person's standard card.
-- Display only: filters and club pages keep using team_name, so a squad is never filled with two cards of one player.
alter table players add column if not exists base_club text;
-- Clubs the person has played for (names as in teams), for "including ex-players". Filled by scripts/seed.ts.
alter table players add column if not exists past_teams text[];
create or replace function dls_fill_base_club() returns void language sql as $$
  update players s set base_club = (
    select n.team_name from players n
    where n.card_type = 'normal' and n.team_name <> 'Free Agent' and not n.hidden
      and lower(n.display_name) = lower(s.display_name) and n.country is not distinct from s.country
      and n.birth_year = s.birth_year and n.birth_month is not distinct from s.birth_month and n.birth_day is not distinct from s.birth_day
    order by n.retired, n.id limit 1
  ) where s.card_type <> 'normal' and s.team_name = 'Free Agent' and s.birth_year is not null
$$;
select dls_fill_base_club();
