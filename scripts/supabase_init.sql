-- =============================================================================
-- SegurOCR Venezuela — Inicialización de Base de Datos y Storage en Supabase
-- Pega y ejecuta este script en: Supabase Dashboard -> SQL Editor -> Run
-- Es idempotente: puedes ejecutarlo más de una vez sin romper nada.
-- =============================================================================

-- 1. Tabla de Asegurados (se alimenta en 1 clic al leer la Cédula o Informe)
create table if not exists public.asegurados (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid references auth.users(id) default auth.uid(),
  cedula_rif text not null,
  nombre_completo text not null,
  fecha_nacimiento text,
  aseguradora_habitual text default 'Por asignar',
  ramo_principal text default 'Salud / HCM',
  antiguedad text,
  procedencia_otra_cia text,
  planilla_emision_ref text,
  poliza_emitida_ref text,
  exclusiones_json jsonb default '[]'::jsonb,
  telefono text,
  correo text,
  dependientes_json jsonb default '[]'::jsonb,
  notas text,
  created_at timestamptz not null default now()
);

-- 1b. Tabla de Pólizas (1 Asegurado -> N Pólizas)
create table if not exists public.polizas (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid references auth.users(id) default auth.uid(),
  asegurado_id uuid not null references public.asegurados(id) on delete cascade,
  aseguradora text not null,
  ramo text not null default 'Salud / HCM',
  numero_poliza text,
  suma_asegurada_usd numeric(14, 2),
  deducible_usd numeric(14, 2),
  frecuencia_pago text default 'Anual',
  fecha_inicio text,
  fecha_renovacion text,
  estatus text not null default 'Vigente',
  antiguedad text,
  procedencia_otra_cia text,
  cuadro_poliza_path text,
  exclusiones_json jsonb default '[]'::jsonb,
  notas text,
  created_at timestamptz not null default now()
);

-- 2. Tabla de Casos / Expedientes
create table if not exists public.casos (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid references auth.users(id) default auth.uid(),
  asegurado_id uuid references public.asegurados(id) on delete set null,
  paciente_nombre text not null,
  cedula_rif text not null,
  titular_nombre text,
  titular_cedula text,
  ramo text not null default 'Salud / HCM',
  aseguradora text not null default 'Por asignar',
  fecha_evento text,
  centro_o_medico text,
  diagnostico_motivo text,
  tasa_bcv numeric(12, 4) not null default 64.50,
  estatus text not null default 'En Revisión',
  ticket_number text,
  excepcion_preoperatoria boolean not null default false,
  tipo_tramite text default 'Reembolso',
  cartas_avales_json jsonb default '[]'::jsonb,
  poliza_id uuid references public.polizas(id) on delete set null,
  monto_aprobado_usd numeric(14, 2),
  created_at timestamptz not null default now()
);

-- 3. Tabla de Documentos Leídos por OCR
create table if not exists public.documentos (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid references auth.users(id) default auth.uid(),
  caso_id uuid not null references public.casos(id) on delete cascade,
  nombre_archivo text not null,
  storage_path text,
  tipo_documento text not null,
  fecha_documento text,
  proveedor_emisor text,
  persona_detectada text,
  cedula_detectada text,
  diagnostico_o_detalle text,
  texto_ocr text not null default '',
  items_json jsonb not null default '[]'::jsonb,
  monto_bs numeric(14, 2) not null default 0,
  tasa_bcv_doc numeric(12, 4),
  moneda text default 'VES',
  fiscal_json jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_asegurados_cedula on public.asegurados(cedula_rif);
create unique index if not exists uq_asegurados_cedula_broker on public.asegurados (cedula_rif, broker_id) where broker_id is not null;
create unique index if not exists uq_asegurados_cedula_anon on public.asegurados (cedula_rif) where broker_id is null;
create index if not exists idx_asegurados_broker on public.asegurados(broker_id);
create index if not exists idx_casos_cedula on public.casos(cedula_rif);
create index if not exists idx_casos_broker on public.casos(broker_id);
create index if not exists idx_casos_poliza on public.casos(poliza_id);
create index if not exists idx_polizas_asegurado on public.polizas(asegurado_id);
create index if not exists idx_polizas_broker on public.polizas(broker_id);
create index if not exists idx_documentos_caso on public.documentos(caso_id);
create index if not exists idx_documentos_broker on public.documentos(broker_id);

-- 4. RLS multi-corredor: usuarios autenticados ven solo sus registros; anon solo modo demo (broker_id is null)
alter table public.asegurados enable row level security;
alter table public.casos enable row level security;
alter table public.documentos enable row level security;
alter table public.polizas enable row level security;

drop policy if exists "mvp_asegurados_all" on public.asegurados;
drop policy if exists "broker_asegurados_auth" on public.asegurados;
drop policy if exists "demo_asegurados_anon" on public.asegurados;
create policy "broker_asegurados_auth" on public.asegurados for all to authenticated using (broker_id = (select auth.uid())) with check (broker_id = (select auth.uid()));
create policy "demo_asegurados_anon" on public.asegurados for all to anon using (broker_id is null) with check (broker_id is null);

drop policy if exists "mvp_casos_all" on public.casos;
drop policy if exists "broker_casos_auth" on public.casos;
drop policy if exists "demo_casos_anon" on public.casos;
create policy "broker_casos_auth" on public.casos for all to authenticated using (broker_id = (select auth.uid())) with check (broker_id = (select auth.uid()));
create policy "demo_casos_anon" on public.casos for all to anon using (broker_id is null) with check (broker_id is null);

drop policy if exists "mvp_documentos_all" on public.documentos;
drop policy if exists "broker_documentos_auth" on public.documentos;
drop policy if exists "demo_documentos_anon" on public.documentos;
create policy "broker_documentos_auth" on public.documentos for all to authenticated using (broker_id = (select auth.uid())) with check (broker_id = (select auth.uid()));
create policy "demo_documentos_anon" on public.documentos for all to anon using (broker_id is null) with check (broker_id is null);

drop policy if exists "broker_polizas_auth" on public.polizas;
drop policy if exists "demo_polizas_anon" on public.polizas;
create policy "broker_polizas_auth" on public.polizas for all to authenticated using (broker_id = (select auth.uid())) with check (broker_id = (select auth.uid()));
create policy "demo_polizas_anon" on public.polizas for all to anon using (broker_id is null) with check (broker_id is null);

-- 5. Bucket de Storage para fotos de WhatsApp y PDFs
insert into storage.buckets (id, name, public)
values ('documentos', 'documentos', false)
on conflict (id) do nothing;

drop policy if exists "mvp_storage_documentos_all" on storage.objects;
create policy "mvp_storage_documentos_all"
  on storage.objects for all
  to anon, authenticated
  using (bucket_id = 'documentos')
  with check (bucket_id = 'documentos');
