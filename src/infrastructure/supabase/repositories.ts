import type {
  CartaAvalTarget,
  CaseRecord,
  CaseStatus,
  DependentItem,
  ExclusionItem,
  ExtractedDocument,
  InsuredRecord,
  PolicyRecord,
  PolicyStatus,
  RamoType,
} from '../../shared/schemas';
import { normalizeCedulaRif } from '../../core/venezuela-helpers';
import { getSupabaseClient } from './client';

export interface SupabaseSyncStatus {
  connected: boolean;
  schemaReady: boolean;
  errorHint?: string;
}

interface DbInsuredRow {
  id: string;
  cedula_rif: string;
  nombre_completo: string;
  fecha_nacimiento: string | null;
  aseguradora_habitual: string | null;
  ramo_principal: string | null;
  antiguedad: string | null;
  procedencia_otra_cia: string | null;
  planilla_emision_ref: string | null;
  poliza_emitida_ref: string | null;
  exclusiones_json: ExclusionItem[] | null;
  telefono: string | null;
  correo: string | null;
  dependientes_json: DependentItem[] | null;
  notas: string | null;
  created_at: string;
}

interface DbPolicyRow {
  id: string;
  asegurado_id: string;
  aseguradora: string;
  ramo: string | null;
  numero_poliza: string | null;
  suma_asegurada_usd: number | string | null;
  deducible_usd: number | string | null;
  frecuencia_pago: string | null;
  fecha_inicio: string | null;
  fecha_renovacion: string | null;
  estatus: string | null;
  antiguedad: string | null;
  procedencia_otra_cia: string | null;
  cuadro_poliza_path: string | null;
  exclusiones_json: ExclusionItem[] | null;
  notas: string | null;
  created_at: string;
}

interface DbDocRow {
  id: string;
  nombre_archivo: string;
  storage_path: string | null;
  tipo_documento: ExtractedDocument['category'];
  fecha_documento: string | null;
  proveedor_emisor: string | null;
  persona_detectada: string | null;
  cedula_detectada: string | null;
  diagnostico_o_detalle: string | null;
  texto_ocr: string | null;
  items_json: ExtractedDocument['items'] | null;
  monto_bs: number | string | null;
  tasa_bcv_doc: number | string | null;
  moneda: 'VES' | 'USD' | null;
  fiscal_json: Record<string, unknown> | null;
}

interface DbCaseRow {
  id: string;
  asegurado_id: string | null;
  paciente_nombre: string;
  cedula_rif: string;
  titular_nombre: string | null;
  titular_cedula: string | null;
  ramo: RamoType;
  aseguradora: string;
  fecha_evento: string | null;
  centro_o_medico: string | null;
  diagnostico_motivo: string | null;
  tasa_bcv: number | string;
  estatus: CaseStatus;
  ticket_number: string | null;
  excepcion_preoperatoria: boolean | null;
  tipo_tramite: 'Reembolso' | 'Carta Aval' | null;
  cartas_avales_json: CartaAvalTarget[] | null;
  poliza_id: string | null;
  monto_aprobado_usd: number | string | null;
  created_at: string;
  documentos?: DbDocRow[];
}

export async function checkSupabaseHealth(): Promise<SupabaseSyncStatus> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      connected: false,
      schemaReady: false,
      errorHint: 'Faltan VITE_SUPABASE_URL o VITE_SUPABASE_PUBLISHABLE_KEY en .env',
    };
  }

  const { error } = await supabase.from('asegurados').select('id').limit(1);
  if (error) {
    return {
      connected: true,
      schemaReady: false,
      errorHint:
        'Conectado a Supabase, pero faltan las tablas. Ejecuta scripts/supabase_init.sql en el SQL Editor.',
    };
  }

  return { connected: true, schemaReady: true };
}

function mapDbInsuredRow(row: DbInsuredRow): InsuredRecord {
  return {
    id: row.id,
    cedulaRif: row.cedula_rif,
    fullName: row.nombre_completo,
    birthDate: row.fecha_nacimiento ?? undefined,
    phone: row.telefono ?? undefined,
    email: row.correo ?? undefined,
    defaultInsurer: row.aseguradora_habitual ?? 'Por asignar',
    primaryRamo: (row.ramo_principal as RamoType) ?? 'Salud / HCM',
    seniority: row.antiguedad ?? undefined,
    previousInsurer: row.procedencia_otra_cia ?? undefined,
    emissionFormRef: row.planilla_emision_ref ?? undefined,
    issuedPolicyRef: row.poliza_emitida_ref ?? undefined,
    exclusions: Array.isArray(row.exclusiones_json) ? row.exclusiones_json : [],
    dependents: Array.isArray(row.dependientes_json) ? row.dependientes_json : [],
    notes: row.notas ?? undefined,
    createdAt: row.created_at,
  };
}

function mapDbPolicyRow(row: DbPolicyRow): PolicyRecord {
  return {
    id: row.id,
    insuredId: row.asegurado_id,
    insurer: row.aseguradora,
    ramo: (row.ramo as RamoType) ?? 'Salud / HCM',
    policyNumber: row.numero_poliza ?? undefined,
    insuredSumUsd: row.suma_asegurada_usd != null ? Number(row.suma_asegurada_usd) : undefined,
    deductibleUsd: row.deducible_usd != null ? Number(row.deducible_usd) : undefined,
    paymentFrequency:
      (row.frecuencia_pago as PolicyRecord['paymentFrequency']) ?? 'Anual',
    startDate: row.fecha_inicio ?? undefined,
    renewalDate: row.fecha_renovacion ?? undefined,
    status: (row.estatus as PolicyStatus) ?? 'Vigente',
    seniority: row.antiguedad ?? undefined,
    previousInsurer: row.procedencia_otra_cia ?? undefined,
    policySchedulePath: row.cuadro_poliza_path ?? undefined,
    exclusions: Array.isArray(row.exclusiones_json) ? row.exclusiones_json : [],
    notes: row.notas ?? undefined,
    createdAt: row.created_at,
  };
}

export async function listPoliciesFromSupabase(): Promise<PolicyRecord[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('polizas')
    .select('*')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return (data as DbPolicyRow[]).map(mapDbPolicyRow);
}

export async function savePolicyToSupabase(policy: PolicyRecord): Promise<PolicyRecord | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('polizas')
    .upsert({
      id: policy.id,
      asegurado_id: policy.insuredId,
      aseguradora: policy.insurer.trim() || 'Por asignar',
      ramo: policy.ramo,
      numero_poliza: policy.policyNumber ?? null,
      suma_asegurada_usd: policy.insuredSumUsd ?? null,
      deducible_usd: policy.deductibleUsd ?? null,
      frecuencia_pago: policy.paymentFrequency ?? 'Anual',
      fecha_inicio: policy.startDate ?? null,
      fecha_renovacion: policy.renewalDate ?? null,
      estatus: policy.status,
      antiguedad: policy.seniority ?? null,
      procedencia_otra_cia: policy.previousInsurer ?? null,
      cuadro_poliza_path: policy.policySchedulePath ?? null,
      exclusiones_json: policy.exclusions ?? [],
      notas: policy.notes ?? null,
    })
    .select('*')
    .single();
  if (error || !data) return null;
  return mapDbPolicyRow(data as DbPolicyRow);
}

export async function deletePolicyFromSupabase(policyId: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  const { error } = await supabase.from('polizas').delete().eq('id', policyId);
  return !error;
}

export async function listInsuredFromSupabase(): Promise<InsuredRecord[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('asegurados')
    .select('*')
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  return (data as DbInsuredRow[]).map(mapDbInsuredRow);
}

export async function registerOrUpdateInsured(input: {
  cedulaRif: string;
  fullName: string;
  birthDate?: string;
  defaultInsurer: string;
  primaryRamo: RamoType;
  seniority?: string;
  previousInsurer?: string;
  emissionFormRef?: string;
  issuedPolicyRef?: string;
  exclusions?: ExclusionItem[];
  phone?: string;
  email?: string;
  dependents?: DependentItem[];
  notes?: string;
}): Promise<InsuredRecord | null> {
  const supabase = getSupabaseClient();
  const normalized = normalizeCedulaRif(input.cedulaRif) || input.cedulaRif.trim();
  if (!supabase || !normalized) return null;

  const payload: Record<string, unknown> = {
    cedula_rif: normalized,
    nombre_completo: input.fullName.trim(),
    fecha_nacimiento: input.birthDate ?? null,
    aseguradora_habitual: input.defaultInsurer.trim() || 'Por asignar',
    ramo_principal: input.primaryRamo,
  };
  if (input.seniority !== undefined) payload.antiguedad = input.seniority || null;
  if (input.previousInsurer !== undefined) payload.procedencia_otra_cia = input.previousInsurer || null;
  if (input.emissionFormRef !== undefined) payload.planilla_emision_ref = input.emissionFormRef || null;
  if (input.issuedPolicyRef !== undefined) payload.poliza_emitida_ref = input.issuedPolicyRef || null;
  if (input.exclusions !== undefined) payload.exclusiones_json = input.exclusions;
  if (input.phone !== undefined) payload.telefono = input.phone || null;
  if (input.email !== undefined) payload.correo = input.email || null;
  if (input.dependents !== undefined) payload.dependientes_json = input.dependents;
  if (input.notes !== undefined) payload.notas = input.notes || null;

  const { data: existing } = await supabase
    .from('asegurados')
    .select('id')
    .eq('cedula_rif', normalized)
    .maybeSingle();

  const query = existing
    ? supabase.from('asegurados').update(payload).eq('id', existing.id).select('*').single()
    : supabase.from('asegurados').insert(payload).select('*').single();

  const { data, error } = await query;

  if (error || !data) return null;
  return mapDbInsuredRow(data as DbInsuredRow);
}

export async function uploadFileToSupabaseStorage(
  file: File,
  caseId: string,
): Promise<string | undefined> {
  const supabase = getSupabaseClient();
  if (!supabase) return undefined;

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${caseId}/${Date.now()}_${safeName}`;
  const { error } = await supabase.storage.from('documentos').upload(path, file, {
    upsert: true,
    contentType: file.type || 'application/octet-stream',
  });

  if (error) return undefined;
  return path;
}

export async function saveCaseToSupabase(caseRecord: CaseRecord): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { error: caseErr } = await supabase.from('casos').upsert({
    id: caseRecord.id,
    asegurado_id: caseRecord.insuredId ?? null,
    poliza_id: caseRecord.policyId ?? null,
    paciente_nombre: caseRecord.patientName,
    cedula_rif: caseRecord.cedulaRif,
    titular_nombre: caseRecord.titularName ?? null,
    titular_cedula: caseRecord.titularCedula ?? null,
    ramo: caseRecord.ramo,
    aseguradora: caseRecord.insurer,
    fecha_evento: caseRecord.eventDate,
    centro_o_medico: caseRecord.centerOrDoctor,
    diagnostico_motivo: caseRecord.diagnosisOrReason,
    tasa_bcv: caseRecord.bcvRate,
    estatus: caseRecord.status,
    ticket_number: caseRecord.ticketNumber ?? null,
    excepcion_preoperatoria: Boolean(caseRecord.preoperativeException),
    tipo_tramite: caseRecord.caseType ?? 'Reembolso',
    cartas_avales_json: caseRecord.cartaAvalTargets ?? [],
    monto_aprobado_usd: caseRecord.approvedUsd ?? null,
  });

  if (caseErr) return false;

  if (caseRecord.documents.length > 0) {
    const docRows = caseRecord.documents.map((doc) => ({
      id: doc.id,
      caso_id: caseRecord.id,
      nombre_archivo: doc.filename,
      storage_path: doc.storagePath ?? null,
      tipo_documento: doc.category,
      fecha_documento: doc.date,
      proveedor_emisor: doc.providerOrCenter,
      persona_detectada: doc.personName,
      cedula_detectada: doc.cedulaRif,
      diagnostico_o_detalle: doc.diagnosisOrDetail,
      texto_ocr: doc.rawOcrText,
      items_json: doc.items,
      monto_bs: doc.totalBs,
      tasa_bcv_doc: doc.bcvRateApplied ?? null,
      moneda: doc.currency ?? 'VES',
      fiscal_json: {
        issuerRif: doc.issuerRif ?? '',
        invoiceNumber: doc.invoiceNumber ?? '',
        controlNumber: doc.controlNumber ?? '',
        hasWetPaidStamp: doc.hasWetPaidStamp,
        hasFiscalMachineNumber: doc.hasFiscalMachineNumber,
        hasFiscalAddress: doc.hasFiscalAddress,
        isDeliveryNoteOrNonFiscal: doc.isDeliveryNoteOrNonFiscal,
        isLegible: doc.isLegible,
        legibilityNote: doc.legibilityNote ?? '',
        addressedToInsurer: doc.addressedToInsurer,
        hasPaymentSupport: doc.hasPaymentSupport,
      },
    }));

    const { error: docsErr } = await supabase.from('documentos').upsert(docRows);
    if (docsErr) return false;
  }

  return true;
}

export async function listCasesFromSupabase(): Promise<CaseRecord[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('casos')
    .select('*, documentos(*)')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error || !data) return [];

  return (data as DbCaseRow[]).map((row) => ({
    id: row.id,
    insuredId: row.asegurado_id,
    policyId: row.poliza_id,
    patientName: row.paciente_nombre,
    cedulaRif: row.cedula_rif,
    titularName: row.titular_nombre ?? undefined,
    titularCedula: row.titular_cedula ?? undefined,
    ramo: row.ramo,
    insurer: row.aseguradora,
    eventDate: row.fecha_evento ?? '',
    centerOrDoctor: row.centro_o_medico ?? '',
    diagnosisOrReason: row.diagnostico_motivo ?? '',
    bcvRate: Number(row.tasa_bcv) || 64.5,
    status: row.estatus,
    ticketNumber: row.ticket_number ?? undefined,
    preoperativeException: Boolean(row.excepcion_preoperatoria),
    caseType: row.tipo_tramite ?? 'Reembolso',
    cartaAvalTargets: Array.isArray(row.cartas_avales_json) ? row.cartas_avales_json : [],
    approvedUsd: row.monto_aprobado_usd != null ? Number(row.monto_aprobado_usd) : undefined,
    createdAt: row.created_at,
    documents: (row.documentos ?? []).map((d) => ({
      id: d.id,
      filename: d.nombre_archivo,
      mimeType: 'image/jpeg',
      storagePath: d.storage_path ?? undefined,
      category: d.tipo_documento,
      personName: d.persona_detectada ?? '',
      cedulaRif: d.cedula_detectada ?? '',
      date: d.fecha_documento ?? '',
      providerOrCenter: d.proveedor_emisor ?? '',
      diagnosisOrDetail: d.diagnostico_o_detalle ?? '',
      rawOcrText: d.texto_ocr ?? '',
      ocrEngineUsed: 'supabase-saved',
      items: Array.isArray(d.items_json) ? d.items_json : [],
      totalBs: Number(d.monto_bs) || 0,
      bcvRateApplied: d.tasa_bcv_doc ? Number(d.tasa_bcv_doc) : undefined,
      currency: d.moneda ?? 'VES',
      issuerRif:
        typeof d.fiscal_json?.issuerRif === 'string' && d.fiscal_json.issuerRif
          ? d.fiscal_json.issuerRif
          : undefined,
      invoiceNumber:
        typeof d.fiscal_json?.invoiceNumber === 'string' && d.fiscal_json.invoiceNumber
          ? d.fiscal_json.invoiceNumber
          : undefined,
      controlNumber:
        typeof d.fiscal_json?.controlNumber === 'string' && d.fiscal_json.controlNumber
          ? d.fiscal_json.controlNumber
          : undefined,
      hasWetPaidStamp:
        typeof d.fiscal_json?.hasWetPaidStamp === 'boolean'
          ? d.fiscal_json.hasWetPaidStamp
          : undefined,
      hasFiscalMachineNumber:
        typeof d.fiscal_json?.hasFiscalMachineNumber === 'boolean'
          ? d.fiscal_json.hasFiscalMachineNumber
          : undefined,
      hasFiscalAddress:
        typeof d.fiscal_json?.hasFiscalAddress === 'boolean'
          ? d.fiscal_json.hasFiscalAddress
          : undefined,
      isDeliveryNoteOrNonFiscal:
        typeof d.fiscal_json?.isDeliveryNoteOrNonFiscal === 'boolean'
          ? d.fiscal_json.isDeliveryNoteOrNonFiscal
          : undefined,
      isLegible:
        typeof d.fiscal_json?.isLegible === 'boolean' ? d.fiscal_json.isLegible : undefined,
      legibilityNote:
        typeof d.fiscal_json?.legibilityNote === 'string' && d.fiscal_json.legibilityNote
          ? d.fiscal_json.legibilityNote
          : undefined,
      addressedToInsurer:
        typeof d.fiscal_json?.addressedToInsurer === 'boolean'
          ? d.fiscal_json.addressedToInsurer
          : undefined,
      hasPaymentSupport:
        typeof d.fiscal_json?.hasPaymentSupport === 'boolean'
          ? d.fiscal_json.hasPaymentSupport
          : undefined,
    })),
  }));
}

export async function deleteCaseFromSupabase(caseRecord: CaseRecord): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const storagePaths = caseRecord.documents
    .map((d) => d.storagePath)
    .filter((p): p is string => Boolean(p));

  if (storagePaths.length > 0) {
    await supabase.storage.from('documentos').remove(storagePaths);
  }

  const { error } = await supabase.from('casos').delete().eq('id', caseRecord.id);
  return !error;
}

export async function deleteDocumentFromSupabase(
  docId: string,
  storagePath?: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  if (storagePath) {
    await supabase.storage.from('documentos').remove([storagePath]);
  }

  const { error } = await supabase.from('documentos').delete().eq('id', docId);
  return !error;
}

export interface BrokerSessionInfo {
  userId: string;
  email: string;
}

export async function getCurrentBrokerSession(): Promise<BrokerSessionInfo | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  return { userId: data.user.id, email: data.user.email ?? 'Corredor' };
}

export async function signInBroker(
  email: string,
  password: string,
): Promise<{ session: BrokerSessionInfo | null; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { session: null, error: 'Supabase no configurado.' };
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    return { session: null, error: error?.message ?? 'No se pudo iniciar sesión.' };
  }
  return { session: { userId: data.user.id, email: data.user.email ?? email } };
}

export async function signUpBroker(
  email: string,
  password: string,
): Promise<{ session: BrokerSessionInfo | null; needsEmailConfirmation?: boolean; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { session: null, error: 'Supabase no configurado.' };
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    return { session: null, error: error.message };
  }
  if (data.user && data.session) {
    return { session: { userId: data.user.id, email: data.user.email ?? email } };
  }
  return { session: null, needsEmailConfirmation: true };
}

export async function signOutBroker(): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.auth.signOut();
}

export function onBrokerAuthChange(
  callback: (session: BrokerSessionInfo | null) => void,
): () => void {
  const supabase = getSupabaseClient();
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION') return;
    if (session?.user) {
      callback({ userId: session.user.id, email: session.user.email ?? 'Corredor' });
    } else {
      callback(null);
    }
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

/**
 * Genera una URL temporal firmada para abrir un archivo privado del bucket `documentos`.
 */
export async function getSignedDocumentUrl(
  storagePath: string,
  expiresInSeconds = 300,
): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase || !storagePath || !storagePath.includes('/')) {
    return null;
  }

  const { data, error } = await supabase.storage
    .from('documentos')
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}
