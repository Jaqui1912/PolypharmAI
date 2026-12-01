-- DATOS DE IDENTIDAD (RNF-010: separados de los datos de salud)
create table public.identidades (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 1 and 120),
  created_at  timestamptz not null default now()
);

-- RF-01: consentimiento expreso antes de tratar datos de salud
create table public.consentimientos (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  version      text not null,             -- versión del aviso de privacidad aceptado
  aceptado_at  timestamptz not null default now()
);

-- DATOS DE SALUD (solo se ligan por user_id, sin nombre ni correo)
-- RF-02: condiciones crónicas declaradas de forma opcional
create table public.perfil_salud (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  condiciones  text[] not null default '{}',
  updated_at   timestamptz not null default now()
);

-- Lectura temporal de una receta (entre /recetas/leer y /recetas/confirmar)
create table public.lecturas (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  imagen_path   text,                      -- ruta en Storage; se borra al confirmar (RNF-01)
  resultado     jsonb not null,            -- JSON leído y normalizado
  confirmada    boolean not null default false,
  created_at    timestamptz not null default now()
);

-- RF-08 y RF-10: botiquín base y recetas temporales
create table public.medicamentos (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  lectura_id           uuid references public.lecturas (id) on delete set null,
  tipo                 text not null check (tipo in ('base', 'temporal')),
  catalogo_id          text,              -- id del catálogo local (null si no hubo coincidencia)
  nombre_leido         text not null,     -- como venía en la receta
  denominacion_generica text,             -- RF-09
  principios_activos   text[] not null default '{}',
  concentracion        text,
  forma_farmaceutica   text,
  dosis                text,
  frecuencia           text,
  duracion             text,
  semaforo             text not null check (semaforo in ('verde', 'amarillo', 'rojo')),  -- RF-07
  verificado           boolean not null default false,                                    -- RF-07
  cantidad_inicial     numeric(10, 2) check (cantidad_inicial is null or cantidad_inicial >= 0),
  cantidad_restante    numeric(10, 2) check (cantidad_restante is null or cantidad_restante >= 0),
  unidad_inventario    text,
  dosis_por_toma       numeric(10, 2) check (dosis_por_toma is null or dosis_por_toma > 0),
  tomas_por_dia        numeric(10, 2) check (tomas_por_dia is null or tomas_por_dia >= 0),
  dias_estimados       integer check (dias_estimados is null or dias_estimados >= 0),
  activo               boolean not null default true,     -- baja lógica (RF-08)
  fecha_inicio         date not null default current_date,
  fecha_fin            date,                               -- para temporales
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index on public.medicamentos (user_id, tipo, activo);

-- RF-12: recordatorios simulados y confirmación de tomas
create table public.recordatorios (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  medicamento_id  uuid not null references public.medicamentos (id) on delete cascade,
  hora            time not null,
  dias_semana     smallint[] not null default '{1,2,3,4,5,6,7}',  -- 1 = lunes
  activo          boolean not null default true,
  created_at      timestamptz not null default now()
);

create table public.tomas (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  recordatorio_id  uuid not null references public.recordatorios (id) on delete cascade,
  tomada_at        timestamptz not null default now()
);

-- RNF-09: cada paciente solo ve y modifica sus propios registros (RLS)
do $$
declare t text;
begin
  foreach t in array array['identidades','consentimientos','perfil_salud','lecturas',
                           'medicamentos','recordatorios','tomas']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "solo_propietario" on public.%I for all
                    using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Storage: bucket privado para imágenes temporales de recetas
-- Ruta de cada archivo: <user_id>/<uuid>.<ext>
insert into storage.buckets (id, name, public)
values ('recetas', 'recetas', false)
on conflict (id) do nothing;

drop policy if exists "recetas_propietario" on storage.objects;
create policy "recetas_propietario" on storage.objects for all
  using (bucket_id = 'recetas' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'recetas' and (storage.foldername(name))[1] = auth.uid()::text);

-- Migración idempotente para bases existentes (control de inventario de pastillas)
alter table public.medicamentos
  add column if not exists cantidad_inicial numeric(10, 2),
  add column if not exists cantidad_restante numeric(10, 2),
  add column if not exists unidad_inventario text,
  add column if not exists dosis_por_toma numeric(10, 2),
  add column if not exists tomas_por_dia numeric(10, 2),
  add column if not exists dias_estimados integer;
