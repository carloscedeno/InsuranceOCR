import type {
  CaseRecord,
  CrossCheckAlert,
  DocumentCategory,
  ExtractedDocument,
  RamoType,
} from '../shared/schemas';
import { getTemplateForRamo, type RamoTemplate } from './templates';

/**
 * Normaliza una Cédula o RIF venezolano a formato estándar (ej. V-18452910 o J-40129384-1).
 */
export function normalizeCedulaRif(raw: string): string {
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned) return '';

  const rifMatch = cleaned.match(/\b([JG])\s*[-.]?\s*(\d{8})\s*[-.]?\s*(\d)\b/);
  if (rifMatch) {
    return `${rifMatch[1]}-${rifMatch[2]}-${rifMatch[3]}`;
  }

  const ciMatch = cleaned.match(/\b([VE])\s*[-.:]?\s*([\d.]{6,12})\b/);
  if (ciMatch) {
    const digits = ciMatch[2].replace(/\D/g, '');
    if (digits.length >= 5 && digits.length <= 9) {
      return `${ciMatch[1]}-${digits}`;
    }
  }

  const plainDigits = cleaned.replace(/\D/g, '');
  if (plainDigits.length >= 6 && plainDigits.length <= 9) {
    return `V-${plainDigits}`;
  }

  return '';
}

export function convertBsToUsd(amountBs: number, bcvRate: number): number {
  if (bcvRate <= 0 || amountBs <= 0) return 0;
  return Math.round((amountBs / bcvRate) * 100) / 100;
}

export function convertUsdToBs(amountUsd: number, bcvRate: number): number {
  if (bcvRate <= 0 || amountUsd <= 0) return 0;
  return Math.round(amountUsd * bcvRate * 100) / 100;
}

export function formatBs(amount: number): string {
  return `Bs. ${amount.toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function computeCaseTotals(
  docs: ExtractedDocument[],
  bcvRate: number,
): { totalBs: number; totalUsd: number } {
  let totalBs = 0;

  for (const doc of docs) {
    if (doc.items.length > 0) {
      for (const item of doc.items) {
        if (item.included) totalBs += item.amountBs;
      }
    } else if (doc.totalBs > 0) {
      totalBs += doc.totalBs;
    }
  }

  const roundedBs = Math.round(totalBs * 100) / 100;
  return {
    totalBs: roundedBs,
    totalUsd: convertBsToUsd(roundedBs, bcvRate),
  };
}

export function inferRamoFromDocuments(docs: ExtractedDocument[]): RamoType {
  const joined = docs
    .map((d) => `${d.category} ${d.diagnosisOrDetail} ${d.rawOcrText}`)
    .join(' ')
    .toLowerCase();

  if (
    joined.includes('placa') ||
    joined.includes('carnet de circulacion') ||
    joined.includes('carnet de circulación') ||
    joined.includes('latoneria') ||
    joined.includes('latonería') ||
    joined.includes('parachoques') ||
    docs.some((d) => d.category === 'Carnet / Licencia')
  ) {
    return 'Automóvil';
  }

  if (
    joined.includes('cuadro poliza') ||
    joined.includes('cuadro póliza') ||
    joined.includes('combinado empresarial') ||
    joined.includes('suma asegurada')
  ) {
    return 'Patrimonial / Pólizas';
  }

  return 'Salud / HCM';
}

/**
 * Consolida un lote de documentos recién cargados para obtener la Ficha Básica del Caso
 * sin requerir registro manual previo.
 */
export function consolidateBatchSummary(docs: ExtractedDocument[]): {
  patientName: string;
  cedulaRif: string;
  birthDate: string;
  ramo: RamoType;
  eventDate: string;
  centerOrDoctor: string;
  diagnosisOrReason: string;
} {
  const idDoc = docs.find((d) => d.category === 'Cédula de Identidad');
  const clinicalDoc = docs.find(
    (d) =>
      d.category === 'Informe Médico' ||
      d.category === 'Análisis / Examen' ||
      d.category === 'Presupuesto / Cotización',
  );

  const cedulaRif =
    normalizeCedulaRif(idDoc?.cedulaRif ?? '') ||
    docs.map((d) => normalizeCedulaRif(d.cedulaRif)).find(Boolean) ||
    '';

  const patientName =
    idDoc?.personName ||
    clinicalDoc?.personName ||
    docs.map((d) => d.personName.trim()).find(Boolean) ||
    'Paciente por identificar';

  const birthDate =
    idDoc?.birthDate || docs.map((d) => d.birthDate ?? '').find(Boolean) || '';

  const eventDate =
    clinicalDoc?.date ||
    docs
      .filter((d) => d.category !== 'Cédula de Identidad')
      .map((d) => d.date.trim())
      .find(Boolean) ||
    new Date().toLocaleDateString('es-VE');

  const centerOrDoctor =
    clinicalDoc?.providerOrCenter ||
    docs
      .filter((d) => d.category !== 'Cédula de Identidad')
      .map((d) => d.providerOrCenter.trim())
      .find(Boolean) ||
    'Por especificar';

  const diagnosisOrReason =
    clinicalDoc?.diagnosisOrDetail ||
    docs
      .filter((d) => d.category !== 'Cédula de Identidad')
      .map((d) => d.diagnosisOrDetail.trim())
      .find(Boolean) ||
    'Revisión documental';

  return {
    patientName,
    cedulaRif,
    birthDate,
    ramo: inferRamoFromDocuments(docs),
    eventDate,
    centerOrDoctor,
    diagnosisOrReason,
  };
}

export function getMissingRequiredDocs(
  docs: ExtractedDocument[],
  ramo: RamoType,
  templates?: RamoTemplate[],
): { required: DocumentCategory[]; present: Set<DocumentCategory>; missing: DocumentCategory[] } {
  const tpl = getTemplateForRamo(ramo, templates);
  const present = new Set<DocumentCategory>(docs.map((d) => d.category));
  const missing = tpl.requiredDocs.filter((req) => !present.has(req));
  return { required: tpl.requiredDocs, present, missing };
}

export interface IdentityCandidate {
  cedulaRif: string;
  personName: string;
  docCount: number;
  filenames: string[];
}

/**
 * Agrupa las cédulas/RIF detectadas en el lote con su nombre asociado y frecuencia.
 */
export function extractCandidateIdentities(
  docs: ExtractedDocument[],
): IdentityCandidate[] {
  const byCedula = new Map<string, IdentityCandidate>();

  for (const doc of docs) {
    const norm = normalizeCedulaRif(doc.cedulaRif);
    if (!norm) continue;

    const existing = byCedula.get(norm);
    if (existing) {
      existing.docCount += 1;
      existing.filenames.push(doc.filename);
      if (!existing.personName && doc.personName.trim()) {
        existing.personName = doc.personName.trim();
      }
    } else {
      byCedula.set(norm, {
        cedulaRif: norm,
        personName: doc.personName.trim(),
        docCount: 1,
        filenames: [doc.filename],
      });
    }
  }

  return Array.from(byCedula.values()).sort((a, b) => b.docCount - a.docCount);
}

/**
 * Ejecuta cruce inteligente de coherencia entre documentos del caso (sin trabas SENIAT).
 */
export function evaluateCrossChecks(
  docs: ExtractedDocument[],
  ramo: RamoType,
  templates?: RamoTemplate[],
  assignedIdentities?: { cedulaRif?: string; titularCedula?: string; titularName?: string },
): CrossCheckAlert[] {
  const alerts: CrossCheckAlert[] = [];
  if (docs.length === 0) return alerts;

  // 1. Verificar coherencia de Cédulas detectadas (Tomador vs. Beneficiario)
  const candidates = extractCandidateIdentities(docs);
  const normBeneficiary = normalizeCedulaRif(assignedIdentities?.cedulaRif ?? '');
  const normTitular = normalizeCedulaRif(assignedIdentities?.titularCedula ?? '');

  if (candidates.length > 1) {
    if (normBeneficiary && normTitular) {
      alerts.push({
        type: 'success',
        title: `Tomador (${normTitular}) y Beneficiario (${normBeneficiary}) asignados`,
        detail: assignedIdentities?.titularName
          ? `Titular/Tomador: ${assignedIdentities.titularName} (${normTitular}) · Paciente/Beneficiario: ${normBeneficiary}.`
          : `Se definieron correctamente las cédulas de Tomador y Beneficiario para este expediente.`,
      });
    } else {
      alerts.push({
        type: 'warning',
        title: 'Cédulas distintas detectadas en el mismo lote',
        detail: `Se leyeron ${candidates.map((c) => c.cedulaRif).join(', ')}. Selecciona abajo cuál corresponde al Tomador/Titular y cuál al Beneficiario/Paciente (o unifica si hubo un error de lectura).`,
      });
    }
  } else if (candidates.length === 1 && docs.length >= 2) {
    alerts.push({
      type: 'success',
      title: `Identidad consistente (${candidates[0].cedulaRif})`,
      detail: 'La identificación coincide sin discrepancias en los soportes cargados.',
    });
  }

  // 2. En Salud: cruzar ítems facturados contra texto de Informe / Récipe
  const medicalGuidanceText = docs
    .filter(
      (d) =>
        d.category === 'Informe Médico' ||
        d.category === 'Récipe / Orden Médica' ||
        d.category === 'Análisis / Examen',
    )
    .map((d) => `${d.diagnosisOrDetail} ${d.rawOcrText}`.toLowerCase())
    .join(' ');

  if (ramo === 'Salud / HCM' && medicalGuidanceText.trim().length > 15) {
    const nonMedicalKeywords = [
      'protector solar',
      'champu',
      'champú',
      'golosina',
      'cosmetico',
      'cosmético',
      'perfume',
    ];
    for (const doc of docs) {
      for (const item of doc.items) {
        const lowerConcept = item.concept.toLowerCase();
        const looksPersonal = nonMedicalKeywords.some((kw) => lowerConcept.includes(kw));
        if (looksPersonal) {
          alerts.push({
            type: 'warning',
            title: `Ítem posiblemente no cubierto: "${item.concept}"`,
            detail: `Aparece en ${doc.filename} pero no figura como tratamiento médico en el informe/récipe. Puedes desmarcarlo del total.`,
          });
        }
      }
    }
  }

  // 3. Detectar posibles facturas duplicadas por monto idéntico (> 0)
  const seenAmounts = new Map<number, string[]>();
  for (const doc of docs) {
    if (
      (doc.category === 'Factura / Recibo' || doc.category === 'Presupuesto / Cotización') &&
      doc.totalBs > 0
    ) {
      const key = Math.round(doc.totalBs * 100) / 100;
      const list = seenAmounts.get(key) ?? [];
      list.push(doc.filename);
      seenAmounts.set(key, list);
    }
  }
  for (const [amount, filenames] of seenAmounts.entries()) {
    if (filenames.length > 1) {
      alerts.push({
        type: 'warning',
        title: `Posible factura duplicada (${formatBs(amount)})`,
        detail: `El mismo monto aparece en ${filenames.length} archivos (${filenames.join(', ')}). Verifica en "Desglose Bs. / USD" para no cobrarlo doble.`,
      });
    }
  }

  // 4. Estado del checklist
  const { missing, required } = getMissingRequiredDocs(docs, ramo, templates);
  if (missing.length === 0) {
    alerts.push({
      type: 'success',
      title: `Checklist completo (${required.length}/${required.length})`,
      detail: 'Todos los recaudos esperados para este trámite están cargados.',
    });
  } else {
    alerts.push({
      type: 'info',
      title: `Faltan ${missing.length} recaudo(s) sugeridos`,
      detail: `Pendiente por recibir: ${missing.join(', ')}.`,
    });
  }

  return alerts;
}

export function buildWhatsappClientMessage(
  caseRecord: Pick<
    CaseRecord,
    'patientName' | 'ramo' | 'insurer' | 'eventDate' | 'bcvRate' | 'documents'
  >,
  templates?: RamoTemplate[],
): string {
  const firstName = caseRecord.patientName.trim().split(/\s+/)[0] || 'estimado(a)';
  const { missing } = getMissingRequiredDocs(
    caseRecord.documents,
    caseRecord.ramo,
    templates,
  );
  const totals = computeCaseTotals(caseRecord.documents, caseRecord.bcvRate);

  if (missing.length > 0) {
    return `Hola ${firstName}, ya revisamos tus documentos de ${caseRecord.ramo} del ${caseRecord.eventDate}. Para completar tu expediente solo nos falta foto o PDF legible de: ${missing.join(', ')}. ¡Envíalos por aquí mismo!`;
  }

  const amountPart =
    totals.totalBs > 0
      ? ` por un monto reconocido de ${formatUsd(totals.totalUsd)} (${formatBs(totals.totalBs)})`
      : '';
  return `Hola ${firstName}, recibimos y validamos completos tus recaudos de ${caseRecord.ramo}${amountPart}. Tu expediente ya está listo para tramitarse ante ${caseRecord.insurer}.`;
}

/**
 * Busca un expediente existente (priorizando casos abiertos) que coincida con la cédula/RIF normalizada.
 */
export function findMatchingCaseByCedula(
  cases: CaseRecord[],
  cedulaRif: string,
): CaseRecord | undefined {
  const norm = normalizeCedulaRif(cedulaRif);
  if (!norm) return undefined;

  const openMatch = cases.find(
    (c) => normalizeCedulaRif(c.cedulaRif) === norm && c.status !== 'Cerrado',
  );
  if (openMatch) return openMatch;

  return cases.find((c) => normalizeCedulaRif(c.cedulaRif) === norm);
}

/**
 * Agrega nuevos documentos a un caso existente y actualiza los campos faltantes y el checklist.
 */
export function mergeDocumentsIntoCase(
  existingCase: CaseRecord,
  newDocs: ExtractedDocument[],
  templates?: RamoTemplate[],
): CaseRecord {
  const mergedDocs = [...existingCase.documents, ...newDocs];
  const summary = consolidateBatchSummary(mergedDocs);
  const { missing } = getMissingRequiredDocs(mergedDocs, existingCase.ramo, templates);

  const isGenericName =
    !existingCase.patientName ||
    existingCase.patientName === 'Paciente por identificar';
  const isGenericDiagnosis =
    !existingCase.diagnosisOrReason ||
    existingCase.diagnosisOrReason === 'Revisión documental';
  const isGenericCenter =
    !existingCase.centerOrDoctor ||
    existingCase.centerOrDoctor === 'Por especificar';

  return {
    ...existingCase,
    patientName: isGenericName ? summary.patientName : existingCase.patientName,
    cedulaRif: existingCase.cedulaRif || summary.cedulaRif,
    eventDate: existingCase.eventDate || summary.eventDate,
    centerOrDoctor: isGenericCenter ? summary.centerOrDoctor : existingCase.centerOrDoctor,
    diagnosisOrReason: isGenericDiagnosis
      ? summary.diagnosisOrReason
      : existingCase.diagnosisOrReason,
    status:
      missing.length === 0 && existingCase.status === 'Faltan Recaudos'
        ? 'Listo para Aseguradora'
        : existingCase.status,
    documents: mergedDocs,
  };
}
