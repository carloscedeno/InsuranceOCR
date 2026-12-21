import type {
  CaseRecord,
  CrossCheckAlert,
  DocumentCategory,
  ExclusionItem,
  ExtractedDocument,
  PolicyRecord,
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
    caseType?: 'Reembolso' | 'Carta Aval';
    exclusions?: ExclusionItem[];
    policies?: PolicyRecord[];
    caseTotalUsd?: number;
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

  // 5b. Legibilidad documental (RF-06), Soporte de pago (RF-13), Coherencia consulta vs informe (RF-11)
  const illegibleDocs = docs.filter((d) => d.isLegible === false);
  if (illegibleDocs.length > 0) {
    alerts.push({
      type: 'warning',
      title: `Documento(s) con baja legibilidad (${illegibleDocs.length} — RF-06)`,
      detail: illegibleDocs
        .map((d) => (d.legibilityNote ? `${d.filename}: ${d.legibilityNote}` : d.filename))
        .join(' · '),
    });
  }

  const missingPayDocs = docs.filter(
    (d) => d.category === 'Factura / Recibo' && d.hasPaymentSupport === false,
  );
  if (missingPayDocs.length > 0) {
    alerts.push({
      type: 'info',
      title: `Verificar soporte de pago (voucher/transferencia — RF-13)`,
      detail: `Revisa si se adjuntó comprobante de pago o billetes USD para: ${missingPayDocs.map((d) => d.filename).join(', ')}.`,
    });
  }

  const reportDates = new Set(
    docs
      .filter((d) => d.category === 'Informe Médico' && d.date.trim())
      .map((d) => d.date.trim()),
  );
  if (reportDates.size > 0) {
    const mismatchedConsults = docs.filter((d) => {
      if (d.category !== 'Factura / Recibo' || !d.date.trim()) return false;
      const text = `${d.diagnosisOrDetail} ${d.items.map((i) => i.concept).join(' ')} ${d.rawOcrText}`.toLowerCase();
      return text.includes('consulta') && !reportDates.has(d.date.trim());
    });
    if (mismatchedConsults.length > 0) {
      alerts.push({
        type: 'warning',
        title: 'Fecha de factura de consulta difiere del Informe Médico (RF-11)',
        detail: `Informe(s): ${Array.from(reportDates).join(', ')} vs. Factura(s): ${mismatchedConsults.map((d) => `${d.filename} (${d.date})`).join(', ')}.`,
      });
    }
  }

  // 5c. Exclusiones de póliza (RF-04) + Pre-análisis contra Pólizas del Asegurado
  const combinedExclusions: ExclusionItem[] = [
    ...(assignedIdentities?.exclusions ?? []),
    ...(assignedIdentities?.policies ?? []).flatMap((p) => p.exclusions ?? []),
  ];
  if (combinedExclusions.length > 0) {
    const caseClinicalText = `${medicalGuidanceText} ${docs.map((d) => d.diagnosisOrDetail).join(' ')}`.toLowerCase();
    for (const excl of combinedExclusions) {
      const condLower = excl.condition.trim().toLowerCase();
      if (!condLower) continue;
      const matchesCase = caseClinicalText.includes(condLower);
      const isTemporalExpired =
        excl.type === 'Temporal' &&
        Boolean(excl.endDate?.trim()) &&
        (getDaysSinceDocumentDate(excl.endDate ?? '', refDate) ?? -1) > 0;

      if (isTemporalExpired) {
        alerts.push({
          type: 'success',
          title: `Exclusión temporal vencida: ${excl.condition} (RF-04)`,
          detail: `Venció el ${excl.endDate}. Ya puede tramitarse cobertura sin restricción por esta condición.`,
        });
      } else if (matchesCase || excl.type === 'Permanente') {
        alerts.push({
          type: 'warning',
          title: `Exclusión ${excl.type.toLowerCase()} registrada: ${excl.condition} (RF-04)`,
          detail:
            excl.type === 'Temporal' && excl.endDate
              ? `Vigente hasta ${excl.endDate}. Verifica si el diagnóstico actual guarda relación antes de someter.`
              : 'Verifica si el diagnóstico o procedimiento actual está cubierto o excluido en la póliza.',
        });
      }
    }
  }

  // 5c-bis. Pre-evaluación IA contra pólizas activas (vigencia, deducible, suma asegurada)
  const matchingPolicies = (assignedIdentities?.policies ?? []).filter((p) => p.ramo === ramo);
  const policiesToCheck =
    matchingPolicies.length > 0 ? matchingPolicies : (assignedIdentities?.policies ?? []);
  if (policiesToCheck.length > 0) {
    const claimUsd = assignedIdentities?.caseTotalUsd ?? 0;
    for (const pol of policiesToCheck) {
      const polLabel = `${pol.insurer}${pol.policyNumber ? ` · ${pol.policyNumber}` : ''}`;
      if (pol.status === 'Vencida' || pol.status === 'Suspendida') {
        alerts.push({
          type: 'warning',
          title: `Póliza en estado ${pol.status} (${polLabel})`,
          detail: 'Verifica vigencia o recibos de prima antes de someter el siniestro ante la aseguradora.',
        });
      } else if (
        pol.deductibleUsd !== undefined &&
        pol.deductibleUsd > 0 &&
        claimUsd > 0 &&
        claimUsd <= pol.deductibleUsd
      ) {
        alerts.push({
          type: 'warning',
          title: `Monto reclamado (${formatUsd(claimUsd)}) no supera el deducible (${formatUsd(pol.deductibleUsd)})`,
          detail: `Según la póliza ${polLabel}, este trámite podría no generar reembolso neto por estar dentro del deducible.`,
        });
      } else if (
        pol.insuredSumUsd !== undefined &&
        pol.insuredSumUsd > 0 &&
        claimUsd > pol.insuredSumUsd
      ) {
        alerts.push({
          type: 'warning',
          title: `Monto reclamado (${formatUsd(claimUsd)}) supera la suma asegurada (${formatUsd(pol.insuredSumUsd)})`,
          detail: `Revisa topes y sublímites de la póliza ${polLabel} antes de comprometer expectativa de pago con el cliente.`,
        });
      } else {
        alerts.push({
          type: 'success',
          title: `Póliza ${pol.status}: ${polLabel}`,
          detail: [
            pol.insuredSumUsd ? `Suma: ${formatUsd(pol.insuredSumUsd)}` : '',
            pol.deductibleUsd ? `Deducible: ${formatUsd(pol.deductibleUsd)}` : '',
            pol.renewalDate ? `Renueva: ${pol.renewalDate}` : '',
          ]
            .filter(Boolean)
            .join(' · ') || 'Cobertura base compatible para el ramo del siniestro.',
        });
      }
    }
  }

  // 5d. Validaciones específicas de Carta Aval (RF-15, RF-16)
  if (assignedIdentities?.caseType === 'Carta Aval') {
    const budgets = docs.filter((d) => d.category === 'Presupuesto / Cotización');
    if (budgets.length === 0) {
      alerts.push({
        type: 'warning',
        title: 'Falta Presupuesto / Cotización para Carta Aval (RF-15)',
        detail: 'Las Cartas Avales requieren presupuesto vigente en Bolívares emitido dentro de los últimos 7 días.',
      });
    } else {
      for (const b of budgets) {
        const ageDays = b.date ? getDaysSinceDocumentDate(b.date, refDate) : null;
        if (ageDays !== null && ageDays > 7) {
          alerts.push({
            type: 'warning',
            title: `Presupuesto vencido para Carta Aval (${ageDays} días > 7 días — RF-15)`,
            detail: `${b.filename} supera la vigencia estándar de 7 días. Solicita actualización de presupuesto en Bs.`,
          });
        }
        if (b.addressedToInsurer === false) {
          alerts.push({
            type: 'warning',
            title: `Presupuesto no dirigido a la aseguradora (${b.filename} — RF-16)`,
            detail: 'Para Carta Aval, el presupuesto debe indicar explícitamente el nombre de la compañía de seguros.',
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

export interface ClientCommunications {
  whatsapp: string;
  emailSubject: string;
  emailBody: string;
  reconsiderationLetter: string;
}

export function buildClientCommunications(
  caseRecord: Pick<
    CaseRecord,
    | 'patientName'
    | 'cedulaRif'
    | 'ramo'
    | 'insurer'
    | 'eventDate'
    | 'diagnosisOrReason'
    | 'bcvRate'
    | 'ticketNumber'
    | 'caseType'
    | 'documents'
  >,
  templates?: RamoTemplate[],
): ClientCommunications {
  const whatsapp = buildWhatsappClientMessage(caseRecord, templates);
  const totals = computeCaseTotals(caseRecord.documents, caseRecord.bcvRate);
  const { missing } = getMissingRequiredDocs(caseRecord.documents, caseRecord.ramo, templates);
  const tramite = caseRecord.caseType ?? 'Reembolso';
  const ticketRef = caseRecord.ticketNumber ? ` (Ticket ${caseRecord.ticketNumber})` : '';

  const emailSubject = `${tramite} ${caseRecord.ramo} — ${caseRecord.patientName} (${caseRecord.cedulaRif || 'S/C'})${ticketRef}`;
  const docList = caseRecord.documents.map((d) => `- ${d.category}: ${d.filename}${d.date ? ` (${d.date})` : ''}`).join('\n');

  const emailBody = [
    `Estimados ${caseRecord.insurer},`,
    '',
    `Por medio del presente remitimos expediente de ${tramite} (${caseRecord.ramo}) correspondiente al asegurado(a) ${caseRecord.patientName}, C.I. ${caseRecord.cedulaRif || 'Por confirmar'}, fecha del evento ${caseRecord.eventDate || 'Por confirmar'}${ticketRef}.`,
    caseRecord.diagnosisOrReason ? `Diagnóstico / Motivo: ${caseRecord.diagnosisOrReason}.` : '',
    totals.totalBs > 0 ? `Monto total reclamado: ${formatBs(totals.totalBs)} (Ref. ${formatUsd(totals.totalUsd)}).` : '',
    '',
    'Recaudos adjuntos:',
    docList || '- Sin documentos adjuntos',
    missing.length > 0 ? `\nNota: Pendiente por consignar: ${missing.join(', ')}.` : '',
    '',
    'Atentamente,\nCorredor de Seguros',
  ]
    .filter(Boolean)
    .join('\n');

  const reconsiderationLetter = [
    `Señores ${caseRecord.insurer}`,
    `Departamento de Reclamos / Indemnizaciones`,
    `Asunto: Solicitud de Reconsideración — ${caseRecord.patientName} (${caseRecord.cedulaRif || 'S/C'})${ticketRef}`,
    '',
    `Estimados señores:`,
    '',
    `Nos dirigimos a ustedes en representación del asegurado(a) ${caseRecord.patientName}, titular de la C.I. ${caseRecord.cedulaRif || 'Por confirmar'}, a fin de solicitar formalmente la reconsideración del expediente de ${tramite} (${caseRecord.ramo}) de fecha ${caseRecord.eventDate || 'Por confirmar'}${totals.totalBs > 0 ? ` por un monto de ${formatBs(totals.totalBs)} (${formatUsd(totals.totalUsd)})` : ''}.`,
    '',
    `Fundamentamos esta solicitud en el diagnóstico médico "${caseRecord.diagnosisOrReason || 'según informe médico adjunto'}" y en los recaudos clínicos y fiscales que acompañan la presente comunicación:`,
    docList || '- Soportes clínicos y facturas adjuntas',
    '',
    'Agradecemos su pronta revisión y respuesta favorable.',
    '',
    'Atentamente,',
    'Departamento de Atención al Asegurado / Corredor de Seguros',
  ].join('\n');

  return { whatsapp, emailSubject, emailBody, reconsiderationLetter };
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
