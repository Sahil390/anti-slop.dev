-- AntiSlop.dev Audit Dashboard & Auth Schema
-- Run this migration in your Supabase SQL Editor (Dashboard -> SQL Editor -> New query)

create extension if not exists pgcrypto;

-- 1. Projects (repositories / workspaces monitored by CLI and VS Code)
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  repo_slug text,
  default_branch text not null default 'main',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_user_name_unique unique (user_id, name)
);

-- 2. API Tokens (hashed CLI & VS Code sync tokens)
create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  name text not null default 'Default Sync Token',
  token_prefix text not null,
  token_hash text not null unique,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Scan Runs (each CLI scan or VS Code workspace/file sync)
create table if not exists public.scan_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  source text not null check (source in ('cli', 'vscode', 'manual')),
  branch text not null default 'main',
  commit_sha text,
  total_files integer not null default 0 check (total_files >= 0),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  vibe_score numeric(5,4) check (vibe_score is null or (vibe_score >= 0 and vibe_score <= 1)),
  issue_count integer not null default 0 check (issue_count >= 0),
  error_count integer not null default 0 check (error_count >= 0),
  warning_count integer not null default 0 check (warning_count >= 0),
  info_count integer not null default 0 check (info_count >= 0),
  status text not null default 'passed' check (status in ('passed', 'warning', 'failed')),
  raw_report text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 4. Scan Issues (individual changes/patterns flagged for auditing)
create table if not exists public.scan_issues (
  id uuid primary key default gen_random_uuid(),
  scan_run_id uuid not null references public.scan_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  source text not null check (source in ('cli', 'vscode', 'manual')),
  rule_id text not null,
  category text not null default 'artifact',
  severity text not null default 'warning' check (
    severity in ('critical', 'error', 'high', 'warning', 'medium', 'low', 'info', 'hint')
  ),
  file_path text not null,
  line_start integer not null default 1 check (line_start >= 1),
  line_end integer check (line_end is null or line_end >= 1),
  column_start integer check (column_start is null or column_start >= 0),
  message text not null,
  explanation text,
  code_snippet text,
  remediation_suggestion text,
  audit_status text not null default 'open' check (
    audit_status in ('open', 'acknowledged', 'fixed', 'false_positive', 'ignored')
  ),
  audit_note text,
  audited_by uuid references auth.users(id) on delete set null,
  audited_at timestamptz,
  created_at timestamptz not null default now()
);

-- 5. Audit Events (immutable history of every audit decision)
create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.scan_issues(id) on delete cascade,
  scan_run_id uuid not null references public.scan_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  from_status text not null check (
    from_status in ('open', 'acknowledged', 'fixed', 'false_positive', 'ignored')
  ),
  to_status text not null check (
    to_status in ('open', 'acknowledged', 'fixed', 'false_positive', 'ignored')
  ),
  note text,
  created_at timestamptz not null default now()
);

-- Indexes for dashboard filters and fast lookups
create index if not exists idx_projects_user on public.projects (user_id, created_at desc);
create index if not exists idx_api_tokens_user on public.api_tokens (user_id, created_at desc);
create index if not exists idx_api_tokens_hash on public.api_tokens (token_hash) where revoked_at is null;
create index if not exists idx_scan_runs_user_created on public.scan_runs (user_id, created_at desc);
create index if not exists idx_scan_runs_project on public.scan_runs (project_id, created_at desc);
create index if not exists idx_scan_issues_run on public.scan_issues (scan_run_id);
create index if not exists idx_scan_issues_user_status on public.scan_issues (user_id, audit_status, created_at desc);
create index if not exists idx_scan_issues_project on public.scan_issues (project_id);
create index if not exists idx_audit_events_user_created on public.audit_events (user_id, created_at desc);
create index if not exists idx_audit_events_issue on public.audit_events (issue_id, created_at desc);

-- Updated_at trigger for projects (hardened search_path)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_projects_updated_at on public.projects;
create trigger trg_projects_updated_at
before update on public.projects
for each row execute function public.set_updated_at();

-- Enable Row Level Security across all tables
alter table public.projects enable row level security;
alter table public.api_tokens enable row level security;
alter table public.scan_runs enable row level security;
alter table public.scan_issues enable row level security;
alter table public.audit_events enable row level security;

-- Projects RLS
drop policy if exists "projects_owner_all" on public.projects;
create policy "projects_owner_all" on public.projects
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- API Tokens RLS: restrict cross-tenant project_id and disallow un-revoking tokens
drop policy if exists "api_tokens_owner_all" on public.api_tokens;
drop policy if exists "api_tokens_owner_select" on public.api_tokens;
drop policy if exists "api_tokens_owner_insert" on public.api_tokens;
drop policy if exists "api_tokens_owner_update" on public.api_tokens;
drop policy if exists "api_tokens_owner_delete" on public.api_tokens;

create policy "api_tokens_owner_select" on public.api_tokens
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "api_tokens_owner_insert" on public.api_tokens
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and (
      project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = project_id and p.user_id = auth.uid()
      )
    )
  );

create policy "api_tokens_owner_update" on public.api_tokens
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and revoked_at is not null
  );

create policy "api_tokens_owner_delete" on public.api_tokens
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Scan Runs RLS: enforce project ownership
drop policy if exists "scan_runs_owner_all" on public.scan_runs;
create policy "scan_runs_owner_all" on public.scan_runs
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (
      project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = project_id and p.user_id = auth.uid()
      )
    )
  );

-- Scan Issues RLS: enforce run & project ownership
drop policy if exists "scan_issues_owner_all" on public.scan_issues;
create policy "scan_issues_owner_all" on public.scan_issues
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.scan_runs r
      where r.id = scan_run_id and r.user_id = auth.uid()
    )
    and (
      project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = project_id and p.user_id = auth.uid()
      )
    )
    and (audited_by is null or audited_by = auth.uid())
  );

-- Audit Events RLS: strictly immutable (SELECT + INSERT only, never UPDATE/DELETE)
drop policy if exists "audit_events_owner_all" on public.audit_events;
drop policy if exists "audit_events_owner_select" on public.audit_events;
drop policy if exists "audit_events_owner_insert" on public.audit_events;

create policy "audit_events_owner_select" on public.audit_events
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "audit_events_owner_insert" on public.audit_events
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.scan_issues i
      where i.id = issue_id and i.user_id = auth.uid()
    )
    and exists (
      select 1 from public.scan_runs r
      where r.id = scan_run_id and r.user_id = auth.uid()
    )
  );
