-- Run in the SQL editor of a dedicated Supabase project.
create table public.plaza_profiles (
  id uuid primary key references auth.users(id),
  name text not null,
  role text not null check (role in ('technician','admin')),
  active boolean not null default true
);
create table public.plaza_reports (
  id uuid primary key,
  owner_id uuid not null references public.plaza_profiles(id),
  owner_name text not null,
  shift text not null check (shift in ('morning','evening')),
  inspected_at text not null,
  answers jsonb not null default '{}',
  photos jsonb not null default '{}',
  conclusion text not null default '',
  notes text not null default '',
  revision integer not null default 0,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  pdf_path text,
  mail_status text not null default 'none'
    check (mail_status in ('none','pending','sending','sent','failed')),
  mail_attempt_at timestamptz,
  mail_recipient text
);
create index plaza_reports_submission on public.plaza_reports(submitted_at desc);
create index plaza_reports_owner on public.plaza_reports(owner_id);
create table public.plaza_settings (
  id integer primary key check (id = 1),
  recipient text not null
);
insert into public.plaza_settings values (1,'maintenancesup@jvcplaza.vn');
alter table public.plaza_profiles enable row level security;
alter table public.plaza_reports enable row level security;
alter table public.plaza_settings enable row level security;
-- The authenticated application server is the only data gateway.
revoke all on public.plaza_profiles, public.plaza_reports, public.plaza_settings from anon, authenticated;
grant select, insert, update on public.plaza_profiles, public.plaza_reports, public.plaza_settings to service_role;
insert into storage.buckets (id,name,public,file_size_limit)
values ('plaza-photos','plaza-photos',false,8388608), ('plaza-pdfs','plaza-pdfs',false,52428800);
