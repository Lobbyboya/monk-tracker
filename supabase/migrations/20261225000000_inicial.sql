-- Monk Tracker: schema, permissões e funções transacionais.
-- Os nomes de colunas espelham web/src/core/model.ts.

create schema private;
revoke all on schema private from public;

create sequence private.row_version;

/* ---------- tabelas ---------- */

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  name text not null,
  home_layout text check (home_layout in ('full', 'focus')),
  finance_budget numeric(14,2),
  imported_at jsonb not null default '{}' check (jsonb_typeof(imported_at) = 'object'),
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object')
);

create table public.habits (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  position integer not null default 0,
  name text not null,
  emoji text not null default '',
  color text not null check (color ~* '^#[0-9a-f]{6}$'),
  target integer not null check (target between 1 and 999),
  unit text not null default '',
  created date not null,
  schedule jsonb check (jsonb_typeof(schedule) = 'object' and schedule->>'type' in ('weekdays', 'weekly')),
  archived date,
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  primary key (user_id, id)
);

create table public.habit_logs (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  habit_id text not null,
  day date not null,
  n integer not null check (n between 0 and 999),
  g integer not null check (g between 1 and 999),
  primary key (user_id, habit_id, day),
  foreign key (user_id, habit_id) references public.habits (user_id, id) on delete cascade
);

create table public.moods (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null,
  v integer not null check (v between 0 and 100),
  note text not null default '',
  primary key (user_id, day)
);

create table public.tasks (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  position integer not null default 0,
  title text not null,
  date date not null,
  priority text not null check (priority in ('Alta', 'Média', 'Baixa')),
  done boolean not null default false,
  repeat text check (repeat in ('daily', 'weekdays', 'weekly', 'monthly')),
  repeat_day integer check (repeat_day between 1 and 31),
  -- Sem FK de propósito: continua preenchido se a sucessora for excluída, para ela não ser recriada.
  next_id text check (next_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  primary key (user_id, id)
);

create table public.events (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  position integer not null default 0,
  title text not null,
  date date not null,
  start text not null check (start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  "end" text not null check ("end" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  color text not null check (color in ('blue', 'purple', 'green', 'orange', 'pink')),
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  primary key (user_id, id)
);

create table public.finance_categories (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  position integer not null default 0,
  name text not null,
  color text not null check (color ~* '^#[0-9a-f]{6}$'),
  stripe text not null check (stripe ~* '^#[0-9a-f]{6}$'),
  dot text not null check (dot ~* '^#[0-9a-f]{6}$'),
  budget numeric(14,2) not null default 0,
  light boolean not null default false,
  system boolean generated always as (id in ('fixed', 'market', 'health', 'other')) stored,
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  primary key (user_id, id)
);

create table public.finance_monthly_budgets (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount numeric(14,2) not null,
  primary key (user_id, month)
);

create table public.expenses (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  position integer not null default 0,
  title text not null,
  amount numeric(14,2) not null,
  category_id text not null,
  expense_date date not null,
  payment text,
  note text,
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  primary key (user_id, id),
  foreign key (user_id, category_id) references public.finance_categories (user_id, id)
);
create index expenses_category on public.expenses (user_id, category_id);

create table public.goals (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  position integer not null default 0,
  title text not null,
  category text not null,
  current integer not null check (current >= 0),
  total integer not null check (total >= 0),
  deadline date not null,
  next_action text,
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  primary key (user_id, id)
);

create table public.media (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  position integer not null default 0,
  kind text not null check (kind in ('book', 'series', 'film')),
  title text not null,
  creator text,
  info text,
  current integer not null check (current >= 0),
  total integer not null check (total >= 0),
  minutes integer check (minutes >= 0),
  complete boolean,
  remote text check (remote ~ '^(goodreads:[1-9][0-9]{0,18}|trakt:(film|series):[1-9][0-9]{0,18})$'),
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  primary key (user_id, id),
  unique (user_id, remote)
);

create table public.entries (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  position integer not null default 0,
  area text not null check (area in ('journal', 'fitness', 'food', 'house', 'study', 'career')),
  title text not null,
  day date not null,
  quantity integer not null default 0 check (quantity >= 0),
  notes text not null default '',
  done boolean,
  extra jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  primary key (user_id, id)
);

create table public.wellness (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null,
  steps integer not null check (steps between 0 and 999999),
  sleep numeric(4,2) not null check (sleep between 0 and 24),
  primary key (user_id, day)
);

/* ---------- versão, RLS e permissões ---------- */

-- A versão vem sempre do banco; o cliente não consegue escolher nem repetir uma.
create function private.stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.version := nextval('private.row_version');
  new.created_at := case when tg_op = 'UPDATE' then old.created_at else now() end;
  return new;
end $$;
revoke all on function private.stamp() from public;

do $$
declare
  t text;
  cols text;
begin
  foreach t in array array['profiles', 'habits', 'habit_logs', 'moods', 'tasks', 'events', 'finance_categories',
    'finance_monthly_budgets', 'expenses', 'goals', 'media', 'entries', 'wellness'] loop
    -- Chaves e colunas controladas pelo banco ficam fora do UPDATE.
    select string_agg(quote_ident(column_name), ', ') into cols
      from information_schema.columns
      where table_schema = 'public' and table_name = t and is_generated = 'NEVER'
        and column_name not in ('user_id', 'id')
        and not (t in ('habit_logs', 'moods', 'wellness') and column_name in ('habit_id', 'day'))
        and not (t = 'finance_monthly_budgets' and column_name = 'month');
    execute format('alter table public.%I add version bigint not null default 0, add created_at timestamptz not null default now()', t);
    execute format('create trigger stamp before insert or update on public.%I for each row execute function private.stamp()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, delete, update (%s) on public.%I to authenticated', cols, t);
  end loop;
end $$;

revoke delete on public.profiles from authenticated;
create policy keep_system on public.finance_categories as restrictive for delete to authenticated using (not system);

/* ---------- funções ----------
   Rodam com as permissões de quem chama, então a RLS vale dentro delas.
   PT409 vira HTTP 409 no PostgREST: o registro mudou em outra aba ou aparelho. */

create function public.get_profile() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(x) - 'user_id' from public.profiles x where user_id = auth.uid()),
    'habits', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by position, id) from public.habits x where user_id = auth.uid()), '[]'),
    'habit_logs', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by habit_id, day) from public.habit_logs x where user_id = auth.uid()), '[]'),
    'moods', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by day) from public.moods x where user_id = auth.uid()), '[]'),
    'tasks', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by position, id) from public.tasks x where user_id = auth.uid()), '[]'),
    'events', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by position, id) from public.events x where user_id = auth.uid()), '[]'),
    'finance_categories', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by position, id) from public.finance_categories x where user_id = auth.uid()), '[]'),
    'finance_monthly_budgets', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by month) from public.finance_monthly_budgets x where user_id = auth.uid()), '[]'),
    'expenses', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by position, id) from public.expenses x where user_id = auth.uid()), '[]'),
    'goals', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by position, id) from public.goals x where user_id = auth.uid()), '[]'),
    'media', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by position, id) from public.media x where user_id = auth.uid()), '[]'),
    'entries', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by position, id) from public.entries x where user_id = auth.uid()), '[]'),
    'wellness', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by day) from public.wellness x where user_id = auth.uid()), '[]')
  )
$$;

-- p_replace = false: só acrescenta o que falta; nunca sobrescreve (importar de novo não duplica nem desfaz edições).
-- p_replace = true: apaga os dados atuais e restaura o arquivo.
create function public.import_profile(p jsonb, p_replace boolean default false) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  t text;
  cols text;
  sets text;
begin
  if jsonb_typeof(p->'profile') is distinct from 'object' then
    raise exception 'Perfil incompleto.' using errcode = '22023';
  end if;
  if p_replace then
    foreach t in array array['habits', 'moods', 'tasks', 'events', 'expenses', 'finance_categories',
      'finance_monthly_budgets', 'goals', 'media', 'entries', 'wellness'] loop
      execute format('delete from public.%I where user_id = auth.uid()', t);
    end loop;
  end if;
  foreach t in array array['profiles', 'habits', 'habit_logs', 'moods', 'tasks', 'events', 'finance_categories',
    'finance_monthly_budgets', 'expenses', 'goals', 'media', 'entries', 'wellness'] loop
    select string_agg(quote_ident(attname), ', ' order by attnum),
        string_agg(format('%1$I = excluded.%1$I', attname), ', ' order by attnum) filter (where attname <> 'id')
      into cols, sets
      from pg_catalog.pg_attribute
      where attrelid = ('public.' || t)::regclass and attnum > 0 and not attisdropped and attgenerated = ''
        and attname not in ('user_id', 'version', 'created_at');
    execute format('insert into public.%1$I (user_id, %2$s) select auth.uid(), %2$s from jsonb_populate_recordset(null::public.%1$I, $1) on conflict %3$s',
      t, cols, case
        -- A linha do perfil e as categorias do sistema não podem ser apagadas acima.
        when p_replace and t = 'profiles' then '(user_id) do update set ' || sets
        when p_replace and t = 'finance_categories' then '(user_id, id) do update set ' || sets
        else 'do nothing' end)
      using case when t = 'profiles' then jsonb_build_array(p->'profile') else coalesce(p->t, '[]') end;
  end loop;
end $$;

-- p_next = {id, date, repeat_day}: próxima ocorrência calculada no cliente, que conhece o fuso.
create function public.complete_task(p_id text, p_version bigint, p_next jsonb default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  task public.tasks;
  successor public.tasks;
begin
  select * into task from public.tasks where user_id = auth.uid() and id = p_id for update;
  if not found then raise exception 'Tarefa alterada em outro lugar.' using errcode = 'PT409'; end if;
  if task.version <> p_version then
    -- Repetição do mesmo pedido depois de uma queda de conexão.
    if not (task.done and task.next_id = p_next->>'id') then
      raise exception 'Tarefa alterada em outro lugar.' using errcode = 'PT409';
    end if;
    select * into successor from public.tasks where user_id = auth.uid() and id = task.next_id;
  elsif p_next is not null and task.repeat is not null and task.next_id is null and not task.done then
    insert into public.tasks (user_id, id, position, title, date, priority, repeat, repeat_day)
      values (auth.uid(), p_next->>'id', (select max(position) + 1 from public.tasks where user_id = auth.uid()),
        task.title, (p_next->>'date')::date, task.priority, task.repeat, (p_next->>'repeat_day')::integer)
      returning * into successor;
    update public.tasks set done = true, next_id = successor.id where user_id = auth.uid() and id = p_id returning * into task;
  else
    update public.tasks set done = true where user_id = auth.uid() and id = p_id returning * into task;
  end if;
  return jsonb_build_object('task', to_jsonb(task) - 'user_id',
    'next', case when successor.id is not null then to_jsonb(successor) - 'user_id' end);
end $$;

-- Desfaz complete_task. p_next_version só é informada quando a conclusão criou uma sucessora.
create function public.undo_complete_task(p_id text, p_version bigint, p_next_version bigint default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  task public.tasks;
begin
  select * into task from public.tasks where user_id = auth.uid() and id = p_id and version = p_version for update;
  if not found then raise exception 'Tarefa alterada em outro lugar.' using errcode = 'PT409'; end if;
  if p_next_version is not null then
    delete from public.tasks where user_id = auth.uid() and id = task.next_id and version = p_next_version;
    if not found then raise exception 'A próxima ocorrência já foi alterada.' using errcode = 'PT409'; end if;
  end if;
  update public.tasks set done = false, next_id = case when p_next_version is null then next_id end
    where user_id = auth.uid() and id = p_id returning * into task;
  return to_jsonb(task) - 'user_id';
end $$;

-- p_moves = [{id, version, date}]. Serve para mover as atrasadas e para desfazer.
create function public.move_tasks(p_moves jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  moved jsonb;
begin
  perform 1 from public.tasks where user_id = auth.uid() and id in (select m->>'id' from jsonb_array_elements(p_moves) m) order by id for update;
  with changed as (
    update public.tasks t set date = m.date
      from jsonb_to_recordset(p_moves) as m(id text, version bigint, date date)
      where t.user_id = auth.uid() and t.id = m.id and t.version = m.version
      returning t.*
  ) select coalesce(jsonb_agg(to_jsonb(changed) - 'user_id'), '[]') into moved from changed;
  if jsonb_array_length(moved) <> jsonb_array_length(p_moves) then
    raise exception 'Uma das tarefas foi alterada em outro lugar.' using errcode = 'PT409';
  end if;
  return moved;
end $$;

-- Devolve o necessário para restore_category: a categoria e os gastos movidos para "other".
create function public.delete_category(p_id text, p_version bigint) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  category public.finance_categories;
  moved jsonb;
begin
  select * into category from public.finance_categories where user_id = auth.uid() and id = p_id and version = p_version for update;
  if not found then raise exception 'Categoria alterada em outro lugar.' using errcode = 'PT409'; end if;
  if category.system then raise exception 'Categorias do sistema não podem ser excluídas.' using errcode = '42501'; end if;
  with changed as (
    update public.expenses set category_id = 'other' where user_id = auth.uid() and category_id = p_id returning id, version
  ) select coalesce(jsonb_agg(to_jsonb(changed)), '[]') into moved from changed;
  delete from public.finance_categories where user_id = auth.uid() and id = p_id;
  return jsonb_build_object('category', to_jsonb(category) - 'user_id', 'expenses', moved);
end $$;

create function public.restore_category(p_category jsonb, p_expenses jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  category public.finance_categories := jsonb_populate_record(null::public.finance_categories, p_category);
  changed integer;
begin
  insert into public.finance_categories (user_id, id, position, name, color, stripe, dot, budget, light, extra)
    values (auth.uid(), category.id, category.position, category.name, category.color, category.stripe, category.dot,
      category.budget, category.light, category.extra);
  update public.expenses e set category_id = category.id
    from jsonb_to_recordset(p_expenses) as m(id text, version bigint)
    where e.user_id = auth.uid() and e.id = m.id and e.version = m.version;
  get diagnostics changed = row_count;
  if changed <> jsonb_array_length(p_expenses) then
    raise exception 'Um dos gastos foi alterado em outro lugar.' using errcode = 'PT409';
  end if;
end $$;

-- p_ids: a lista inteira na nova ordem.
create function public.reorder(p_table text, p_ids text[]) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  same boolean;
begin
  if p_table is null or p_table not in ('habits', 'finance_categories', 'goals', 'media') then
    raise exception 'Lista desconhecida.' using errcode = '22023';
  end if;
  execute format('select coalesce(array_agg(id order by id), ''{}'') = (select coalesce(array_agg(i order by i), ''{}'') from unnest($1) i)
    from (select id from public.%I where user_id = auth.uid() for update) x', p_table) into same using p_ids;
  if not same then raise exception 'A lista mudou em outro lugar.' using errcode = 'PT409'; end if;
  execute format('update public.%I t set position = o.n - 1 from unnest($1) with ordinality o(id, n)
    where t.user_id = auth.uid() and t.id = o.id and t.position <> o.n - 1', p_table) using p_ids;
end $$;

do $$
declare
  f regprocedure;
begin
  foreach f in array array['public.get_profile()', 'public.import_profile(jsonb, boolean)', 'public.complete_task(text, bigint, jsonb)',
    'public.undo_complete_task(text, bigint, bigint)', 'public.move_tasks(jsonb)', 'public.delete_category(text, bigint)',
    'public.restore_category(jsonb, jsonb)', 'public.reorder(text, text[])']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
