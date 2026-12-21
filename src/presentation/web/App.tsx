import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CartaAvalTarget,
  CaseRecord,
  CaseStatus,
  DocumentCategory,
  ExclusionItem,
  ExtractedDocument,
  InsuredRecord,
  OcrEngineMode,
  RamoType,
} from '../../shared/schemas';
import { DEFAULT_TEMPLATES, type RamoTemplate } from '../../core/templates';
import {
  buildClientCommunications,
  buildWhatsappClientMessage,
  computeCaseTotals,
  consolidateBatchSummary,
  convertBsToUsd,
  evaluateCrossChecks,
  extractCandidateIdentities,
  findMatchingCaseByCedula,
  formatBs,
  formatUsd,
  getMissingRequiredDocs,
  groupDocumentsByDoctorOrProvider,
  mergeDocumentsIntoCase,
  normalizeCedulaRif,
} from '../../core/venezuela-helpers';
import {
  checkSupabaseHealth,
  deleteCaseFromSupabase,
  deleteDocumentFromSupabase,
  getCurrentBrokerSession,
  listCasesFromSupabase,
  listInsuredFromSupabase,
  onBrokerAuthChange,
  registerOrUpdateInsured,
  saveCaseToSupabase,
  signInBroker,
  signOutBroker,
  signUpBroker,
  uploadFileToSupabaseStorage,
  type BrokerSessionInfo,
  type SupabaseSyncStatus,
} from '../../infrastructure/supabase/repositories';
import { generateUnifiedExpedientePdf } from '../../infrastructure/exporters/pdf-exporter';
import { buildExpedienteExcelXml } from '../../infrastructure/exporters/excel-exporter';
import { prepareFileForOcr } from './image-utils';

const DOCUMENT_CATEGORIES: DocumentCategory[] = [
  'Cédula de Identidad',
  'Informe Médico',
  'Récipe / Orden Médica',
  'Análisis / Examen',
  'Factura / Recibo',
  'Carnet / Licencia',
  'Presupuesto / Cotización',
  'Soporte General',
];

const DEMO_SAMPLE_DOCS: ExtractedDocument[] = [
  {
    id: 'demo-doc-1',
    filename: 'cedula_pedro_whatsapp.jpg',
    mimeType: 'image/jpeg',
    category: 'Cédula de Identidad',
    personName: 'Pedro Luis Salazar Rojas',
    cedulaRif: 'V-19882410',
    birthDate: '09/11/1991',
    date: '05/12/2026',
    providerOrCenter: 'SAIME Venezuela',
    diagnosisOrDetail: 'Cédula verificada · Nac: 09/11/1991',
    rawOcrText:
      'REPÚBLICA BOLIVARIANA DE VENEZUELA\nCÉDULA DE IDENTIDAD V-19.882.410\nAPELLIDOS: SALAZAR ROJAS\nNOMBRES: PEDRO LUIS\nF. NACIMIENTO: 09/11/1991',
    ocrEngineUsed: 'demo-sample',
    items: [],
    totalBs: 0,
  },
  {
    id: 'demo-doc-2',
    filename: 'informe_gastroenterologia.jpg',
    mimeType: 'image/jpeg',
    category: 'Informe Médico',
    personName: 'Pedro Luis Salazar',
    cedulaRif: 'V-19882410',
    date: '05/12/2026',
    providerOrCenter: 'Dra. Elena Méndez · CMDLT',
    diagnosisOrDetail:
      'Gastritis aguda erosiva + Helicobacter pylori (+). Indica Esomeprazol 40mg y Claritromicina 500mg.',
    rawOcrText:
      'CENTRO MÉDICO DOCENTE LA TRINIDAD\nPaciente: Pedro Luis Salazar (CI V-19.882.410)\nFecha: 05/12/2026\nIDX: Gastritis aguda erosiva.\nPlan: Esomeprazol 40mg OD, Claritromicina 500mg c/12h.',
    ocrEngineUsed: 'demo-sample',
    items: [],
    totalBs: 0,
  },
  {
    id: 'demo-doc-3',
    filename: 'resultado_laboratorio.pdf',
    mimeType: 'application/pdf',
    category: 'Análisis / Examen',
    personName: 'Pedro Luis Salazar',
    cedulaRif: 'V-19882410',
    date: '05/12/2026',
    providerOrCenter: 'Laboratorio Clínico La Trinidad',
    diagnosisOrDetail: 'Antígeno Helicobacter Pylori: POSITIVO · Hematología normal.',
    rawOcrText:
      'LABORATORIO CLÍNICO LA TRINIDAD\nAntígeno H. Pylori: POSITIVO\nHemoglobina: 14.6 g/dL',
    ocrEngineUsed: 'demo-sample',
    items: [],
    totalBs: 0,
  },
  {
    id: 'demo-doc-4',
    filename: 'recibo_farmatodo_y_consulta.jpg',
    mimeType: 'image/jpeg',
    category: 'Factura / Recibo',
    personName: 'Pedro Luis Salazar',
    cedulaRif: 'V-19882410',
    date: '05/12/2026',
    providerOrCenter: 'Consultorio + Farmatodo',
    diagnosisOrDetail: 'Consulta especializada + medicamentos + artículo personal',
    rawOcrText:
      'Consulta Gastroenterología: Bs. 3.870,00\nEsomeprazol + Claritromicina: Bs. 1.935,00\nProtector Solar FPS 50: Bs. 1.225,50',
    ocrEngineUsed: 'demo-sample',
    items: [
      { id: 'it-1', concept: 'Consulta Gastroenterología', amountBs: 3870, included: true },
      {
        id: 'it-2',
        concept: 'Esomeprazol 40mg + Claritromicina 500mg',
        amountBs: 1935,
        included: true,
      },
      {
        id: 'it-3',
        concept: 'Protector Solar FPS 50',
        amountBs: 1225.5,
        included: false,
      },
    ],
    totalBs: 7030.5,
  },
];

export function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const addMoreInputRef = useRef<HTMLInputElement | null>(null);

  const [bcvRate, setBcvRate] = useState<number>(64.5);
  const [globalView, setGlobalView] = useState<'main' | 'crm' | 'templates'>('main');
  const [stageMode, setStageMode] = useState<'dropzone' | 'case'>('dropzone');
  const [detailTab, setDetailTab] = useState<'cruce' | 'docs' | 'montos' | 'pdf'>('cruce');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [pdfMode, setPdfMode] = useState<'all' | 'medical_only'>('all');
  const [engineMode, setEngineMode] = useState<OcrEngineMode>('auto');
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [highContrast, setHighContrast] = useState<boolean>(false);

  const [supabaseStatus, setSupabaseStatus] = useState<SupabaseSyncStatus>({
    connected: false,
    schemaReady: false,
  });
  const [insuredList, setInsuredList] = useState<InsuredRecord[]>([]);
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string>('');
  const [selectedDocIdx, setSelectedDocIdx] = useState<number>(0);
  const [sidebarSearch, setSidebarSearch] = useState<string>('');
  const [templates, setTemplates] = useState<RamoTemplate[]>(DEFAULT_TEMPLATES);

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progressLabel, setProgressLabel] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string>('');
  const [quickInsurerInput, setQuickInsurerInput] = useState<string>('Seguros Mercantil');
  const [brokerSession, setBrokerSession] = useState<BrokerSessionInfo | null>(null);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authEmail, setAuthEmail] = useState<string>('');
  const [authPassword, setAuthPassword] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);
  const [commTemplate, setCommTemplate] = useState<'whatsapp' | 'email' | 'reconsideration'>(
    'whatsapp',
  );
  const [showPolicyModal, setShowPolicyModal] = useState<boolean>(false);
  const [policySeniority, setPolicySeniority] = useState<string>('');
  const [policyPrevInsurer, setPolicyPrevInsurer] = useState<string>('');
  const [policyEmissionRef, setPolicyEmissionRef] = useState<string>('');
  const [policyIssuedRef, setPolicyIssuedRef] = useState<string>('');
  const [policyExclusions, setPolicyExclusions] = useState<ExclusionItem[]>([]);
  const [newExclCond, setNewExclCond] = useState<string>('');
  const [newExclType, setNewExclType] = useState<'Permanente' | 'Temporal'>('Permanente');
  const [newExclEndDate, setNewExclEndDate] = useState<string>('');
  const [newCartaTarget, setNewCartaTarget] = useState<string>('');
  const [newCartaAmount, setNewCartaAmount] = useState<string>('');
  const [deleteTarget, setDeleteTarget] = useState<
    | { type: 'case'; caseRecord: CaseRecord }
    | { type: 'document'; docIndex: number; doc: ExtractedDocument }
    | null
  >(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/bcv-rate');
        if (res.ok) {
          const json = (await res.json()) as { rate?: number };
          if (typeof json.rate === 'number' && json.rate > 0) {
            setBcvRate(json.rate);
          }
        }
      } catch {
        // Mantiene tasa por defecto editable
      }

      const health = await checkSupabaseHealth();
      setSupabaseStatus(health);
      if (health.schemaReady) {
        const currentSession = await getCurrentBrokerSession();
        setBrokerSession(currentSession);
        const [dbInsured, dbCases] = await Promise.all([
          listInsuredFromSupabase(),
          listCasesFromSupabase(),
        ]);
        setInsuredList(dbInsured);
        setCases(dbCases);
        if (dbCases.length > 0) {
          setActiveCaseId(dbCases[0].id);
          setStageMode('case');
        }
      }
    })();

    const unsubscribe = onBrokerAuthChange((nextSession) => {
      setBrokerSession(nextSession);
      void (async () => {
        const [dbInsured, dbCases] = await Promise.all([
          listInsuredFromSupabase(),
          listCasesFromSupabase(),
        ]);
        setInsuredList(dbInsured);
        setCases(dbCases);
        setActiveCaseId(dbCases[0]?.id ?? '');
        setStageMode(dbCases.length > 0 ? 'case' : 'dropzone');
      })();
    });

    return unsubscribe;
  }, []);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? cases[0] ?? null,
    [cases, activeCaseId],
  );

  const matchingInsured = useMemo(() => {
    if (!activeCase?.cedulaRif) return null;
    const norm = normalizeCedulaRif(activeCase.cedulaRif) || activeCase.cedulaRif;
    return insuredList.find((i) => i.cedulaRif === norm) ?? null;
  }, [activeCase, insuredList]);

  const filteredSidebarCases = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter(
      (c) =>
        c.patientName.toLowerCase().includes(q) ||
        c.cedulaRif.toLowerCase().includes(q) ||
        c.ramo.toLowerCase().includes(q) ||
        c.diagnosisOrReason.toLowerCase().includes(q),
    );
  }, [cases, sidebarSearch]);

  function notify(msg: string) {
    setToastMessage(msg);
  }

  async function processUploadedFiles(fileList: FileList | File[], appendToCurrent: boolean) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setIsProcessing(true);
    const targetCaseId =
      appendToCurrent && activeCase ? activeCase.id : crypto.randomUUID();
    try {
      setProgressLabel(`Preparando y leyendo ${files.length} archivo(s) en paralelo...`);
      const preparedGroups = await Promise.all(
        files.map(async (file) => {
          const storagePath = supabaseStatus.schemaReady
            ? await uploadFileToSupabaseStorage(file, targetCaseId)
            : undefined;
          const items = await prepareFileForOcr(file);
          return items.map((item) => ({ item, storagePath }));
        }),
      );

      const flatItems = preparedGroups.flat();
      setProgressLabel(`Extrayendo datos de ${flatItems.length} página(s)/documento(s)...`);

      // Limitar concurrencia a 3 llamadas simultáneas para evitar rate-limits en lotes grandes
      const extractedDocs: ExtractedDocument[] = new Array(flatItems.length);
      let cursor = 0;
      const concurrency = Math.min(3, flatItems.length);

      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          while (cursor < flatItems.length) {
            const idx = cursor;
            cursor += 1;
            const { item, storagePath } = flatItems[idx];
            setProgressLabel(
              `Leyendo (${idx + 1}/${flatItems.length}): ${item.filename}...`,
            );

            const apiRes = await fetch('/api/ocr/extract', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                filename: item.filename,
                mimeType: item.mimeType,
                base64Data: item.base64Data,
                preExtractedText: item.preExtractedText,
                bcvRate,
                engineMode,
              }),
            });

            if (!apiRes.ok) {
              throw new Error(`Error al leer ${item.filename}`);
            }

            const payload = (await apiRes.json()) as { document: ExtractedDocument };
            extractedDocs[idx] = {
              ...payload.document,
              previewDataUrl: item.previewDataUrl,
              storagePath,
            };
          }
        }),
      );

      if (appendToCurrent && activeCase) {
        const updatedCase = mergeDocumentsIntoCase(activeCase, extractedDocs, templates);
        setCases((prev) => prev.map((c) => (c.id === updatedCase.id ? updatedCase : c)));
        setSelectedDocIdx(updatedCase.documents.length - 1);
        if (supabaseStatus.schemaReady) await saveCaseToSupabase(updatedCase);
        notify(`Se agregaron ${extractedDocs.length} documento(s) al caso.`);
      } else {
        const summary = consolidateBatchSummary(extractedDocs);
        const known = insuredList.find((ins) => ins.cedulaRif === summary.cedulaRif);
        const existingCase = findMatchingCaseByCedula(cases, summary.cedulaRif);

        if (existingCase) {
          const mergedCase = mergeDocumentsIntoCase(
            {
              ...existingCase,
              insuredId: existingCase.insuredId ?? known?.id ?? null,
            },
            extractedDocs,
            templates,
          );
          setCases((prev) => prev.map((c) => (c.id === mergedCase.id ? mergedCase : c)));
          setActiveCaseId(mergedCase.id);
          setSelectedDocIdx(mergedCase.documents.length - 1);
          setStageMode('case');
          if (supabaseStatus.schemaReady) {
            await saveCaseToSupabase(mergedCase);
          }
          notify(
            `Cédula ${mergedCase.cedulaRif} ya registrada (${mergedCase.patientName}): se agregaron ${extractedDocs.length} documento(s) a su expediente.`,
          );
          return;
        }

        const { missing } = getMissingRequiredDocs(extractedDocs, summary.ramo, templates);

        const newCase: CaseRecord = {
          id: targetCaseId,
          insuredId: known?.id ?? null,
          patientName: known?.fullName || summary.patientName,
          cedulaRif: summary.cedulaRif,
          ramo: known?.primaryRamo || summary.ramo,
          insurer: known?.defaultInsurer || 'Por asignar',
          eventDate: summary.eventDate,
          centerOrDoctor: summary.centerOrDoctor,
          diagnosisOrReason: summary.diagnosisOrReason,
          bcvRate,
          status: missing.length === 0 ? 'Listo para Aseguradora' : 'Faltan Recaudos',
          documents: extractedDocs,
          createdAt: new Date().toISOString(),
        };

        setCases((prev) => [newCase, ...prev]);
        setActiveCaseId(newCase.id);
        setSelectedDocIdx(0);
        setStageMode('case');

        if (supabaseStatus.schemaReady) {
          await saveCaseToSupabase(newCase);
        }

        if (known) {
          notify(`Asegurado ${known.fullName} (${known.cedulaRif}) reconocido automáticamente.`);
        } else if (newCase.cedulaRif) {
          notify(
            `Cédula nueva detectada (${newCase.cedulaRif}). Puedes agregar al asegurado en 1 clic.`,
          );
        } else {
          notify('Documentos leídos correctamente. Revisa o completa la cédula si no era visible.');
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ocurrió un error al procesar los archivos.');
    } finally {
      setIsProcessing(false);
      setProgressLabel('');
    }
  }

  async function loadDemoCase() {
    const demoId = crypto.randomUUID();
    const summary = consolidateBatchSummary(DEMO_SAMPLE_DOCS);
    const demoCase: CaseRecord = {
      id: demoId,
      insuredId: null,
      patientName: summary.patientName,
      cedulaRif: summary.cedulaRif,
      ramo: 'Salud / HCM',
      insurer: 'Seguros Mercantil',
      eventDate: summary.eventDate,
      centerOrDoctor: summary.centerOrDoctor,
      diagnosisOrReason: summary.diagnosisOrReason,
      bcvRate,
      status: 'Faltan Recaudos',
      documents: DEMO_SAMPLE_DOCS.map((d) => ({ ...d, id: crypto.randomUUID() })),
      createdAt: new Date().toISOString(),
    };

    setCases((prev) => [demoCase, ...prev]);
    setActiveCaseId(demoCase.id);
    setSelectedDocIdx(0);
    setStageMode('case');
    if (supabaseStatus.schemaReady) {
      await saveCaseToSupabase(demoCase);
    }
    notify('Caso de ejemplo cargado. Prueba agregar al asegurado, excluir ítems o exportar PDF/Excel.');
  }

  async function handleConfirmAddInsured() {
    if (!activeCase || !activeCase.cedulaRif) {
      notify('Escribe primero un número de Cédula o RIF válido en la ficha del caso.');
      return;
    }

    const saved = await registerOrUpdateInsured({
      cedulaRif: activeCase.cedulaRif,
      fullName: activeCase.patientName,
      defaultInsurer: quickInsurerInput,
      primaryRamo: activeCase.ramo,
    });

    const record: InsuredRecord = saved ?? {
      id: crypto.randomUUID(),
      cedulaRif: normalizeCedulaRif(activeCase.cedulaRif) || activeCase.cedulaRif,
      fullName: activeCase.patientName,
      defaultInsurer: quickInsurerInput,
      primaryRamo: activeCase.ramo,
    };

    setInsuredList((prev) => [
      record,
      ...prev.filter((i) => i.cedulaRif !== record.cedulaRif),
    ]);

    const updatedCase: CaseRecord = {
      ...activeCase,
      insuredId: record.id,
      insurer: quickInsurerInput || activeCase.insurer,
    };
    setCases((prev) => prev.map((c) => (c.id === updatedCase.id ? updatedCase : c)));
    if (supabaseStatus.schemaReady) {
      await saveCaseToSupabase(updatedCase);
    }
    notify(`¡${record.fullName} (${record.cedulaRif}) guardado en tu Cartera de Asegurados!`);
  }

  async function updateActiveCase(mutator: (current: CaseRecord) => CaseRecord) {
    if (!activeCase) return;
    const updated = mutator(activeCase);
    setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (supabaseStatus.schemaReady) {
      await saveCaseToSupabase(updated);
    }
  }

  async function handleDownloadPdf(mode: 'all' | 'medical_only' = pdfMode) {
    if (!activeCase) return;
    const bytes = await generateUnifiedExpedientePdf({ ...activeCase, bcvRate }, mode);
    const safeBytes = new Uint8Array(bytes.byteLength);
    safeBytes.set(bytes);
    const blob = new Blob([safeBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const suffix = mode === 'medical_only' ? '_Medicos' : '';
    link.download = `Expediente_${activeCase.cedulaRif || 'Caso'}${suffix}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
    notify(
      mode === 'medical_only'
        ? 'PDF médico (sin facturas) descargado correctamente.'
        : 'PDF único comprimido descargado correctamente.',
    );
  }

  function handleDownloadExcel() {
    if (!activeCase) return;
    const xml = buildExpedienteExcelXml({ ...activeCase, bcvRate });
    const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Relacion_${activeCase.cedulaRif || 'SegurOCR'}.xls`;
    link.click();
    URL.revokeObjectURL(url);
    notify('Archivo Excel de 3 hojas descargado correctamente.');
  }

  function handleCopyWhatsapp() {
    if (!activeCase) return;
    const msg = buildWhatsappClientMessage({ ...activeCase, bcvRate }, templates);
    void navigator.clipboard?.writeText(msg);
    notify('Mensaje copiado al portapapeles listo para pegar en WhatsApp.');
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;

    if (deleteTarget.type === 'case') {
      const target = deleteTarget.caseRecord;
      if (supabaseStatus.schemaReady) {
        await deleteCaseFromSupabase(target);
      }
      const remaining = cases.filter((c) => c.id !== target.id);
      setCases(remaining);
      if (activeCaseId === target.id) {
        if (remaining.length > 0) {
          setActiveCaseId(remaining[0].id);
          setSelectedDocIdx(0);
        } else {
          setActiveCaseId('');
          setStageMode('dropzone');
        }
      }
      setDeleteTarget(null);
      notify(`Caso de "${target.patientName}" eliminado de forma segura.`);
      return;
    }

    if (deleteTarget.type === 'document' && activeCase) {
      const { docIndex, doc } = deleteTarget;
      if (supabaseStatus.schemaReady) {
        await deleteDocumentFromSupabase(doc.id, doc.storagePath);
      }
      const remainingDocs = activeCase.documents.filter((_, idx) => idx !== docIndex);
      const updated: CaseRecord = { ...activeCase, documents: remainingDocs };
      setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setSelectedDocIdx(Math.max(0, docIndex - 1));
      setDeleteTarget(null);
      notify(`Archivo "${doc.filename}" eliminado del caso.`);
    }
  }

  const activeTotals = activeCase
    ? computeCaseTotals(activeCase.documents, bcvRate)
    : { totalBs: 0, totalUsd: 0 };

  const activeChecklist = activeCase
    ? getMissingRequiredDocs(activeCase.documents, activeCase.ramo, templates)
    : { required: [], present: new Set<DocumentCategory>(), missing: [] };

  const identityCandidates = activeCase
    ? extractCandidateIdentities(activeCase.documents)
    : [];

  const doctorGroups = activeCase
    ? groupDocumentsByDoctorOrProvider(activeCase.documents, bcvRate)
    : [];

  const activeAlerts = activeCase
    ? evaluateCrossChecks(activeCase.documents, activeCase.ramo, templates, {
        cedulaRif: activeCase.cedulaRif,
        titularCedula: activeCase.titularCedula,
        titularName: activeCase.titularName,
        preoperativeException: activeCase.preoperativeException,
        caseType: activeCase.caseType ?? 'Reembolso',
        exclusions: matchingInsured?.exclusions,
      })
    : [];

  const selectedDoc =
    activeCase?.documents[selectedDocIdx] ?? activeCase?.documents[0] ?? null;

  return (
    <div className={`max-w-7xl mx-auto p-3 sm:p-5 space-y-6 text-lg ${highContrast ? 'bg-black text-white border border-gray-700' : 'bg-white text-slate-900 border border-slate-200'}`}>
      {/* HEADER */}
      <header className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
            SO
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-bold text-base text-slate-900 truncate">
                SegurOCR Venezuela
              </h1>
              <span
                className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                  supabaseStatus.schemaReady
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {supabaseStatus.schemaReady
                  ? 'Supabase Conectado ✓'
                  : 'Modo Local (Falta correr SQL en Supabase)'}
              </span>
            </div>
            <p className="text-xs text-slate-500 truncate">
              Suelta fotos/PDFs → detecta cédula → extrae fecha, diagnóstico y costos Bs./USD
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
            <span className="text-slate-600 font-medium">BCV:</span>
            <input
              type="number"
              step="0.01"
              min="1"
              value={bcvRate}
              onChange={(e) => {
                const v = Number.parseFloat(e.target.value);
                if (Number.isFinite(v) && v > 0) setBcvRate(v);
              }}
              className="w-18 bg-white border border-slate-300 rounded px-1.5 py-0.5 font-mono font-semibold text-slate-900"
            />
            <span className="text-slate-500">Bs/$</span>
          </div>

          <button
            type="button"
            onClick={() => setGlobalView('main')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              globalView === 'main'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Mesa Principal
          </button>
          <button
            type="button"
            onClick={() => setGlobalView('crm')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              globalView === 'crm'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Tabla CRM ({cases.length})
          </button>
          <button
            type="button"
            onClick={() => setGlobalView('templates')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              globalView === 'templates'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Plantillas
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            ⚙ Motor OCR
          </button>
          <button
            type="button"
            onClick={() => setShowPrivacyModal(true)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            🔒 Privacidad
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthError('');
              setShowAuthModal(true);
            }}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
              brokerSession
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                : 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
            }`}
            title={
              brokerSession
                ? `Espacio privado activo: ${brokerSession.email}`
                : 'Inicia sesión para aislar tu cartera y casos por corredor'
            }
          >
            {brokerSession ? `👤 ${brokerSession.email.split('@')[0]}` : '👤 Cuenta Privada'}
          </button>
          <button
            type="button"
            onClick={() => setHighContrast(!highContrast)}
            className="px-2 py-1.5 rounded bg-gray-100 text-gray-800 hover:bg-gray-200"
            aria-label="Toggle modo mayor"
          >
            🌙/☀️
          </button>
        </div>
      </header>

      {/* AVISO SI FALTA CORRER EL SQL EN SUPABASE */}
      {!supabaseStatus.schemaReady && supabaseStatus.errorHint && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Aviso Supabase:</strong> {supabaseStatus.errorHint} (Mientras tanto puedes probar todo en pantalla sin bloqueos).
          </span>
        </div>
      )}

      {/* TOAST */}
      {toastMessage && (
        <div className="bg-blue-50 border border-blue-200 text-blue-950 rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-3">
          <span className="font-medium">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage('')}
            className="font-bold text-blue-700 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* VISTA PRINCIPAL ESTILO WHATSAPP WEB                               */}
      {/* ================================================================= */}
      {globalView === 'main' && (
        <main className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* BARRA IZQUIERDA */}
          <aside className="lg:col-span-4 xl:col-span-3 bg-white border border-slate-200 rounded-xl p-3 space-y-3 self-start shadow-xs">
            <button
              type="button"
              onClick={() => setStageMode('dropzone')}
              className="w-full bg-blue-600 text-white py-2.5 px-3 rounded-lg text-xs font-bold hover:bg-blue-700 transition cursor-pointer"
            >
              + Cargar Documentos Nuevos
            </button>

            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder="Buscar asegurado o cédula..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
            />

            <div className="flex items-center justify-between text-xs text-slate-500 px-1">
              <span className="font-semibold uppercase">Casos Recientes</span>
              <span className="font-mono">{filteredSidebarCases.length}</span>
            </div>

            <div className="space-y-1.5 max-h-[520px] overflow-y-auto">
              {filteredSidebarCases.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  Aún no hay casos cargados. Suelta tus primeros archivos a la derecha.
                </p>
              ) : (
                filteredSidebarCases.map((c) => {
                  const isActive = stageMode === 'case' && activeCase?.id === c.id;
                  const ready =
                    c.status === 'Listo para Aseguradora' || c.status === 'Enviado';
                  return (
                    <div
                      key={c.id}
                      onClick={() => {
                        setActiveCaseId(c.id);
                        setSelectedDocIdx(0);
                        setStageMode('case');
                      }}
                      className={`p-2.5 rounded-lg border cursor-pointer transition ${
                        isActive
                          ? 'bg-blue-50 border-blue-500'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold truncate text-slate-900">
                          {c.patientName}
                        </span>
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            ready ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-500 mt-0.5">
                        <span className="font-mono">{c.cedulaRif || 'Sin CI'}</span>
                        <span>{c.ramo}</span>
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {c.diagnosisOrReason}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* PANEL DERECHO */}
          <section className="lg:col-span-8 xl:col-span-9 space-y-4">
            {/* CAJA DE CARGA SIN FORMULARIOS */}
            {(stageMode === 'dropzone' || !activeCase) && (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files.length > 0) {
                    void processUploadedFiles(e.dataTransfer.files, false);
                  }
                }}
                className="bg-white border-2 border-dashed border-blue-400 rounded-xl p-8 text-center space-y-4 shadow-xs"
              >
                <span className="inline-block px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold">
                  Cero registro manual · Todos los ramos
                </span>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 max-w-xl mx-auto">
                  Arrastra aquí las fotos de WhatsApp o PDFs del cliente
                </h2>
                <p className="text-xs text-slate-500 max-w-xl mx-auto">
                  Sube Cédula, Informe Médico, Récipe, Exámenes, Facturas o Presupuestos. El sistema lee todo gratis con <strong>Unlimited-OCR / Workers AI</strong>, detecta si la cédula es nueva y extrae fechas, diagnósticos y montos Bs./USD.
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.txt"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) {
                      void processUploadedFiles(e.target.files, false);
                      e.target.value = '';
                    }
                  }}
                />

                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => fileInputRef.current?.click()}
                    className="bg-blue-600 text-white px-5 py-2.5 rounded-lg text-xs font-bold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                  >
                    {isProcessing
                      ? 'Procesando documentos...'
                      : 'Seleccionar Fotos o PDFs Reales de tu PC'}
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => void loadDemoCase()}
                    className="bg-slate-100 text-slate-800 border border-slate-300 px-4 py-2.5 rounded-lg text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                  >
                    Cargar Caso Demo Completo (Probar en 1 clic)
                  </button>
                </div>

                {isProcessing && (
                  <div className="max-w-md mx-auto pt-3 text-xs text-blue-700 font-medium">
                    ⏳ {progressLabel}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 text-left max-w-2xl mx-auto">
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-[11px]">
                    <div className="font-bold text-slate-800">Tasa BCV por fecha de emisión</div>
                    <div className="text-slate-500">
                      Calcula Bs./USD exacto según el día de cada factura.
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-[11px]">
                    <div className="font-bold text-slate-800">Auditoría SENIAT · 30d · Cartas Avales</div>
                    <div className="text-slate-500">
                      Detecta notas de entrega, vencimientos y exclusiones antes de enviar.
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-[11px]">
                    <div className="font-bold text-slate-800">Privacidad y Borrado 1-Clic</div>
                    <div className="text-slate-500">
                      Cuenta privada aislada por corredor y eliminación definitiva inmediata.
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* VISTA DEL CASO ACTIVO */}
            {stageMode === 'case' && activeCase && (
              <div className="space-y-4">
                {/* 1. BANNER DE AUTO-DETECCIÓN DE CÉDULA */}
                {!matchingInsured && (
                  <div className="bg-amber-50 border-l-4 border-amber-500 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 text-xs">
                      <div className="font-bold text-amber-800 uppercase">
                        {activeCase.cedulaRif
                          ? `Nueva Cédula Detectada (${activeCase.cedulaRif})`
                          : 'Persona no vinculada a Cartera'}
                      </div>
                      <div className="text-sm font-bold text-slate-900">
                        {activeCase.patientName} no está en tu Cartera de Asegurados. ¿Agregar en 1 clic?
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        type="text"
                        value={quickInsurerInput}
                        onChange={(e) => setQuickInsurerInput(e.target.value)}
                        placeholder="Aseguradora (ej. Mercantil)"
                        className="bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleConfirmAddInsured()}
                        className="bg-blue-600 text-white px-3.5 py-2 rounded-lg text-xs font-bold hover:bg-blue-700 cursor-pointer"
                      >
                        ✓ Sí, Agregar Asegurado
                      </button>
                    </div>
                  </div>
                )}

                {/* 2. FICHA EJECUTIVA BÁSICA */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="space-y-1 flex-1 min-w-[220px]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <select
                          value={activeCase.ramo}
                          onChange={(e) =>
                            void updateActiveCase((c) => ({
                              ...c,
                              ramo: e.target.value as RamoType,
                            }))
                          }
                          className="text-xs px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-semibold border border-blue-200"
                        >
                          <option value="Salud / HCM">Salud / HCM</option>
                          <option value="Automóvil">Automóvil</option>
                          <option value="Patrimonial / Pólizas">Patrimonial / Pólizas</option>
                        </select>
                        <select
                          value={activeCase.caseType ?? 'Reembolso'}
                          onChange={(e) =>
                            void updateActiveCase((c) => ({
                              ...c,
                              caseType: e.target.value as 'Reembolso' | 'Carta Aval',
                            }))
                          }
                          className="bg-slate-100 border border-slate-300 rounded px-2 py-0.5 text-xs font-semibold text-slate-700"
                          title="Tipo de trámite"
                        >
                          <option value="Reembolso">Reembolso</option>
                          <option value="Carta Aval">Carta Aval</option>
                        </select>
                        <span className="text-xs text-slate-500">
                          {matchingInsured ? '✓ En Cartera de Asegurados' : 'Lectura reciente'}
                        </span>
                        {matchingInsured && (
                          <button
                            type="button"
                            onClick={() => {
                              setPolicySeniority(matchingInsured.seniority ?? '');
                              setPolicyPrevInsurer(matchingInsured.previousInsurer ?? '');
                              setPolicyEmissionRef(matchingInsured.emissionFormRef ?? '');
                              setPolicyIssuedRef(matchingInsured.issuedPolicyRef ?? '');
                              setPolicyExclusions(matchingInsured.exclusions ?? []);
                              setShowPolicyModal(true);
                            }}
                            className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[11px] font-semibold hover:bg-indigo-100 cursor-pointer"
                          >
                            Póliza y Exclusiones
                            {matchingInsured.exclusions?.length
                              ? ` (${matchingInsured.exclusions.length})`
                              : ''}
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            Beneficiario / Paciente
                          </label>
                          <input
                            type="text"
                            value={activeCase.patientName}
                            onChange={(e) =>
                              void updateActiveCase((c) => ({ ...c, patientName: e.target.value }))
                            }
                            className="w-full text-base font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded px-2 py-1"
                            placeholder="Nombre del paciente / asegurado"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            Cédula Beneficiario
                          </label>
                          <input
                            type="text"
                            value={activeCase.cedulaRif}
                            onChange={(e) =>
                              void updateActiveCase((c) => ({ ...c, cedulaRif: e.target.value }))
                            }
                            className="w-full text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded px-2 py-1.5"
                            placeholder="Cédula o RIF (ej. V-18452910)"
                          />
                        </div>
                      </div>

                      {(Boolean(activeCase.titularCedula) ||
                        Boolean(activeCase.titularName) ||
                        identityCandidates.length > 1) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-0.5">
                              Tomador / Titular (Póliza)
                            </label>
                            <input
                              type="text"
                              value={activeCase.titularName ?? ''}
                              onChange={(e) =>
                                void updateActiveCase((c) => ({
                                  ...c,
                                  titularName: e.target.value,
                                }))
                              }
                              className="w-full text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded px-2 py-1"
                              placeholder="Nombre del Tomador / Titular"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-0.5">
                              Cédula / RIF Tomador
                            </label>
                            <input
                              type="text"
                              value={activeCase.titularCedula ?? ''}
                              onChange={(e) =>
                                void updateActiveCase((c) => ({
                                  ...c,
                                  titularCedula: e.target.value,
                                }))
                              }
                              className="w-full text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded px-2 py-1"
                              placeholder="Cédula del Tomador (ej. V-13833845)"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={activeCase.status}
                        onChange={(e) =>
                          void updateActiveCase((c) => ({
                            ...c,
                            status: e.target.value as CaseStatus,
                          }))
                        }
                        className="bg-slate-100 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <option value="Faltan Recaudos">Faltan Recaudos</option>
                        <option value="En Revisión">En Revisión</option>
                        <option value="Listo para Aseguradora">Listo para Aseguradora</option>
                        <option value="Enviado">Enviado</option>
                        <option value="Enviado con Documentos Pendientes">
                          Enviado con Documentos Pendientes
                        </option>
                        <option value="Reconsideración">Reconsideración</option>
                        <option value="Rechazado">Rechazado</option>
                        <option value="Cerrado">Cerrado</option>
                      </select>
                      <input
                        type="text"
                        value={activeCase.ticketNumber ?? ''}
                        onChange={(e) =>
                          void updateActiveCase((c) => ({
                            ...c,
                            ticketNumber: e.target.value,
                          }))
                        }
                        placeholder="N° Ticket / Incidencia"
                        className="w-44 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                      />

                      <input
                        ref={addMoreInputRef}
                        type="file"
                        multiple
                        accept="image/*,.pdf,.txt"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files) {
                            void processUploadedFiles(e.target.files, true);
                            e.target.value = '';
                          }
                        }}
                      />
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => addMoreInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-300 text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                      >
                        + Agregar foto al caso
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ type: 'case', caseRecord: activeCase })}
                        className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold hover:bg-red-100 cursor-pointer"
                        title="Eliminar este caso de forma segura"
                      >
                        Eliminar caso
                      </button>
                    </div>
                  </div>

                  {/* CARTAS AVALES MÚLTIPLES (RF-17) */}
                  {activeCase.caseType === 'Carta Aval' && (
                    <div className="bg-indigo-50/70 border border-indigo-200 rounded-lg p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-indigo-950">
                          Destinos de Carta Aval (Clínica / Casa Comercial de Insumos — RF-17)
                        </span>
                        <span className="text-[11px] text-indigo-700">
                          {(activeCase.cartaAvalTargets ?? []).length} carta(s) registrada(s)
                        </span>
                      </div>
                      {(activeCase.cartaAvalTargets ?? []).length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {(activeCase.cartaAvalTargets ?? []).map((target) => (
                            <div
                              key={target.id}
                              className="flex items-center gap-2 bg-white border border-indigo-200 rounded px-2.5 py-1"
                            >
                              <span className="font-semibold text-slate-800">
                                {target.targetName}
                              </span>
                              <span className="font-mono text-indigo-700">
                                {formatBs(target.amountBs)}
                              </span>
                              <select
                                value={target.status}
                                onChange={(e) => {
                                  const status = e.target.value;
                                  void updateActiveCase((c) => ({
                                    ...c,
                                    cartaAvalTargets: (c.cartaAvalTargets ?? []).map((t) =>
                                      t.id === target.id ? { ...t, status } : t,
                                    ),
                                  }));
                                }}
                                className="bg-slate-50 border border-slate-200 rounded px-1 py-0.5 text-[11px]"
                              >
                                <option value="Pendiente">Pendiente</option>
                                <option value="Solicitada">Solicitada</option>
                                <option value="Aprobada">Aprobada</option>
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  void updateActiveCase((c) => ({
                                    ...c,
                                    cartaAvalTargets: (c.cartaAvalTargets ?? []).filter(
                                      (t) => t.id !== target.id,
                                    ),
                                  }))
                                }
                                className="text-red-500 hover:text-red-700 font-bold cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={newCartaTarget}
                          onChange={(e) => setNewCartaTarget(e.target.value)}
                          placeholder="Ej. Clínica El Ávila / Insumos Médicos"
                          className="flex-1 min-w-[200px] bg-white border border-indigo-200 rounded px-2 py-1"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={newCartaAmount}
                          onChange={(e) => setNewCartaAmount(e.target.value)}
                          placeholder="Monto Bs."
                          className="w-32 bg-white border border-indigo-200 rounded px-2 py-1 font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!newCartaTarget.trim()) return;
                            const nextTarget: CartaAvalTarget = {
                              id: crypto.randomUUID().slice(0, 8),
                              targetName: newCartaTarget.trim(),
                              amountBs: Number.parseFloat(newCartaAmount) || 0,
                              status: 'Pendiente',
                            };
                            void updateActiveCase((c) => ({
                              ...c,
                              cartaAvalTargets: [...(c.cartaAvalTargets ?? []), nextTarget],
                            }));
                            setNewCartaTarget('');
                            setNewCartaAmount('');
                          }}
                          className="px-3 py-1 rounded bg-indigo-600 text-white font-semibold hover:bg-indigo-700 cursor-pointer"
                        >
                          + Agregar Carta Aval
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 4 TARJETAS DE PARÁMETROS BÁSICOS */}
                  <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>Pre-revisión asistida por IA:</strong> el corredor valida los montos,
                      sellos fiscales y recaudos antes de consignar ante la aseguradora.
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPrivacyModal(true)}
                      className="text-blue-700 font-semibold hover:underline cursor-pointer"
                    >
                      Ver privacidad y borrado
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                      <div className="text-slate-500">Fecha Consulta / Evento</div>
                      <input
                        type="text"
                        value={activeCase.eventDate}
                        onChange={(e) =>
                          void updateActiveCase((c) => ({ ...c, eventDate: e.target.value }))
                        }
                        className="w-full font-bold font-mono text-sm bg-white border border-slate-200 rounded px-2 py-0.5"
                      />
                      <input
                        type="text"
                        value={activeCase.centerOrDoctor}
                        onChange={(e) =>
                          void updateActiveCase((c) => ({
                            ...c,
                            centerOrDoctor: e.target.value,
                          }))
                        }
                        className="w-full text-slate-600 bg-white border border-slate-200 rounded px-2 py-0.5"
                        placeholder="Clínica / Médico / Taller"
                      />
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 sm:col-span-2 space-y-1">
                      <div className="text-slate-500">Diagnóstico / Estudio / Motivo</div>
                      <textarea
                        rows={2}
                        value={activeCase.diagnosisOrReason}
                        onChange={(e) =>
                          void updateActiveCase((c) => ({
                            ...c,
                            diagnosisOrReason: e.target.value,
                          }))
                        }
                        className="w-full font-semibold text-slate-900 bg-white border border-slate-200 rounded px-2 py-1"
                      />
                      <div className="text-slate-500">
                        {activeChecklist.missing.length === 0
                          ? `✓ Recaudos completos (${activeChecklist.required.length}/${activeChecklist.required.length})`
                          : `Falta: ${activeChecklist.missing.join(', ')}`}
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                      <div className="text-slate-500">Costo Reconocido (BCV {bcvRate})</div>
                      <div className="font-bold font-mono text-base text-blue-600 mt-1">
                        {activeTotals.totalBs > 0
                          ? formatUsd(activeTotals.totalUsd)
                          : 'Sin factura'}
                      </div>
                      <div className="font-mono text-slate-500 mt-0.5">
                        {activeTotals.totalBs > 0
                          ? formatBs(activeTotals.totalBs)
                          : 'Solo lectura documental'}
                      </div>
                    </div>
                  </div>

                  {/* ACCIONES DIRECTAS */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {activeCase.documents.map((doc, idx) => (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => {
                            setSelectedDocIdx(idx);
                            setDetailTab('docs');
                          }}
                          className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-xs font-medium hover:border-blue-500 cursor-pointer"
                        >
                          📄 {doc.category}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleCopyWhatsapp}
                        className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-300 text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                      >
                        Copiar WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadExcel}
                        className="px-3 py-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                      >
                        Descargar Excel (.xls)
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDownloadPdf()}
                        className="px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                      >
                        Descargar PDF Único
                      </button>
                    </div>
                  </div>
                </div>

                {/* 3. PESTAÑAS DE PROFUNDIDAD */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 shadow-xs">
                  <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap border-b border-slate-200 pb-2.5">
                    {(
                      [
                        ['cruce', `Auditoría y Checklist (${activeAlerts.length})`],
                        ['docs', `Visor Documento vs. OCR (${activeCase.documents.length})`],
                        ['montos', 'Desglose Bs. / USD (Excluir ítems)'],
                        ['pdf', 'Mensaje WhatsApp y Orden PDF'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setDetailTab(key)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          detailTab === key
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* PESTAÑA CRUCE */}
                  {detailTab === 'cruce' && (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                      <div className="md:col-span-7 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-bold uppercase text-slate-500">
                            Auditoría Cruzada entre Documentos
                          </h3>
                          <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(activeCase.preoperativeException)}
                              onChange={() =>
                                void updateActiveCase((c) => ({
                                  ...c,
                                  preoperativeException: !c.preoperativeException,
                                }))
                              }
                            />
                            <span>Excepción preoperatoria (&gt;30 días)</span>
                          </label>
                        </div>

                        {doctorGroups.length > 1 && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-1.5 text-xs">
                            <div className="font-bold text-slate-700">
                              Agrupación por Médico / Emisor ({doctorGroups.length} grupos — RF-07):
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {doctorGroups.map((g) => (
                                <span
                                  key={g.groupName}
                                  className="px-2 py-1 rounded bg-white border border-slate-200 text-slate-700"
                                >
                                  <strong>{g.groupName}</strong> · {g.docCount} doc(s)
                                  {g.totalBs > 0 ? ` · ${formatUsd(g.totalUsd)}` : ''}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {activeAlerts.map((a, i) => (
                          <div
                            key={i}
                            className={`rounded-lg p-3 text-xs border-l-4 ${
                              a.type === 'warning'
                                ? 'bg-amber-50 border-amber-500 text-amber-950'
                                : a.type === 'success'
                                  ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                                  : 'bg-blue-50 border-blue-500 text-blue-950'
                            }`}
                          >
                            <div className="font-bold">{a.title}</div>
                            <div className="mt-0.5 opacity-90">{a.detail}</div>
                          </div>
                        ))}

                        {identityCandidates.length > 1 && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
                            <div className="font-bold text-slate-800">
                              Escoger Tomador vs. Beneficiario (o unificar lectura OCR):
                            </div>
                            <div className="space-y-1.5">
                              {identityCandidates.map((cand) => {
                                const isBenef =
                                  normalizeCedulaRif(activeCase.cedulaRif) === cand.cedulaRif;
                                const isTitular =
                                  normalizeCedulaRif(activeCase.titularCedula ?? '') ===
                                  cand.cedulaRif;

                                return (
                                  <div
                                    key={cand.cedulaRif}
                                    className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-2"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-mono font-bold text-slate-900">
                                        {cand.cedulaRif}
                                      </span>
                                      {cand.personName && (
                                        <span className="text-slate-700 ml-1.5">
                                          · {cand.personName}
                                        </span>
                                      )}
                                      <span className="text-slate-400 ml-1.5">
                                        ({cand.docCount} doc{cand.docCount > 1 ? 's' : ''})
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void updateActiveCase((c) => ({
                                            ...c,
                                            cedulaRif: cand.cedulaRif,
                                            patientName:
                                              cand.personName || c.patientName,
                                          }));
                                          notify(
                                            `Beneficiario asignado: ${cand.personName || cand.cedulaRif} (${cand.cedulaRif}).`,
                                          );
                                        }}
                                        className={`px-2 py-1 rounded font-semibold cursor-pointer ${
                                          isBenef
                                            ? 'bg-blue-600 text-white'
                                            : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                                        }`}
                                      >
                                        {isBenef ? '✓ Beneficiario' : 'Es Beneficiario'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void updateActiveCase((c) => ({
                                            ...c,
                                            titularCedula: cand.cedulaRif,
                                            titularName:
                                              cand.personName || c.titularName || '',
                                          }));
                                          notify(
                                            `Tomador / Titular asignado: ${cand.personName || cand.cedulaRif} (${cand.cedulaRif}).`,
                                          );
                                        }}
                                        className={`px-2 py-1 rounded font-semibold cursor-pointer ${
                                          isTitular
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                                        }`}
                                      >
                                        {isTitular ? '✓ Tomador' : 'Es Tomador'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void updateActiveCase((c) => ({
                                            ...c,
                                            cedulaRif: cand.cedulaRif,
                                            patientName:
                                              cand.personName || c.patientName,
                                            documents: c.documents.map((d) => ({
                                              ...d,
                                              cedulaRif: d.cedulaRif ? cand.cedulaRif : '',
                                            })),
                                          }));
                                          notify(
                                            `Todas las cédulas del lote se unificaron a ${cand.cedulaRif}.`,
                                          );
                                        }}
                                        className="px-2 py-1 rounded bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200 cursor-pointer"
                                        title="Útil si alguna foto borrosa leyó un dígito mal"
                                      >
                                        Unificar todas
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="md:col-span-5 space-y-2">
                        <h3 className="text-xs font-bold uppercase text-slate-500">
                          Checklist del Trámite ({activeCase.ramo})
                        </h3>
                        {activeChecklist.required.map((req) => {
                          const ok = activeChecklist.present.has(req);
                          return (
                            <div
                              key={req}
                              className="flex items-center justify-between py-1.5 px-3 rounded bg-slate-50 border border-slate-200 text-xs"
                            >
                              <span>{req}</span>
                              <span
                                className={`font-semibold ${
                                  ok ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {ok ? '✓ Recibido' : 'Pendiente'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* PESTAÑA VISOR DOCUMENTO VS OCR */}
                  {detailTab === 'docs' && selectedDoc && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {activeCase.documents.map((d, idx) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => setSelectedDocIdx(idx)}
                            className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                              idx === selectedDocIdx
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {d.category} ({d.filename})
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                        <div className="md:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                          <div className="flex justify-between items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono truncate">{selectedDoc.filename}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setZoomLevel((z) => Math.max(1, z - 0.5))}
                                className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-bold hover:bg-slate-100 cursor-pointer"
                                title="Alejar"
                              >
                                -
                              </button>
                              <button
                                type="button"
                                onClick={() => setZoomLevel(1)}
                                className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-mono text-[11px] cursor-pointer"
                                title="Tamaño normal"
                              >
                                {Math.round(zoomLevel * 100)}%
                              </button>
                              <button
                                type="button"
                                onClick={() => setZoomLevel((z) => Math.min(2.5, z + 0.5))}
                                className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-bold hover:bg-slate-100 cursor-pointer"
                                title="Acercar zoom"
                              >
                                +
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    type: 'document',
                                    docIndex: selectedDocIdx,
                                    doc: selectedDoc,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 font-semibold hover:bg-red-100 cursor-pointer"
                              >
                                Quitar
                              </button>
                            </div>
                          </div>
                          {selectedDoc.previewDataUrl ? (
                            <div className="w-full max-h-96 overflow-auto rounded border border-slate-300 bg-white">
                              <img
                                src={selectedDoc.previewDataUrl}
                                alt={selectedDoc.filename}
                                style={{
                                  width: `${zoomLevel * 100}%`,
                                  maxWidth: 'none',
                                }}
                                className="object-contain transition-all"
                              />
                            </div>
                          ) : (
                            <div className="bg-white border border-slate-200 rounded p-3 text-xs font-mono whitespace-pre-wrap max-h-72 overflow-y-auto">
                              {selectedDoc.rawOcrText}
                            </div>
                          )}
                        </div>

                        <div className="md:col-span-7 space-y-2.5 text-xs">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-slate-500 mb-1">Clasificación</label>
                              <select
                                value={selectedDoc.category}
                                onChange={(e) => {
                                  const val = e.target.value as DocumentCategory;
                                  void updateActiveCase((c) => ({
                                    ...c,
                                    documents: c.documents.map((d, idx) =>
                                      idx === selectedDocIdx ? { ...d, category: val } : d,
                                    ),
                                  }));
                                }}
                                className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 font-semibold"
                              >
                                {DOCUMENT_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-slate-500 mb-1">Fecha Documento</label>
                              <input
                                type="text"
                                value={selectedDoc.date}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  void updateActiveCase((c) => ({
                                    ...c,
                                    documents: c.documents.map((d, idx) =>
                                      idx === selectedDocIdx ? { ...d, date: val } : d,
                                    ),
                                  }));
                                }}
                                className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-500 mb-1">
                                Proveedor / Clínica / Emisor
                              </label>
                              <input
                                type="text"
                                value={selectedDoc.providerOrCenter}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  void updateActiveCase((c) => ({
                                    ...c,
                                    documents: c.documents.map((d, idx) =>
                                      idx === selectedDocIdx
                                        ? { ...d, providerOrCenter: val }
                                        : d,
                                    ),
                                  }));
                                }}
                                className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-500 mb-1">
                                Persona / Cédula leída en documento
                              </label>
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={selectedDoc.personName}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    void updateActiveCase((c) => ({
                                      ...c,
                                      documents: c.documents.map((d, idx) =>
                                        idx === selectedDocIdx ? { ...d, personName: val } : d,
                                      ),
                                    }));
                                  }}
                                  placeholder="Nombre"
                                  className="w-full bg-slate-50 border border-slate-300 rounded px-2 py-1.5"
                                />
                                <input
                                  type="text"
                                  value={selectedDoc.cedulaRif}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    void updateActiveCase((c) => ({
                                      ...c,
                                      documents: c.documents.map((d, idx) =>
                                        idx === selectedDocIdx ? { ...d, cedulaRif: val } : d,
                                      ),
                                    }));
                                  }}
                                  placeholder="V-..."
                                  className="w-28 bg-slate-50 border border-slate-300 rounded px-2 py-1.5 font-mono"
                                />
                              </div>
                            </div>

                            {(selectedDoc.category === 'Factura / Recibo' ||
                              selectedDoc.category === 'Presupuesto / Cotización') ? (
                              <div className="sm:col-span-2 bg-blue-50/60 border border-blue-200 rounded-lg p-3 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <div className="font-bold text-slate-900">
                                      Detalle Financiero y Line Items
                                    </div>
                                    <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-2 mt-0.5">
                                      <span>
                                        Total:{' '}
                                        <strong className="font-mono text-blue-700">
                                          {formatBs(selectedDoc.totalBs)}
                                        </strong>{' '}
                                        (
                                        <span className="font-mono">
                                          {formatUsd(
                                            convertBsToUsd(
                                              selectedDoc.totalBs,
                                              selectedDoc.bcvRateApplied || bcvRate,
                                            ),
                                          )}
                                        </span>
                                        )
                                      </span>
                                      <span className="inline-flex items-center gap-1">
                                        · Tasa BCV fecha:
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={selectedDoc.bcvRateApplied ?? bcvRate}
                                          onChange={(e) => {
                                            const r = Number.parseFloat(e.target.value);
                                            if (!Number.isFinite(r) || r <= 0) return;
                                            void updateActiveCase((c) => ({
                                              ...c,
                                              documents: c.documents.map((d, idx) =>
                                                idx === selectedDocIdx
                                                  ? { ...d, bcvRateApplied: r }
                                                  : d,
                                              ),
                                            }));
                                          }}
                                          className="w-20 bg-white border border-blue-200 rounded px-1.5 py-0.5 font-mono font-semibold"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (!selectedDoc.date) return;
                                            void (async () => {
                                              const res = await fetch(
                                                `/api/bcv-rate?date=${encodeURIComponent(selectedDoc.date)}`,
                                              );
                                              if (!res.ok) return;
                                              const json = (await res.json()) as { rate?: number };
                                              if (typeof json.rate === 'number' && json.rate > 0) {
                                                const histRate = json.rate;
                                                await updateActiveCase((c) => ({
                                                  ...c,
                                                  documents: c.documents.map((d, idx) =>
                                                    idx === selectedDocIdx
                                                      ? { ...d, bcvRateApplied: histRate }
                                                      : d,
                                                  ),
                                                }));
                                                notify(
                                                  `Tasa BCV del ${selectedDoc.date} aplicada: Bs. ${histRate}`,
                                                );
                                              }
                                            })();
                                          }}
                                          className="px-1.5 py-0.5 rounded bg-white border border-blue-300 text-blue-700 font-semibold hover:bg-blue-100 cursor-pointer"
                                          title="Consultar tasa oficial BCV de la fecha de esta factura"
                                        >
                                          BCV del día
                                        </button>
                                      </span>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void updateActiveCase((c) => ({
                                        ...c,
                                        documents: c.documents.map((d, idx) => {
                                          if (idx !== selectedDocIdx) return d;
                                          const nextItems = [
                                            ...d.items,
                                            {
                                              id: crypto.randomUUID().slice(0, 8),
                                              concept: 'Nuevo concepto',
                                              amountBs: 0,
                                              included: true,
                                            },
                                          ];
                                          const newTotal = nextItems
                                            .filter((it) => it.included)
                                            .reduce((acc, it) => acc + it.amountBs, 0);
                                          return {
                                            ...d,
                                            items: nextItems,
                                            totalBs: Math.round(newTotal * 100) / 100,
                                          };
                                        }),
                                      }));
                                    }}
                                    className="px-2.5 py-1 rounded bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                                  >
                                    + Agregar línea
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-white border border-blue-100 rounded p-2">
                                  <div>
                                    <label className="block text-[10px] text-slate-500">
                                      RIF Emisor (SENIAT)
                                    </label>
                                    <input
                                      type="text"
                                      value={selectedDoc.issuerRif ?? ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        void updateActiveCase((c) => ({
                                          ...c,
                                          documents: c.documents.map((d, idx) =>
                                            idx === selectedDocIdx ? { ...d, issuerRif: val } : d,
                                          ),
                                        }));
                                      }}
                                      placeholder="Ej. J-29823705-8"
                                      className="w-full bg-slate-50 border border-slate-200 rounded px-2 py-1 font-mono"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500">
                                      N° Factura
                                    </label>
                                    <input
                                      type="text"
                                      value={selectedDoc.invoiceNumber ?? ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        void updateActiveCase((c) => ({
                                          ...c,
                                          documents: c.documents.map((d, idx) =>
                                            idx === selectedDocIdx ? { ...d, invoiceNumber: val } : d,
                                          ),
                                        }));
                                      }}
                                      placeholder="Ej. 0000282736"
                                      className="w-full bg-slate-50 border border-slate-200 rounded px-2 py-1 font-mono"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500">
                                      N° Control
                                    </label>
                                    <input
                                      type="text"
                                      value={selectedDoc.controlNumber ?? ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        void updateActiveCase((c) => ({
                                          ...c,
                                          documents: c.documents.map((d, idx) =>
                                            idx === selectedDocIdx ? { ...d, controlNumber: val } : d,
                                          ),
                                        }));
                                      }}
                                      placeholder="Ej. 00-00016622"
                                      className="w-full bg-slate-50 border border-slate-200 rounded px-2 py-1 font-mono"
                                    />
                                  </div>
                                  <div className="sm:col-span-3 flex flex-wrap gap-3 pt-1 text-[11px] text-slate-700">
                                    <label className="inline-flex items-center gap-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(selectedDoc.hasWetPaidStamp)}
                                        onChange={() =>
                                          void updateActiveCase((c) => ({
                                            ...c,
                                            documents: c.documents.map((d, idx) =>
                                              idx === selectedDocIdx
                                                ? { ...d, hasWetPaidStamp: !d.hasWetPaidStamp }
                                                : d,
                                            ),
                                          }))
                                        }
                                      />
                                      Sello Pagado
                                    </label>
                                    <label className="inline-flex items-center gap-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(selectedDoc.hasFiscalMachineNumber)}
                                        onChange={() =>
                                          void updateActiveCase((c) => ({
                                            ...c,
                                            documents: c.documents.map((d, idx) =>
                                              idx === selectedDocIdx
                                                ? {
                                                    ...d,
                                                    hasFiscalMachineNumber: !d.hasFiscalMachineNumber,
                                                  }
                                                : d,
                                            ),
                                          }))
                                        }
                                      />
                                      Máquina Fiscal
                                    </label>
                                    <label className="inline-flex items-center gap-1 cursor-pointer text-amber-800">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(selectedDoc.isDeliveryNoteOrNonFiscal)}
                                        onChange={() =>
                                          void updateActiveCase((c) => ({
                                            ...c,
                                            documents: c.documents.map((d, idx) =>
                                              idx === selectedDocIdx
                                                ? {
                                                    ...d,
                                                    isDeliveryNoteOrNonFiscal:
                                                      !d.isDeliveryNoteOrNonFiscal,
                                                  }
                                                : d,
                                            ),
                                          }))
                                        }
                                      />
                                      Nota de Entrega (No fiscal)
                                    </label>
                                    <label className="inline-flex items-center gap-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={selectedDoc.hasPaymentSupport !== false}
                                        onChange={() =>
                                          void updateActiveCase((c) => ({
                                            ...c,
                                            documents: c.documents.map((d, idx) =>
                                              idx === selectedDocIdx
                                                ? {
                                                    ...d,
                                                    hasPaymentSupport:
                                                      d.hasPaymentSupport === false ? true : false,
                                                  }
                                                : d,
                                            ),
                                          }))
                                        }
                                      />
                                      Soporte de Pago (RF-13)
                                    </label>
                                    {selectedDoc.category === 'Presupuesto / Cotización' && (
                                      <label className="inline-flex items-center gap-1 cursor-pointer text-indigo-800">
                                        <input
                                          type="checkbox"
                                          checked={selectedDoc.addressedToInsurer !== false}
                                          onChange={() =>
                                            void updateActiveCase((c) => ({
                                              ...c,
                                              documents: c.documents.map((d, idx) =>
                                                idx === selectedDocIdx
                                                  ? {
                                                      ...d,
                                                      addressedToInsurer:
                                                        d.addressedToInsurer === false
                                                          ? true
                                                          : false,
                                                    }
                                                  : d,
                                              ),
                                            }))
                                          }
                                        />
                                        Dirigido a aseguradora (RF-16)
                                      </label>
                                    )}
                                    <label className="inline-flex items-center gap-1 cursor-pointer text-rose-800">
                                      <input
                                        type="checkbox"
                                        checked={selectedDoc.isLegible === false}
                                        onChange={() =>
                                          void updateActiveCase((c) => ({
                                            ...c,
                                            documents: c.documents.map((d, idx) =>
                                              idx === selectedDocIdx
                                                ? {
                                                    ...d,
                                                    isLegible:
                                                      d.isLegible === false ? true : false,
                                                  }
                                                : d,
                                            ),
                                          }))
                                        }
                                      />
                                      Foto borrosa / ilegible (RF-06)
                                    </label>
                                  </div>
                                </div>

                                {selectedDoc.items.length === 0 ? (
                                  <p className="text-slate-500 italic">
                                    Sin líneas desglosadas. Usa "+ Agregar línea" para registrar el monto.
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {selectedDoc.items.map((it, iIdx) => (
                                      <div
                                        key={it.id}
                                        className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 bg-white border border-slate-200 rounded p-1.5"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={it.included}
                                          onChange={() => {
                                            void updateActiveCase((c) => ({
                                              ...c,
                                              documents: c.documents.map((d, idx) => {
                                                if (idx !== selectedDocIdx) return d;
                                                const nextItems = d.items.map((item, j) =>
                                                  j === iIdx
                                                    ? { ...item, included: !item.included }
                                                    : item,
                                                );
                                                const newTotal = nextItems
                                                  .filter((x) => x.included)
                                                  .reduce((acc, x) => acc + x.amountBs, 0);
                                                return {
                                                  ...d,
                                                  items: nextItems,
                                                  totalBs: Math.round(newTotal * 100) / 100,
                                                };
                                              }),
                                            }));
                                          }}
                                          className="cursor-pointer shrink-0"
                                        />
                                        <input
                                          type="text"
                                          value={it.concept}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            void updateActiveCase((c) => ({
                                              ...c,
                                              documents: c.documents.map((d, idx) =>
                                                idx !== selectedDocIdx
                                                  ? d
                                                  : {
                                                      ...d,
                                                      items: d.items.map((item, j) =>
                                                        j === iIdx ? { ...item, concept: val } : item,
                                                      ),
                                                    },
                                              ),
                                            }));
                                          }}
                                          className="flex-1 min-w-[140px] bg-slate-50 border border-slate-200 rounded px-2 py-1"
                                        />
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={it.amountBs}
                                          onChange={(e) => {
                                            const num = Number.parseFloat(e.target.value) || 0;
                                            void updateActiveCase((c) => ({
                                              ...c,
                                              documents: c.documents.map((d, idx) => {
                                                if (idx !== selectedDocIdx) return d;
                                                const nextItems = d.items.map((item, j) =>
                                                  j === iIdx ? { ...item, amountBs: num } : item,
                                                );
                                                const newTotal = nextItems
                                                  .filter((x) => x.included)
                                                  .reduce((acc, x) => acc + x.amountBs, 0);
                                                return {
                                                  ...d,
                                                  items: nextItems,
                                                  totalBs: Math.round(newTotal * 100) / 100,
                                                };
                                              }),
                                            }));
                                          }}
                                          className="w-28 bg-slate-50 border border-slate-200 rounded px-2 py-1 text-right font-mono font-semibold"
                                        />
                                        <span className="w-16 text-right font-mono text-blue-700 shrink-0">
                                          {formatUsd(
                                            convertBsToUsd(
                                              it.amountBs,
                                              selectedDoc.bcvRateApplied || bcvRate,
                                            ),
                                          )}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            void updateActiveCase((c) => ({
                                              ...c,
                                              documents: c.documents.map((d, idx) => {
                                                if (idx !== selectedDocIdx) return d;
                                                const nextItems = d.items.filter((_, j) => j !== iIdx);
                                                const newTotal = nextItems
                                                  .filter((x) => x.included)
                                                  .reduce((acc, x) => acc + x.amountBs, 0);
                                                return {
                                                  ...d,
                                                  items: nextItems,
                                                  totalBs: Math.round(newTotal * 100) / 100,
                                                };
                                              }),
                                            }));
                                          }}
                                          className="text-red-600 font-bold px-1.5 cursor-pointer"
                                          title="Eliminar línea"
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="sm:col-span-2">
                                <label className="block text-slate-500 mb-1">
                                  Diagnóstico / Hallazgo / Indicaciones Extraídas
                                </label>
                                <input
                                  type="text"
                                  value={selectedDoc.diagnosisOrDetail}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    void updateActiveCase((c) => ({
                                      ...c,
                                      documents: c.documents.map((d, idx) =>
                                        idx === selectedDocIdx
                                          ? { ...d, diagnosisOrDetail: val }
                                          : d,
                                      ),
                                    }));
                                  }}
                                  className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5"
                                />
                              </div>
                            )}
                          </div>

                          <div>
                            <label className="block text-slate-500 mb-1">
                              Texto Íntegro Extraído por OCR:
                            </label>
                            <textarea
                              rows={5}
                              value={selectedDoc.rawOcrText}
                              onChange={(e) => {
                                const val = e.target.value;
                                void updateActiveCase((c) => ({
                                  ...c,
                                  documents: c.documents.map((d, idx) =>
                                    idx === selectedDocIdx ? { ...d, rawOcrText: val } : d,
                                  ),
                                }));
                              }}
                              className="w-full bg-slate-50 border border-slate-300 rounded p-2.5 font-mono text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* PESTAÑA MONTOS */}
                  {detailTab === 'montos' && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-2">Incluir</th>
                            <th className="py-2 px-2">Concepto / Ítem</th>
                            <th className="py-2 px-2">Archivo (Fecha)</th>
                            <th className="py-2 px-2 text-right">Monto Bs.</th>
                            <th className="py-2 px-2 text-right">BCV (Fecha)</th>
                            <th className="py-2 pl-2 text-right">Equiv. USD</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeCase.documents.flatMap((doc, dIdx) => {
                            const docRate =
                              doc.bcvRateApplied && doc.bcvRateApplied > 0
                                ? doc.bcvRateApplied
                                : bcvRate;
                            return doc.items.map((it, iIdx) => (
                              <tr
                                key={it.id}
                                className={`border-b border-slate-100 ${
                                  it.included ? '' : 'opacity-50 line-through'
                                }`}
                              >
                                <td className="py-2 pr-2">
                                  <input
                                    type="checkbox"
                                    checked={it.included}
                                    onChange={() =>
                                      void updateActiveCase((c) => ({
                                        ...c,
                                        documents: c.documents.map((d, idx1) =>
                                          idx1 !== dIdx
                                            ? d
                                            : {
                                                ...d,
                                                items: d.items.map((item, idx2) =>
                                                  idx2 !== iIdx
                                                    ? item
                                                    : { ...item, included: !item.included },
                                                ),
                                              },
                                        ),
                                      }))
                                    }
                                    className="cursor-pointer"
                                  />
                                </td>
                                <td className="py-2 px-2 font-medium">{it.concept}</td>
                                <td className="py-2 px-2 text-slate-500">
                                  {doc.filename} {doc.date ? `(${doc.date})` : ''}
                                </td>
                                <td className="py-2 px-2 text-right font-mono">
                                  {formatBs(it.amountBs)}
                                </td>
                                <td className="py-2 px-2 text-right font-mono text-slate-600">
                                  {docRate.toFixed(2)}
                                </td>
                                <td className="py-2 pl-2 text-right font-mono font-bold text-blue-700">
                                  {formatUsd(convertBsToUsd(it.amountBs, docRate))}
                                </td>
                              </tr>
                            ));
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* PESTAÑA WHATSAPP Y ORDEN PDF */}
                  {detailTab === 'pdf' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                        <div className="font-bold">Empaquetado PDF según Aseguradora (RF-20):</div>
                        <select
                          value={pdfMode}
                          onChange={(e) => setPdfMode(e.target.value as 'all' | 'medical_only')}
                          className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 font-semibold"
                        >
                          <option value="all">
                            Unir todo en 1 PDF (ej. Seguros Mercantil)
                          </option>
                          <option value="medical_only">
                            Unir solo informes y estudios (sin facturas)
                          </option>
                        </select>
                        <ol className="list-decimal list-inside space-y-1 text-slate-600">
                          {activeCase.documents
                            .filter(
                              (d) =>
                                pdfMode === 'all' ||
                                (d.category !== 'Factura / Recibo' &&
                                  d.category !== 'Presupuesto / Cotización'),
                            )
                            .map((d) => (
                              <li key={d.id}>
                                <strong>{d.category}</strong> — {d.filename}
                              </li>
                            ))}
                        </ol>
                        <button
                          type="button"
                          onClick={() => void handleDownloadPdf(pdfMode)}
                          className="w-full bg-blue-600 text-white py-2 rounded font-bold hover:bg-blue-700 cursor-pointer"
                        >
                          Descargar PDF ({pdfMode === 'all' ? 'Completo' : 'Solo Médicos'})
                        </button>
                      </div>
                      {(() => {
                        const comms = buildClientCommunications(
                          { ...activeCase, bcvRate },
                          templates,
                        );
                        const currentText =
                          commTemplate === 'whatsapp'
                            ? comms.whatsapp
                            : commTemplate === 'email'
                              ? `Asunto: ${comms.emailSubject}\n\n${comms.emailBody}`
                              : comms.reconsiderationLetter;
                        return (
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                            <div className="flex flex-wrap justify-between items-center gap-2">
                              <div className="flex flex-wrap gap-1">
                                {(
                                  [
                                    ['whatsapp', 'WhatsApp'],
                                    ['email', 'Correo Aseguradora'],
                                    ['reconsideration', 'Carta Reconsideración'],
                                  ] as const
                                ).map(([key, label]) => (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => setCommTemplate(key)}
                                    className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                                      commTemplate === key
                                        ? 'bg-slate-800 text-white'
                                        : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard.writeText(currentText);
                                  notify('Texto copiado al portapapeles.');
                                }}
                                className="px-2.5 py-0.5 rounded bg-blue-600 text-white font-semibold cursor-pointer"
                              >
                                Copiar
                              </button>
                            </div>
                            <textarea
                              readOnly
                              rows={8}
                              value={currentText}
                              className="w-full bg-white border border-slate-300 rounded p-2 text-xs font-sans"
                            />
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </main>
      )}

      {/* TABLA CRM GLOBAL */}
      {globalView === 'crm' && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs">
          <h2 className="text-base font-bold">Tablero CRM de Asegurados y Reclamos</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Asegurado / Cédula</th>
                  <th className="py-2 px-3">Ramo / Aseguradora</th>
                  <th className="py-2 px-3">Diagnóstico / Motivo</th>
                  <th className="py-2 px-3 text-right">Total USD</th>
                  <th className="py-2 px-3">Estatus</th>
                  <th className="py-2 pl-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => {
                  const t = computeCaseTotals(c.documents, bcvRate);
                  return (
                    <tr key={c.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <div className="font-bold">{c.patientName}</div>
                        <div className="font-mono text-slate-500">{c.cedulaRif}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        {c.ramo} · <span className="text-slate-500">{c.insurer}</span>
                      </td>
                      <td className="py-2.5 px-3">{c.diagnosisOrReason}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">
                        {formatUsd(t.totalUsd)}
                      </td>
                      <td className="py-2.5 px-3">{c.status}</td>
                      <td className="py-2.5 pl-3 text-right space-x-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveCaseId(c.id);
                            setStageMode('case');
                            setGlobalView('main');
                          }}
                          className="px-2.5 py-1 rounded bg-blue-600 text-white font-semibold cursor-pointer"
                        >
                          Abrir
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ type: 'case', caseRecord: c })}
                          className="px-2.5 py-1 rounded bg-red-50 text-red-700 border border-red-200 font-semibold hover:bg-red-100 cursor-pointer"
                        >
                          Borrar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* PLANTILLAS ABIERTAS */}
      {globalView === 'templates' && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Plantillas Abiertas Multi-Ramo</h2>
            <button
              type="button"
              onClick={() =>
                setTemplates((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    name: 'Fianzas / Corporativo (Personalizada)',
                    ramo: 'Patrimonial / Pólizas',
                    requiredDocs: [
                      'Cédula de Identidad',
                      'Presupuesto / Cotización',
                      'Soporte General',
                    ],
                    description: 'Plantilla creada por el corredor.',
                  },
                ])
              }
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              + Agregar Plantilla
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {templates.map((t) => (
              <div
                key={t.id}
                className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs"
              >
                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold">
                  {t.ramo}
                </span>
                <div className="font-bold text-sm">{t.name}</div>
                <p className="text-slate-500">{t.description}</p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {t.requiredDocs.map((d) => (
                    <span
                      key={d}
                      className="px-2 py-0.5 rounded bg-white border border-slate-200"
                    >
                      {d}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* MODAL DE CONFIRMACIÓN DE BORRADO SEGURO */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-4 space-y-3 text-xs shadow-lg">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-red-700">Confirmar Eliminación Segura</h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-slate-700 leading-relaxed">
              {deleteTarget.type === 'case' ? (
                <>
                  ¿Seguro que deseas eliminar el expediente completo de{' '}
                  <strong>{deleteTarget.caseRecord.patientName}</strong> (
                  <span className="font-mono">
                    {deleteTarget.caseRecord.cedulaRif || 'Sin cédula'}
                  </span>
                  )? Se borrarán sus{' '}
                  <strong>{deleteTarget.caseRecord.documents.length} documento(s)</strong> de la
                  base de datos y del almacenamiento.
                </>
              ) : (
                <>
                  ¿Seguro que deseas eliminar el archivo{' '}
                  <strong className="font-mono">{deleteTarget.doc.filename}</strong> de este
                  expediente? Esta acción no se puede deshacer.
                </>
              )}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 text-white font-bold hover:bg-red-700 cursor-pointer"
              >
                Sí, Eliminar Definitivamente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PÓLIZA, ANTIGÜEDAD Y EXCLUSIONES (RF-01 A RF-04) */}
      {showPolicyModal && matchingInsured && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-5 space-y-3 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-slate-900">
                Póliza, Antigüedad y Exclusiones — {matchingInsured.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  Antigüedad en Póliza (RF-02)
                </label>
                <input
                  type="text"
                  value={policySeniority}
                  onChange={(e) => setPolicySeniority(e.target.value)}
                  placeholder="Ej. Desde 2021 / 4 años"
                  className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  Procedencia de otra Cía. (RF-02)
                </label>
                <input
                  type="text"
                  value={policyPrevInsurer}
                  onChange={(e) => setPolicyPrevInsurer(e.target.value)}
                  placeholder="Ej. Seguros Caracas (con continuidad)"
                  className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  Ref. Planilla de Emisión (RF-01)
                </label>
                <input
                  type="text"
                  value={policyEmissionRef}
                  onChange={(e) => setPolicyEmissionRef(e.target.value)}
                  placeholder="Ej. Planilla #EM-2026-01"
                  className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  N° Póliza Emitida (RF-01)
                </label>
                <input
                  type="text"
                  value={policyIssuedRef}
                  onChange={(e) => setPolicyIssuedRef(e.target.value)}
                  placeholder="Ej. POL-HCM-88412"
                  className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5"
                />
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3 space-y-2">
              <div className="font-bold text-slate-800">
                Exclusiones Declaradas (Permanentes o Temporales — RF-03 / RF-04)
              </div>
              {policyExclusions.length === 0 ? (
                <p className="text-slate-400 italic">Sin exclusiones registradas.</p>
              ) : (
                <div className="space-y-1.5">
                  {policyExclusions.map((ex) => (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5"
                    >
                      <span>
                        <strong>{ex.condition}</strong> · {ex.type}
                        {ex.endDate ? ` (hasta ${ex.endDate})` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPolicyExclusions((prev) => prev.filter((item) => item.id !== ex.id))
                        }
                        className="text-red-600 font-bold cursor-pointer"
                      >
                        Quitar
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <input
                  type="text"
                  value={newExclCond}
                  onChange={(e) => setNewExclCond(e.target.value)}
                  placeholder="Condición (ej. Rodilla / Hernia)"
                  className="flex-1 min-w-[160px] bg-slate-50 border border-slate-300 rounded px-2 py-1"
                />
                <select
                  value={newExclType}
                  onChange={(e) =>
                    setNewExclType(e.target.value as 'Permanente' | 'Temporal')
                  }
                  className="bg-slate-50 border border-slate-300 rounded px-2 py-1 font-semibold"
                >
                  <option value="Permanente">Permanente</option>
                  <option value="Temporal">Temporal</option>
                </select>
                {newExclType === 'Temporal' && (
                  <input
                    type="text"
                    value={newExclEndDate}
                    onChange={(e) => setNewExclEndDate(e.target.value)}
                    placeholder="DD/MM/YYYY"
                    className="w-28 bg-slate-50 border border-slate-300 rounded px-2 py-1 font-mono"
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!newExclCond.trim()) return;
                    setPolicyExclusions((prev) => [
                      ...prev,
                      {
                        id: crypto.randomUUID().slice(0, 8),
                        condition: newExclCond.trim(),
                        type: newExclType,
                        endDate:
                          newExclType === 'Temporal' && newExclEndDate.trim()
                            ? newExclEndDate.trim()
                            : undefined,
                      },
                    ]);
                    setNewExclCond('');
                    setNewExclEndDate('');
                  }}
                  className="px-2.5 py-1 rounded bg-indigo-600 text-white font-semibold hover:bg-indigo-700 cursor-pointer"
                >
                  + Agregar
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    const updatedFields: Partial<InsuredRecord> = {
                      seniority: policySeniority.trim() || undefined,
                      previousInsurer: policyPrevInsurer.trim() || undefined,
                      emissionFormRef: policyEmissionRef.trim() || undefined,
                      issuedPolicyRef: policyIssuedRef.trim() || undefined,
                      exclusions: policyExclusions,
                    };
                    if (supabaseStatus.schemaReady) {
                      const saved = await registerOrUpdateInsured({
                        cedulaRif: matchingInsured.cedulaRif,
                        fullName: matchingInsured.fullName,
                        birthDate: matchingInsured.birthDate,
                        defaultInsurer: matchingInsured.defaultInsurer,
                        primaryRamo: matchingInsured.primaryRamo,
                        ...updatedFields,
                      });
                      if (saved) {
                        setInsuredList((prev) =>
                          prev.map((i) => (i.cedulaRif === saved.cedulaRif ? saved : i)),
                        );
                      }
                    } else {
                      setInsuredList((prev) =>
                        prev.map((i) =>
                          i.cedulaRif === matchingInsured.cedulaRif
                            ? { ...i, ...updatedFields }
                            : i,
                        ),
                      );
                    }
                    setShowPolicyModal(false);
                    notify('Datos de póliza, antigüedad y exclusiones actualizados.');
                  })();
                }}
                className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-bold hover:bg-blue-700 cursor-pointer"
              >
                Guardar Ficha
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PRIVACIDAD Y SEGURIDAD */}
      {showPrivacyModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-slate-900">
                Privacidad, Seguridad y Responsabilidad
              </h3>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <ul className="space-y-2 text-slate-700 list-disc list-inside">
              <li>
                <strong>Aislamiento por corredor (RLS):</strong> al iniciar sesión en{' '}
                <em>Cuenta Privada</em>, tus asegurados, expedientes y archivos solo son visibles
                para tu usuario.
              </li>
              <li>
                <strong>Cifrado y almacenamiento privado:</strong> las conexiones viajan por HTTPS y
                el bucket de documentos es privado (no público).
              </li>
              <li>
                <strong>Borrado definitivo en 1 clic:</strong> puedes eliminar cualquier archivo o
                expediente completo desde la mesa de trabajo (se borra de la base de datos y del
                almacenamiento).
              </li>
              <li>
                <strong>Alcance preventivo:</strong> la lectura OCR y alertas SENIAT/médicas son
                apoyo operativo; la verificación y decisión final corresponden al corredor y a la
                aseguradora.
              </li>
            </ul>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CUENTA PRIVADA DE CORREDOR (SUPABASE AUTH) */}
      {showAuthModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-slate-900">
                {brokerSession ? 'Tu Cuenta de Corredor' : 'Acceso Privado por Corredor'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAuthModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {brokerSession ? (
              <div className="space-y-3">
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-emerald-900">
                  Sesión activa como <strong>{brokerSession.email}</strong>. Tus expedientes y
                  asegurados están aislados con seguridad RLS.
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAuthModal(false)}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void (async () => {
                        await signOutBroker();
                        setShowAuthModal(false);
                        notify('Sesión cerrada. Volviste al espacio demo.');
                      })();
                    }}
                    className="px-4 py-1.5 rounded-lg bg-red-600 text-white font-bold hover:bg-red-700 cursor-pointer"
                  >
                    Cerrar Sesión
                  </button>
                </div>
              </div>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void (async () => {
                    setAuthBusy(true);
                    setAuthError('');
                    if (authMode === 'login') {
                      const res = await signInBroker(authEmail.trim(), authPassword);
                      setAuthBusy(false);
                      if (res.error) {
                        setAuthError(res.error);
                        return;
                      }
                      setShowAuthModal(false);
                      notify(`Bienvenido, ${res.session?.email ?? ''}`);
                    } else {
                      const res = await signUpBroker(authEmail.trim(), authPassword);
                      setAuthBusy(false);
                      if (res.error) {
                        setAuthError(res.error);
                        return;
                      }
                      if (res.needsEmailConfirmation) {
                        setAuthError(
                          'Cuenta creada. Revisa tu correo para confirmar el acceso antes de iniciar sesión.',
                        );
                        return;
                      }
                      setShowAuthModal(false);
                      notify('Cuenta privada creada y conectada.');
                    }
                  })();
                }}
              >
                <p className="text-slate-600">
                  Inicia sesión o crea tu cuenta para guardar tu cartera de asegurados y expedientes
                  en tu espacio privado aislado. (Sin sesión sigues en el espacio de prueba).
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError('');
                    }}
                    className={`flex-1 py-1.5 rounded font-semibold cursor-pointer ${
                      authMode === 'login'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    Iniciar Sesión
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signup');
                      setAuthError('');
                    }}
                    className={`flex-1 py-1.5 rounded font-semibold cursor-pointer ${
                      authMode === 'signup'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    Crear Cuenta
                  </button>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">Correo</label>
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="corredor@tuagencia.com"
                    className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">Contraseña</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </div>
                {authError && (
                  <div className="bg-amber-50 border border-amber-200 rounded p-2 text-amber-900">
                    {authError}
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAuthModal(false)}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-bold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                  >
                    {authBusy
                      ? 'Procesando...'
                      : authMode === 'login'
                        ? 'Entrar'
                        : 'Registrarme'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL CONFIGURACIÓN MOTOR OCR */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold">Preferencia de Motor OCR Gratuito</h3>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <select
              value={engineMode}
              onChange={(e) => setEngineMode(e.target.value as OcrEngineMode)}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-semibold"
            >
              <option value="auto">
                Automático Recomendado (Unlimited-OCR + Cloudflare Workers AI)
              </option>
              <option value="unlimited-ocr">Priorizar Unlimited-OCR (Hugging Face Space)</option>
              <option value="workers-ai">Priorizar Cloudflare Workers AI Vision</option>
              <option value="heuristic">Parser Heurístico Rápido (Texto / PDF digital)</option>
            </select>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
