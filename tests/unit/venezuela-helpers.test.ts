import { describe, expect, it } from 'vitest';
import {
  buildClientCommunications,
  buildWhatsappClientMessage,
  computeCaseTotals,
  consolidateBatchSummary,
  convertBsToUsd,
  evaluateCrossChecks,
  extractCandidateIdentities,
  findMatchingCaseByCedula,
  getDaysSinceDocumentDate,
  groupDocumentsByDoctorOrProvider,
  mergeDocumentsIntoCase,
  normalizeCedulaRif,
} from '../../src/core/venezuela-helpers';
import {
  lookupBcvRateInHistory,
  toIsoDateYmd,
} from '../../src/infrastructure/ocr/bcv-service';
import {
  buildStructuredDocFromRawOcr,
  classifyDocumentByText,
  extractAmountsFromText,
  extractCedulaFromText,
} from '../../src/core/parser-fallback';
import { VENEZUELA_INSURERS, filterInsurers } from '../../src/core/venezuela-insurers';
import {
  PolicyOcrExtractionSchema,
  buildHeuristicPolicyFallback,
} from '../../src/infrastructure/ocr/policy-ocr-provider';

describe('venezuela-helpers y parser-fallback (Core puro)', () => {
  it('normaliza cédulas con puntos, espacios y RIF jurídico venezolano', () => {
    expect(normalizeCedulaRif('v-18.452.910')).toBe('V-18452910');
    expect(normalizeCedulaRif('19882410')).toBe('V-19882410');
    expect(normalizeCedulaRif('j 40129384-1')).toBe('J-40129384-1');
    expect(normalizeCedulaRif('E-81234567')).toBe('E-81234567');
  });

  it('convierte montos en Bolívares a USD según tasa BCV y excluye ítems desmarcados', () => {
    expect(convertBsToUsd(6450, 64.5)).toBe(100);

    const doc = buildStructuredDocFromRawOcr({
      id: 'd1',
      filename: 'recibo_farmacia.jpg',
      mimeType: 'image/jpeg',
      rawText:
        'FARMATODO C.A.\nCliente: Maria Gomez CI: V-18.452.910\nFecha: 05/12/2026\nTotal a pagar Bs. 3.225,00',
      bcvRate: 64.5,
      engineUsed: 'unlimited-ocr',
    });

    expect(doc.category).toBe('Factura / Recibo');
    expect(doc.cedulaRif).toBe('V-18452910');
    expect(doc.date).toBe('05/12/2026');
    expect(doc.totalBs).toBe(3225);

    const totals = computeCaseTotals([doc], 64.5);
    expect(totals.totalBs).toBe(3225);
    expect(totals.totalUsd).toBe(50);

    // Desmarcar ítem debe llevar el total reconocido a 0
    doc.items[0].included = false;
    expect(computeCaseTotals([doc], 64.5).totalUsd).toBe(0);
  });

  it('clasifica documentos médicos, cédulas y análisis correctamente', () => {
    expect(
      classifyDocumentByText(
        'REPÚBLICA BOLIVARIANA DE VENEZUELA - CÉDULA DE IDENTIDAD',
        'foto1.jpg',
      ),
    ).toBe('Cédula de Identidad');

    expect(
      classifyDocumentByText(
        'INFORME MÉDICO - IDX: Bronquitis aguda bacteriana',
        'doc2.jpg',
      ),
    ).toBe('Informe Médico');

    expect(
      classifyDocumentByText(
        'LABORATORIO CLÍNICO - Hematología completa - Leucocitos 12.400',
        'lab.pdf',
      ),
    ).toBe('Análisis / Examen');
  });

  it('consolida lote sin registro previo, detecta alertas y redacta mensaje de WhatsApp', () => {
    const cedulaDoc = buildStructuredDocFromRawOcr({
      id: '1',
      filename: 'cedula.jpg',
      mimeType: 'image/jpeg',
      rawText:
        'REPÚBLICA BOLIVARIANA DE VENEZUELA\nCÉDULA DE IDENTIDAD V-19.882.410\nAPELLIDOS: SALAZAR\nNOMBRES: PEDRO\nNACIMIENTO: 09/11/1991',
      bcvRate: 64.5,
      engineUsed: 'unlimited-ocr',
    });

    const informeDoc = buildStructuredDocFromRawOcr({
      id: '2',
      filename: 'informe.jpg',
      mimeType: 'image/jpeg',
      rawText:
        'CLÍNICA EL ÁVILA\nPaciente: Pedro Salazar\nCI: V-19.882.410\nFecha: 05/12/2026\nDiagnóstico: Gastritis aguda erosiva',
      bcvRate: 64.5,
      engineUsed: 'unlimited-ocr',
    });

    const facturaDoc = buildStructuredDocFromRawOcr({
      id: '3',
      filename: 'factura.jpg',
      mimeType: 'image/jpeg',
      rawText: 'FARMATODO\nFecha: 05/12/2026\nCI: V-19.882.410\nTotal Pagado: Bs. 1.290,00',
      bcvRate: 64.5,
      engineUsed: 'unlimited-ocr',
    });
    facturaDoc.items = [
      { id: 'x1', concept: 'Protector Solar FPS 50', amountBs: 1290, included: true },
    ];

    const docs = [cedulaDoc, informeDoc, facturaDoc];
    const summary = consolidateBatchSummary(docs);
    expect(summary.cedulaRif).toBe('V-19882410');
    expect(summary.patientName).toContain('PEDRO');
    expect(summary.diagnosisOrReason).toContain('Gastritis aguda erosiva');

    const alerts = evaluateCrossChecks(docs, 'Salud / HCM');
    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('Protector Solar'))).toBe(
      true,
    );

    const wa = buildWhatsappClientMessage({
      patientName: 'Pedro Salazar',
      ramo: 'Salud / HCM',
      insurer: 'Seguros Mercantil',
      eventDate: '05/12/2026',
      bcvRate: 64.5,
      documents: docs,
    });
    expect(wa).toContain('Hola Pedro');
    expect(wa).toContain('Récipe / Orden Médica');
  });

  it('extrae cédula y montos en formato venezolano e internacional', () => {
    expect(extractCedulaFromText('Paciente Juan Perez C.I.: 14.890.112')).toBe('V-14890112');
    expect(extractAmountsFromText('Monto Total: Bs. 12.450,75', 60).totalBs).toBe(12450.75);
    expect(extractAmountsFromText('Total: $50.00', 64.5).totalBs).toBe(3225);
  });

  it('detecta cédula existente y agrega los nuevos documentos al cliente ya guardado', () => {
    const existingCase = {
      id: 'case-orieta',
      insuredId: 'ins-1',
      patientName: 'Orieta Valentina Balbas',
      cedulaRif: 'V-3854530',
      ramo: 'Salud / HCM' as const,
      insurer: 'Seguros Mercantil',
      eventDate: '01/12/2026',
      centerOrDoctor: 'Medis-Lab C.A.',
      diagnosisOrReason: 'Inmunoglobulina E: 23.0 UI/ml',
      bcvRate: 64.5,
      status: 'Faltan Recaudos' as const,
      documents: [
        buildStructuredDocFromRawOcr({
          id: 'doc-lab',
          filename: 'medislab.pdf',
          mimeType: 'text/plain',
          rawText: 'Laboratorio Medis-Lab\nPaciente: Orieta Balbas CI: 3854530',
          bcvRate: 64.5,
          engineUsed: 'llama-3.1-8b',
        }),
      ],
    };

    const match = findMatchingCaseByCedula([existingCase], '3.854.530');
    expect(match?.id).toBe('case-orieta');

    const newCedulaDoc = buildStructuredDocFromRawOcr({
      id: 'doc-ci',
      filename: 'cedula.pdf',
      mimeType: 'image/jpeg',
      rawText: 'REPÚBLICA BOLIVARIANA DE VENEZUELA\nCÉDULA DE IDENTIDAD V-3.854.530',
      bcvRate: 64.5,
      engineUsed: 'llama-4-scout',
    });

    const merged = mergeDocumentsIntoCase(existingCase, [newCedulaDoc]);
    expect(merged.documents).toHaveLength(2);
    expect(merged.patientName).toBe('Orieta Valentina Balbas');
  });

  it('agrupa cédulas candidatas y permite asignar Tomador vs Beneficiario', () => {
    const docTitular = buildStructuredDocFromRawOcr({
      id: 't1',
      filename: 'poliza.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Titular: Carlos Cedeño\nCI: V-13.833.845',
      bcvRate: 64.5,
      engineUsed: 'llama-4-scout',
    });
    const docBenef = buildStructuredDocFromRawOcr({
      id: 'b1',
      filename: 'informe.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Paciente: Miranda Cedeño\nCI: V-36.689.637',
      bcvRate: 64.5,
      engineUsed: 'llama-4-scout',
    });

    const candidates = extractCandidateIdentities([docTitular, docBenef]);
    expect(candidates).toHaveLength(2);
    expect(candidates.map((c) => c.cedulaRif)).toContain('V-13833845');
    expect(candidates.map((c) => c.cedulaRif)).toContain('V-36689637');

    // Antes de asignar Tomador + Beneficiario muestra warning
    const before = evaluateCrossChecks([docTitular, docBenef], 'Salud / HCM');
    expect(before.some((a) => a.type === 'warning')).toBe(true);

    // Al asignar Tomador y Beneficiario se resuelve a success
    const after = evaluateCrossChecks([docTitular, docBenef], 'Salud / HCM', undefined, {
      cedulaRif: 'V-36689637',
      titularCedula: 'V-13833845',
      titularName: 'Carlos Cedeño',
    });
    expect(after.some((a) => a.type === 'warning')).toBe(false);
    expect(after.some((a) => a.type === 'success' && a.title.includes('Tomador'))).toBe(true);
  });

  it('alerta cuando dos facturas tienen el mismo monto exacto (posible duplicado)', () => {
    const f1 = buildStructuredDocFromRawOcr({
      id: 'f1',
      filename: 'factura_digital.jpeg',
      mimeType: 'image/jpeg',
      rawText: 'Servicios Oseo\nTotal a Pagar Bs. 211.089,40',
      bcvRate: 935.48,
      engineUsed: 'llama-4-scout',
    });
    const f2 = buildStructuredDocFromRawOcr({
      id: 'f2',
      filename: 'Informey y facturas.pdf (Pág 10/10)',
      mimeType: 'image/jpeg',
      rawText: 'Servicios Oseo\nTotal a Pagar Bs. 211.089,40',
      bcvRate: 935.48,
      engineUsed: 'llama-4-scout',
    });

    const alerts = evaluateCrossChecks([f1, f2], 'Salud / HCM');
    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('duplicada'))).toBe(true);
  });

  it('calcula USD usando la tasa BCV histórica del día de emisión de cada factura (RF-14)', () => {
    const history = [
      { fecha: '2026-11-19', promedio: 917.7751 },
      { fecha: '2026-11-20', promedio: 918.7662 },
      { fecha: '2026-11-25', promedio: 922.5637 },
    ];

    expect(toIsoDateYmd('19/11/2026')).toBe('2026-11-19');
    expect(lookupBcvRateInHistory(history, '2026-11-19')?.rate).toBe(917.78);
    // Fin de semana (22/11/2026 domingo) toma el último día hábil anterior (20/11/2026)
    expect(lookupBcvRateInHistory(history, '2026-11-22')?.rate).toBe(918.77);

    const fac1 = buildStructuredDocFromRawOcr({
      id: 'f1',
      filename: 'factura_oseo.jpeg',
      mimeType: 'image/jpeg',
      rawText: 'Factura Servicios Oseo\nTotal Bs. 211.089,40',
      bcvRate: 937.35,
      engineUsed: 'llama-4-scout',
    });
    fac1.bcvRateApplied = 917.78;

    const fac2 = buildStructuredDocFromRawOcr({
      id: 'f2',
      filename: 'factura_sanatrix.jpeg',
      mimeType: 'image/jpeg',
      rawText: 'Factura Clinica Sanatrix\nTotal Bs. 92.256,00',
      bcvRate: 937.35,
      engineUsed: 'llama-4-scout',
    });
    fac2.bcvRateApplied = 922.56;

    const totals = computeCaseTotals([fac1, fac2], 937.35);
    expect(totals.totalBs).toBe(303345.4);
    expect(totals.totalUsd).toBe(330);
  });

  it('aplica regla de 30 días continuos con excepción preoperatoria y agrupa por médico (RF-07, RF-12)', () => {
    const refDate = new Date(2026, 11, 9); // 09/12/2026
    expect(getDaysSinceDocumentDate('01/11/2026', refDate)).toBe(38);

    const oldInv = buildStructuredDocFromRawOcr({
      id: 'old1',
      filename: 'factura_vieja.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Factura Dr. Torres\nFecha: 01/11/2026\nTotal Bs. 5000',
      bcvRate: 900,
      engineUsed: 'heuristic',
    });
    oldInv.providerOrCenter = 'Dr. Ruben Torres';

    const otherDoc = buildStructuredDocFromRawOcr({
      id: 'd2',
      filename: 'oseo.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Grupo Oseo\nFecha: 19/11/2026\nTotal Bs. 9000',
      bcvRate: 900,
      engineUsed: 'heuristic',
    });
    otherDoc.providerOrCenter = 'Grupo Oseo';

    const groups = groupDocumentsByDoctorOrProvider([oldInv, otherDoc], 900);
    expect(groups).toHaveLength(2);

    const withoutEx = evaluateCrossChecks([oldInv], 'Salud / HCM', undefined, {
      preoperativeException: false,
      referenceDate: refDate,
    });
    expect(withoutEx.some((a) => a.type === 'warning' && a.title.includes('30 días'))).toBe(true);

    const withEx = evaluateCrossChecks([oldInv], 'Salud / HCM', undefined, {
      preoperativeException: true,
      referenceDate: refDate,
    });
    expect(withEx.some((a) => a.type === 'warning' && a.title.includes('30 días'))).toBe(false);
    expect(withEx.some((a) => a.type === 'info' && a.title.includes('preoperatoria'))).toBe(true);
  });

  it('detecta Nota de Entrega o falta de requisitos fiscales SENIAT sin bloquear (RF-10)', () => {
    const notaEntrega = buildStructuredDocFromRawOcr({
      id: 'ne1',
      filename: 'nota_entrega.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Factura / Nota de Entrega Total Bs. 1500',
      bcvRate: 937,
      engineUsed: 'llama-4-scout',
    });
    notaEntrega.category = 'Factura / Recibo';
    notaEntrega.isDeliveryNoteOrNonFiscal = true;

    const alertsNota = evaluateCrossChecks([notaEntrega], 'Salud / HCM');
    expect(
      alertsNota.some((a) => a.type === 'warning' && a.title.includes('Nota de Entrega')),
    ).toBe(true);

    const sinControl = buildStructuredDocFromRawOcr({
      id: 'sc1',
      filename: 'clinica.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Factura Clinica Total Bs. 5000',
      bcvRate: 937,
      engineUsed: 'llama-4-scout',
    });
    sinControl.category = 'Factura / Recibo';
    sinControl.issuerRif = '';
    sinControl.controlNumber = '';
    sinControl.hasWetPaidStamp = false;

    const alertsSeniat = evaluateCrossChecks([sinControl], 'Salud / HCM');
    expect(
      alertsSeniat.some((a) => a.type === 'warning' && a.detail.includes('RIF del emisor')),
    ).toBe(true);
    expect(
      alertsSeniat.some((a) => a.type === 'warning' && a.detail.includes('sello húmedo')),
    ).toBe(true);
  });

  it('valida exclusiones (RF-04), Carta Aval <= 7 días (RF-15/16), legibilidad (RF-06) y coherencia de consulta (RF-11)', () => {
    const refDate = new Date(2026, 11, 9); // 09/12/2026

    const informe = buildStructuredDocFromRawOcr({
      id: 'inf1',
      filename: 'informe.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Informe Médico\nFecha: 01/12/2026\nDiagnóstico: Lesión de rodilla derecha',
      bcvRate: 935,
      engineUsed: 'llama-4-scout',
    });
    informe.category = 'Informe Médico';
    informe.date = '01/12/2026';
    informe.diagnosisOrDetail = 'Lesión de rodilla derecha';

    const facturaConsulta = buildStructuredDocFromRawOcr({
      id: 'facC1',
      filename: 'consulta.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Factura Consulta Traumatología Total Bs. 4500',
      bcvRate: 935,
      engineUsed: 'llama-4-scout',
    });
    facturaConsulta.category = 'Factura / Recibo';
    facturaConsulta.date = '05/12/2026';
    facturaConsulta.diagnosisOrDetail = 'Consulta médica';
    facturaConsulta.isLegible = false;
    facturaConsulta.legibilityNote = 'Imagen borrosa en el monto';

    const presupuesto = buildStructuredDocFromRawOcr({
      id: 'pres1',
      filename: 'presupuesto_clinica.pdf',
      mimeType: 'application/pdf',
      rawText: 'Presupuesto quirúrgico Bs. 120000',
      bcvRate: 935,
      engineUsed: 'llama-4-scout',
    });
    presupuesto.category = 'Presupuesto / Cotización';
    presupuesto.date = '25/11/2026'; // 14 días (> 7 días)
    presupuesto.addressedToInsurer = false;

    const alerts = evaluateCrossChecks(
      [informe, facturaConsulta, presupuesto],
      'Salud / HCM',
      undefined,
      {
        referenceDate: refDate,
        caseType: 'Carta Aval',
        exclusions: [
          { id: 'ex1', condition: 'Rodilla', type: 'Permanente' },
          { id: 'ex2', condition: 'Amigdalitis', type: 'Temporal', endDate: '01/11/2026' },
        ],
      },
    );

    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('Exclusión permanente'))).toBe(true);
    expect(alerts.some((a) => a.type === 'success' && a.title.includes('Exclusión temporal vencida'))).toBe(true);
    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('baja legibilidad'))).toBe(true);
    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('difiere del Informe Médico'))).toBe(true);
    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('Presupuesto vencido'))).toBe(true);
    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('no dirigido a la aseguradora'))).toBe(true);

    const comms = buildClientCommunications({
      patientName: 'Pedro Rojas',
      cedulaRif: 'V-13833845',
      ramo: 'Salud / HCM',
      insurer: 'Seguros Mercantil',
      eventDate: '01/12/2026',
      diagnosisOrReason: 'Lesión de rodilla',
      bcvRate: 935,
      ticketNumber: 'TK-99',
      caseType: 'Carta Aval',
      documents: [informe, presupuesto],
    });
    expect(comms.emailSubject).toContain('Carta Aval');
    expect(comms.emailSubject).toContain('TK-99');
    expect(comms.reconsiderationLetter).toContain('Reconsideración');
  });

  it('filtra aseguradoras venezolanas por subcadena e insensible a acentos (filterInsurers)', () => {
    expect(filterInsurers('map')).toContain('Mapfre La Seguridad');
    expect(filterInsurers('piramide')).toContain('Seguros Pirámide');
    expect(filterInsurers('mercantil')).toEqual(['Seguros Mercantil']);
    expect(filterInsurers('')).toHaveLength(VENEZUELA_INSURERS.length);
  });

  it('pre-evalúa cobertura del siniestro contra pólizas (deducible, estado y exclusiones)', () => {
    const doc = buildStructuredDocFromRawOcr({
      id: 'd-pol-1',
      filename: 'consulta.jpg',
      mimeType: 'image/jpeg',
      rawText: 'Informe Médico: Dolor de hombro derecho',
      bcvRate: 900,
      engineUsed: 'heuristic',
    });
    doc.category = 'Informe Médico';
    doc.diagnosisOrDetail = 'Dolor de hombro derecho';

    const alerts = evaluateCrossChecks([doc], 'Salud / HCM', undefined, {
      caseTotalUsd: 120,
      policies: [
        {
          id: 'pol-1',
          insuredId: 'ins-1',
          insurer: 'Seguros Mercantil',
          ramo: 'Salud / HCM',
          policyNumber: 'POL-100',
          insuredSumUsd: 50000,
          deductibleUsd: 500,
          status: 'Vigente',
          exclusions: [{ id: 'ex-p1', condition: 'Hombro', type: 'Permanente' }],
        },
        {
          id: 'pol-2',
          insuredId: 'ins-1',
          insurer: 'Mapfre La Seguridad',
          ramo: 'Salud / HCM',
          policyNumber: 'POL-200',
          status: 'Vencida',
          exclusions: [],
        },
      ],
    });

    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('deducible'))).toBe(true);
    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('Vencida'))).toBe(true);
    expect(alerts.some((a) => a.type === 'warning' && a.title.includes('Exclusión permanente'))).toBe(true);
  });

  it('parsea cuadro de póliza venezolano (HCAP, suma 100,000.00, vigencia, trimestral y anexos de exclusión)', () => {
    const aiParsed = PolicyOcrExtractionSchema.parse({
      insurer: 'Seguros La Internacional',
      ramo: 'SALUD INDIVIDUAL',
      policyNumber: 'HCAP-150102-23015',
      insuredSumUsd: '100,000.00',
      deductibleUsd: '2,500.00',
      paymentFrequency: 'TRIMESTRAL',
      startDate: '13/07/2026',
      renewalDate: '13/07/2027',
      exclusions: [{ condition: 'Anexo A-950146', type: 'PERMANENTE' }],
      dependents: [{ fullName: 'CARLOS ISRAEL CEDEÑO', cedulaRif: 'V-19560012-0', relationship: '0005 HIJO' }],
    });
    expect(aiParsed.insuredSumUsd).toBe(100000);
    expect(aiParsed.deductibleUsd).toBe(2500);
    expect(aiParsed.paymentFrequency).toBe('Trimestral');
    expect(aiParsed.dependents[0]?.relationship).toBe('Hijo/a');
    expect(aiParsed.exclusions[0]?.type).toBe('Permanente');

    const fallback = buildHeuristicPolicyFallback(
      `LA INTERNACIONAL DE SEGUROS\nN° de Póliza: HCAP-150102-23015\nVIGENCIA DE LA PÓLIZA\nDesde 13/07/2026 a las 12:00m Hasta: 13/07/2027 a las 12:00m\nForma Pago de Prima: TRIMESTRAL\n0076-001-HOSPITALIZACIÓN Y CIRUGÍA 100,000.00 0.00 2,500.00\nA-950146 ANEXO DE EXCLUSION, A-95249 EXCLUSIONES TEMPORALES, A-925248 PLAZO DE ESPERA`,
      'Cuadro_Poliza_Salud.pdf',
    );
    expect(fallback.insurer).toBe('Seguros La Internacional');
    expect(fallback.policyNumber).toBe('HCAP-150102-23015');
    expect(fallback.startDate).toBe('13/07/2026');
    expect(fallback.renewalDate).toBe('13/07/2027');
    expect(fallback.paymentFrequency).toBe('Trimestral');
    expect(fallback.insuredSumUsd).toBe(100000);
    expect(fallback.exclusions.length).toBeGreaterThanOrEqual(2);
  });
});
