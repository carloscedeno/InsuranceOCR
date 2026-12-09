-- =============================================================================
-- SegurOCR Venezuela — Inicialización de Base de Datos y Storage en Supabase
-- Pega y ejecuta este script en: Supabase Dashboard -> SQL Editor -> Run
-- Es idempotente: puedes ejecutarlo más de una vez sin romper nada.
-- =============================================================================

-- 1. Tabla de Asegurados (se alimenta en 1 clic al leer la Cédula o Informe)
create table if not exists public.asegurados (
  id uuid primary key default gen_random_uuid(),
  cedula_rif text not null unique,
  nombre_completo text not null,
  fecha_nacimiento text,
  aseguradora_habitual text default 'Por asignar',
  ramo_principal text default 'Salud / HCM',
  antiguedad text,
  procedencia_otra_cia text,
  planilla_emision_ref text,
  poliza_emitida_ref text,
  exclusiones_json jsonb default '[]'::jsonb,
  notas text,
  created_at timestamptz not null default now()
);

-- 2. Tabla de Casos / Expedientes
create table if not exists public.casos (
  id uuid primary key default gen_random_uuid(),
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
  created_at timestamptz not null default now()
);

-- 3. Tabla de Documentos Leídos por OCR
create table if not exists public.documentos (
  id uuid primary key default gen_random_uuid(),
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
create index if not exists idx_casos_cedula on public.casos(cedula_rif);
create index if not exists idx_documentos_caso on public.documentos(caso_id);

-- 4. RLS abierto para etapa de pruebas MVP con Publishable Key
-- (En producción multi-corredor se restringirá por auth.uid() = broker_id)
alter table public.asegurados enable row level security;
alter table public.casos enable row level security;
alter table public.documentos enable row level security;

drop policy if exists "mvp_asegurados_all" on public.asegurados;
create policy "mvp_asegurados_all" on public.asegurados for all to anon, authenticated using (true) with check (true);

drop policy if exists "mvp_casos_all" on public.casos;
create policy "mvp_casos_all" on public.casos for all to anon, authenticated using (true) with check (true);

drop policy if exists "mvp_documentos_all" on public.documentos;
create policy "mvp_documentos_all" on public.documentos for all to anon, authenticated using (true) with check (true);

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
