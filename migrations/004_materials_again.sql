-- The private materials page came back in December 2026 as "Reference materials". 003 dropped its tables, so this
-- creates them again with the same shape as 002. Files (a video, slide images) are uploaded with the edit passcode and
-- returned by the API only to requests carrying that passcode. They live here and nowhere else: never in the repository,
-- the page bundle or the offline copy. Unlike the change log (rule 21), these rows can be deleted.

create table if not exists materials (
  id           bigserial primary key,
  name         text        not null,              -- stable key, e.g. 'overview-video' or 'deck/03'
  title        text        not null default '',
  content_type text        not null,
  bytes        integer     not null check (bytes > 0),
  chunks       integer     not null check (chunks > 0),
  sort         integer     not null default 0,
  meta         text        not null default '{}', -- small JSON for the viewer (e.g. video chapters)
  uploaded_at  timestamptz not null default now(),
  uploaded_by  text        not null default ''
);

create table if not exists material_chunks (
  material_id bigint  not null references materials (id) on delete cascade,
  idx         integer not null check (idx >= 0),
  data        text    not null, -- base64
  primary key (material_id, idx)
);

create index if not exists materials_name_idx on materials (name, id desc);
