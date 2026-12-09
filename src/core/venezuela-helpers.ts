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

export function getDocumentEffectiveTotalBs(doc: ExtractedDocument): number {
  if (doc.items.length > 0) {
    return doc.items
      .filter((item) => item.included)
      .reduce((acc, item) => acc + item.amountBs, 0);
  }
  return doc.totalBs > 0 ? doc.totalBs : 0;
}

export function computeCaseTotals(
  docs: ExtractedDocument[],
  defaultBcvRate: number,
): { totalBs: number; totalUsd: number } {
  let totalBs = 0;
  let totalUsd = 0;

  for (const doc of docs) {
    const docBs = getDocumentEffectiveTotalBs(doc);
    if (docBs <= 0) continue;

    const rateForDoc =
      doc.bcvRateApplied && doc.bcvRateApplied > 0 ? doc.bcvRateApplied : defaultBcvRate;
    totalBs += docBs;
    totalUsd += convertBsToUsd(docBs, rateForDoc);
  }

  return {
    totalBs: Math.round(totalBs * 100) / 100,
    totalUsd: Math.round(totalUsd * 100) / 100,
  };
}

/**
 * Calcula días continuos transcurridos desde una fecha DD/MM/YYYY hasta hoy (regla de 30 días, RF-12).
 */
export function getDaysSinceDocumentDate(
  rawDate: string,
  referenceDate: Date = new Date(),
): number | null {
  const match = rawDate.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](20\d{2})$/);
  if (!match) return null;

  const day = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10) - 1;
  const year = Number.parseInt(match[3], 10);
  const docTime = new Date(year, month, day).getTime();
  if (!Number.isFinite(docTime)) return null;

  const refMidnight = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  ).getTime();

  return Math.floor((refMidnight - docTime) / (1000 * 60 * 60 * 24));
}

export interface DoctorGroupSummary {
  groupName: string;
  docCount: number;
  totalBs: number;
  totalUsd: number;
  filenames: string[];
}

/**
 * Agrupa documentos y montos por médico o centro emisor (RF-07).
 */
export function groupDocumentsByDoctorOrProvider(
  docs: ExtractedDocument[],
  defaultBcvRate: number,
): DoctorGroupSummary[] {
  const map = new Map<string, DoctorGroupSummary>();

  for (const doc of docs) {
    const rawLabel = (doc.doctorOrSpecialty || doc.providerOrCenter || 'Sin médico/emisor').trim();
    const key = rawLabel.split(/[-·]/)[0]?.trim() || rawLabel;
    const docBs = getDocumentEffectiveTotalBs(doc);
    const rate = doc.bcvRateApplied && doc.bcvRateApplied > 0 ? doc.bcvRateApplied : defaultBcvRate;
    const docUsd = convertBsToUsd(docBs, rate);

    const existing = map.get(key);
    if (existing) {
      existing.docCount += 1;
      existing.totalBs = Math.round((existing.totalBs + docBs) * 100) / 100;
      existing.totalUsd = Math.round((existing.totalUsd + docUsd) * 100) / 100;
      existing.filenames.push(doc.filename);
    } else {
      map.set(key, {
        groupName: key,
        docCount: 1,
        totalBs: Math.round(docBs * 100) / 100,
        totalUsd: Math.round(docUsd * 100) / 100,
        filenames: [doc.filename],
      });
    }
  }

  return Array.from(map.values());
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
  assignedIdentities?: {
    cedulaRif?: string;
    titularCedula?: string;
    titularName?: string;
    preoperativeException?: boolean;
    referenceDate?: Date;
  },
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

  // 4. Regla de 30 días continuos (RF-12) con excepción preoperatoria
  const refDate = assignedIdentities?.referenceDate ?? new Date();
  const expiredInvoices: string[] = [];
  for (const doc of docs) {
    if (
      (doc.category === 'Factura / Recibo' || doc.category === 'Presupuesto / Cotización') &&
      doc.date
    ) {
      const days = getDaysSinceDocumentDate(doc.date, refDate);
      if (days !== null && days > 30) {
        expiredInvoices.push(`${doc.filename} (${days} días)`);
      }
    }
  }
  if (expiredInvoices.length > 0 && !assignedIdentities?.preoperativeException) {
    alerts.push({
      type: 'warning',
      title: 'Facturas con más de 30 días continuos (Extemporáneas — RF-12)',
      detail: `Superan el plazo de 30 días: ${expiredInvoices.join(', ')}. Activa "Excepción preoperatoria" si el paciente esperaba cirugía.`,
    });
  } else if (expiredInvoices.length > 0 && assignedIdentities?.preoperativeException) {
    alerts.push({
      type: 'info',
      title: 'Excepción preoperatoria activa (RF-12)',
      detail: `Se justifican ${expiredInvoices.length} factura(s) > 30 días por espera de intervención quirúrgica.`,
    });
  }

  // 5. Diagnóstico médico definitivo vs control normal (RF-09) y sellos fiscales (RF-10)
  for (const doc of docs) {
    if (doc.category === 'Informe Médico') {
      const diagLower = `${doc.diagnosisOrDetail} ${doc.rawOcrText}`.toLowerCase();
      if (
        diagLower.includes('control normal') ||
        diagLower.includes('sin patologia') ||
        diagLower.includes('sin patología')
      ) {
        alerts.push({
          type: 'warning',
          title: `Posible informe sin patología confirmada (${doc.filename} — RF-09)`,
          detail:
            'Las aseguradoras suelen objetar casos puramente diagnósticos donde todo resulta normal. Verifica que exista diagnóstico claro.',
        });
      }
    }
    if (doc.category === 'Factura / Recibo') {
      if (doc.isDeliveryNoteOrNonFiscal) {
        alerts.push({
          type: 'warning',
          title: `Posible Nota de Entrega / No Fiscal (${doc.filename} — SENIAT RF-10)`,
          detail:
            'Las aseguradoras rechazan notas de entrega o proformas como comprobante de reembolso. Solicita factura fiscal válida.',
        });
      } else {
        const missingChecks: string[] = [];
        if (doc.issuerRif !== undefined && !doc.issuerRif.trim()) {
          missingChecks.push('RIF del emisor');
        }
        if (doc.invoiceNumber !== undefined && !doc.invoiceNumber.trim()) {
          missingChecks.push('N° de Factura');
        }
        if (
          doc.controlNumber !== undefined &&
          !doc.controlNumber.trim() &&
          doc.hasFiscalMachineNumber !== true
        ) {
          missingChecks.push('N° de Control');
        }
        if (doc.hasFiscalAddress === false) missingChecks.push('dirección fiscal');
        if (doc.hasWetPaidStamp === false) missingChecks.push('sello húmedo de pagado');
        if (doc.hasFiscalMachineNumber === false) missingChecks.push('N° máquina fiscal');
        if (missingChecks.length > 0) {
          alerts.push({
            type: 'warning',
            title: `Revisión SENIAT / fiscal en ${doc.filename} (RF-10)`,
            detail: `Verifica si falta: ${missingChecks.join(', ')} antes de subir al portal.`,
          });
        }
      }
    }
  }

  // 6. Estado del checklist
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
