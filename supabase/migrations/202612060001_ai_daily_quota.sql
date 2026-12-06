begin;

-- Server-funded AI requests per user and Asia/Shanghai calendar day.
-- Users may read their own usage but can never write it directly; only
-- consume_ai_quota() increments the counter, so a client cannot reset it.
create table public.ai_daily_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  usage_date date not null,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

alter table public.ai_daily_usage enable row level security;

create policy ai_daily_usage_owner_read on public.ai_daily_usage
  for select to authenticated
  using (user_id = auth.uid());

revoke all on public.ai_daily_usage from anon, authenticated;
grant select on public.ai_daily_usage to authenticated;

-- Atomically reserves one request. Returns the remaining allowance after this
-- request, or -1 when the daily limit is already exhausted (nothing is counted).
create function public.consume_ai_quota(p_limit integer)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_day date := (now() at time zone 'Asia/Shanghai')::date;
  v_count integer;
begin
  if v_user is null then
    raise exception 'Authenticated AI quota is required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 0 or p_limit > 10000 then
    raise exception 'Invalid AI quota limit' using errcode = '22023';
  end if;
  if p_limit = 0 then
    return -1;
  end if;

  insert into public.ai_daily_usage as usage (user_id, usage_date, request_count)
  values (v_user, v_day, 1)
  on conflict (user_id, usage_date) do update
    set request_count = usage.request_count + 1,
        updated_at = now()
    where usage.request_count < p_limit
  returning request_count into v_count;

  if v_count is null or v_count > p_limit then
    return -1;
  end if;
  return p_limit - v_count;
end;
$$;

revoke all on function public.consume_ai_quota(integer) from public, anon;
grant execute on function public.consume_ai_quota(integer) to authenticated;

commit;
