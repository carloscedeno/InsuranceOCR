import { useMemo, useRef, useState } from 'react';
import type {
  CaseRecord,
  DependentItem,
  ExclusionItem,
  InsuredRecord,
  PolicyRecord,
  PolicyStatus,
  RamoType,
} from '../../../../shared/schemas';
import {
  computeCaseTotals,
  formatBs,
  formatUsd,
  getDaysSinceDocumentDate,
  normalizeCedulaRif,
} from '../../../../core/venezuela-helpers';
import { InsurerCombobox } from '../../components/ui/InsurerCombobox';

type CrmFilterMode = 'all' | 'renewal' | 'no_schedule' | 'exclusions';
type InsuredDetailTab = 'profile' | 'policies' | 'claims' | 'docs';

interface InsuredCrmViewProps {
  insuredList: InsuredRecord[];
  policies: PolicyRecord[];
  cases: CaseRecord[];
  bcvRate: number;
  isProcessing: boolean;
  onSaveInsured: (insured: InsuredRecord) => Promise<InsuredRecord | null>;
  onSavePolicy: (policy: PolicyRecord) => Promise<PolicyRecord | null>;
  onDeletePolicy: (policyId: string) => Promise<void>;
  onOpenClaim: (caseId: string) => void;
  onUploadForInsured: (files: FileList, insured: InsuredRecord) => Promise<void>;
  onUploadPolicySchedule: (file: File, insured: InsuredRecord) => Promise<void>;
  onOpenStorageFile: (storagePath: string) => Promise<void>;
}

function isPolicyNearRenewal(policy: PolicyRecord): boolean {
  if (policy.status === 'Por Renovar') return true;
  if (!policy.renewalDate) return false;
  const daysPast = getDaysSinceDocumentDate(policy.renewalDate, new Date());
  if (daysPast === null) return false;
  // daysPast <= 0 y >= -30 significa que vence en los próximos 30 días
  return daysPast >= -30 && daysPast <= 15;
}

/**
 * Módulo CRM completo de Cartera de Asegurados: Lista filtrable + Ficha del Asegurado (4 pestañas).
 */
export function InsuredCrmView({
  insuredList,
  policies,
  cases,
  bcvRate,
  isProcessing,
  onSaveInsured,
  onSavePolicy,
  onDeletePolicy,
  onOpenClaim,
  onUploadForInsured,
  onUploadPolicySchedule,
  onOpenStorageFile,
}: InsuredCrmViewProps) {
  const claimUploadRef = useRef<HTMLInputElement | null>(null);
  const policyUploadRef = useRef<HTMLInputElement | null>(null);

  const [selectedInsuredId, setSelectedInsuredId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<InsuredDetailTab>('profile');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<CrmFilterMode>('all');

  // Formulario de Nuevo Asegurado
  const [showNewInsuredForm, setShowNewInsuredForm] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newCedula, setNewCedula] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newInsurer, setNewInsurer] = useState('Seguros Mercantil');
  const [newRamo, setNewRamo] = useState<RamoType>('Salud / HCM');

  // Estado de edición del Perfil del Asegurado seleccionado
  const selectedInsured = useMemo(
    () => insuredList.find((i) => i.id === selectedInsuredId) ?? null,
    [insuredList, selectedInsuredId],
  );

  // Estado de Dependiente nuevo
  const [depName, setDepName] = useState('');
  const [depCedula, setDepCedula] = useState('');
  const [depRel, setDepRel] = useState<DependentItem['relationship']>('Hijo/a');
  const [depBirth, setDepBirth] = useState('');

  // Estado de Nueva Póliza
  const [showNewPolicyForm, setShowNewPolicyForm] = useState(false);
  const [polInsurer, setPolInsurer] = useState('Seguros Mercantil');
  const [polRamo, setPolRamo] = useState<RamoType>('Salud / HCM');
  const [polNumber, setPolNumber] = useState('');
  const [polSum, setPolSum] = useState('');
  const [polDeductible, setPolDeductible] = useState('');
  const [polFreq, setPolFreq] = useState<NonNullable<PolicyRecord['paymentFrequency']>>('Anual');
  const [polStart, setPolStart] = useState('');
  const [polRenewal, setPolRenewal] = useState('');
  const [polStatus, setPolStatus] = useState<PolicyStatus>('Vigente');
  const [polSeniority, setPolSeniority] = useState('');
  const [polPrevInsurer, setPolPrevInsurer] = useState('');

  // Estado de Nueva Exclusión en Ficha
  const [exclCond, setExclCond] = useState('');
  const [exclType, setExclType] = useState<'Permanente' | 'Temporal'>('Permanente');
  const [exclEnd, setExclEnd] = useState('');

  // Helper para asociar siniestros a un asegurado (por insuredId o cédula normalizada)
  function getCasesForInsured(insured: InsuredRecord): CaseRecord[] {
    const norm = normalizeCedulaRif(insured.cedulaRif) || insured.cedulaRif;
    return cases.filter(
      (c) =>
        c.insuredId === insured.id ||
        (normalizeCedulaRif(c.cedulaRif) || c.cedulaRif) === norm ||
        (c.titularCedula && (normalizeCedulaRif(c.titularCedula) || c.titularCedula) === norm),
    );
  }

  function hasPolicySchedule(insured: InsuredRecord): boolean {
    const insPolicies = policies.filter((p) => p.insuredId === insured.id);
    if (insPolicies.some((p) => Boolean(p.policySchedulePath || p.policyNumber))) return true;
    if (insured.issuedPolicyRef) return true;
    return getCasesForInsured(insured).some((c) =>
      c.documents.some((d) => /cuadro|p[oó]liza/i.test(`${d.filename} ${d.diagnosisOrDetail}`)),
    );
  }

  // KPIs de Cartera
  const stats = useMemo(() => {
    const nearRenewalCount = policies.filter(isPolicyNearRenewal).length;
    const noScheduleCount = insuredList.filter((i) => !hasPolicySchedule(i)).length;
    const openClaimsCount = cases.filter(
      (c) => c.status !== 'Cerrado' && c.status !== 'Rechazado',
    ).length;
    return {
      totalInsured: insuredList.length,
      nearRenewalCount,
      noScheduleCount,
      openClaimsCount,
    };
  }, [insuredList, policies, cases]);

  const filteredInsured = useMemo(() => {
    const q = search.trim().toLowerCase();
    return insuredList.filter((ins) => {
      const insPolicies = policies.filter((p) => p.insuredId === ins.id);
      if (filterMode === 'renewal' && !insPolicies.some(isPolicyNearRenewal)) return false;
      if (filterMode === 'no_schedule' && hasPolicySchedule(ins)) return false;
      if (
        filterMode === 'exclusions' &&
        (ins.exclusions?.length ?? 0) === 0 &&
        !insPolicies.some((p) => (p.exclusions?.length ?? 0) > 0)
      ) {
        return false;
      }
      if (!q) return true;
      const matchPolicy = insPolicies.some(
        (p) =>
          (p.policyNumber ?? '').toLowerCase().includes(q) ||
          p.insurer.toLowerCase().includes(q),
      );
      return (
        ins.fullName.toLowerCase().includes(q) ||
        ins.cedulaRif.toLowerCase().includes(q) ||
        ins.defaultInsurer.toLowerCase().includes(q) ||
        matchPolicy
      );
    });
  }, [insuredList, policies, search, filterMode]);

  async function handleCreateInsured(e: React.FormEvent) {
    e.preventDefault();
    if (!newFullName.trim() || !newCedula.trim()) return;
    const created = await onSaveInsured({
      id: crypto.randomUUID(),
      cedulaRif: normalizeCedulaRif(newCedula) || newCedula.trim().toUpperCase(),
      fullName: newFullName.trim(),
      phone: newPhone.trim() || undefined,
      email: newEmail.trim() || undefined,
      defaultInsurer: newInsurer.trim() || 'Por asignar',
      primaryRamo: newRamo,
      exclusions: [],
      dependents: [],
    });
    if (created) {
      setSelectedInsuredId(created.id);
      setDetailTab('profile');
    }
    setShowNewInsuredForm(false);
    setNewFullName('');
    setNewCedula('');
    setNewPhone('');
    setNewEmail('');
  }

  // =========================================================================
  // VISTA DETALLE: FICHA COMPLETA DEL ASEGURADO
  // =========================================================================
  if (selectedInsured) {
    const insPolicies = policies.filter((p) => p.insuredId === selectedInsured.id);
    const insCases = getCasesForInsured(selectedInsured);
    const totalClaimedUsd = insCases.reduce(
      (acc, c) => acc + computeCaseTotals(c.documents, c.bcvRate || bcvRate).totalUsd,
      0,
    );
    const totalApprovedUsd = insCases.reduce((acc, c) => acc + (c.approvedUsd ?? 0), 0);
    const policyScheduleDocs = insPolicies.filter((p) => p.policySchedulePath || p.policyNumber);
    const permanentDocs = insCases.flatMap((c) =>
      c.documents
        .filter(
          (d) =>
            d.category === 'Cédula de Identidad' ||
            d.category === 'Carnet / Licencia' ||
            /cuadro|p[oó]liza|planilla|emisi[oó]n/i.test(`${d.filename} ${d.diagnosisOrDetail}`),
        )
        .map((d) => ({ ...d, caseId: c.id })),
    );

    return (
      <section className="space-y-4">
        {/* Cabecera de Ficha */}
        <div className="card-fintech rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedInsuredId(null)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                ← Cartera
              </button>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {selectedInsured.fullName}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-slate-700">
                    {selectedInsured.cedulaRif}
                  </span>
                  <span>·</span>
                  <span>{selectedInsured.defaultInsurer}</span>
                  <span>·</span>
                  <span>{selectedInsured.primaryRamo}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedInsured.phone && (
                <a
                  href={`https://wa.me/${selectedInsured.phone.replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold hover:bg-emerald-100"
                >
                  WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setDetailTab('claims');
                  setTimeout(() => claimUploadRef.current?.click(), 50);
                }}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
              >
                + Nuevo Siniestro
              </button>
            </div>
          </div>

          {/* Input oculto dedicado para leer Cuadro de Póliza con OCR + IA */}
          <input
            ref={policyUploadRef}
            type="file"
            accept="image/*,.pdf,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                void onUploadPolicySchedule(f, selectedInsured);
                e.target.value = '';
              }
            }}
          />

          {/* Tabs de la Ficha del Asegurado */}
          <div className="flex items-center gap-5 overflow-x-auto whitespace-nowrap border-b border-slate-200">
            {(
              [
                ['profile', 'Perfil y Grupo Familiar'],
                ['policies', `Pólizas y Exclusiones (${insPolicies.length})`],
                ['claims', `Siniestros (${insCases.length})`],
                ['docs', `Documentos Permanentes (${policyScheduleDocs.length + permanentDocs.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDetailTab(key)}
                className={`pb-2.5 text-xs font-semibold border-b-2 transition cursor-pointer ${
                  detailTab === key
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* TAB 1: PERFIL Y GRUPO FAMILIAR */}
          {detailTab === 'profile' && (
            <div className="space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Nombre completo
                  </label>
                  <input
                    type="text"
                    defaultValue={selectedInsured.fullName}
                    onBlur={(e) => {
                      const val = e.target.value.trim();
                      if (val && val !== selectedInsured.fullName) {
                        void onSaveInsured({ ...selectedInsured, fullName: val });
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Teléfono / WhatsApp
                  </label>
                  <input
                    type="text"
                    defaultValue={selectedInsured.phone ?? ''}
                    placeholder="Ej. +58 412 5551234"
                    onBlur={(e) => {
                      const val = e.target.value.trim();
                      if (val !== (selectedInsured.phone ?? '')) {
                        void onSaveInsured({ ...selectedInsured, phone: val || undefined });
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Correo electrónico
                  </label>
                  <input
                    type="email"
                    defaultValue={selectedInsured.email ?? ''}
                    placeholder="cliente@correo.com"
                    onBlur={(e) => {
                      const val = e.target.value.trim();
                      if (val !== (selectedInsured.email ?? '')) {
                        void onSaveInsured({ ...selectedInsured, email: val || undefined });
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Aseguradora principal
                  </label>
                  <InsurerCombobox
                    value={selectedInsured.defaultInsurer}
                    onChange={(val) =>
                      void onSaveInsured({ ...selectedInsured, defaultInsurer: val })
                    }
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Ramo principal
                  </label>
                  <select
                    value={selectedInsured.primaryRamo}
                    onChange={(e) =>
                      void onSaveInsured({
                        ...selectedInsured,
                        primaryRamo: e.target.value as RamoType,
                      })
                    }
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-semibold"
                  >
                    <option value="Salud / HCM">Salud / HCM</option>
                    <option value="Automóvil">Automóvil</option>
                    <option value="Patrimonial / Pólizas">Patrimonial / Pólizas</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Fecha de nacimiento
                  </label>
                  <input
                    type="text"
                    defaultValue={selectedInsured.birthDate ?? ''}
                    placeholder="DD/MM/YYYY"
                    onBlur={(e) => {
                      const val = e.target.value.trim();
                      if (val !== (selectedInsured.birthDate ?? '')) {
                        void onSaveInsured({ ...selectedInsured, birthDate: val || undefined });
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Notas internas del corredor
                </label>
                <textarea
                  rows={2}
                  defaultValue={selectedInsured.notes ?? ''}
                  placeholder="Observaciones comerciales, forma de pago habitual, preferencias..."
                  onBlur={(e) => {
                    const val = e.target.value.trim();
                    if (val !== (selectedInsured.notes ?? '')) {
                      void onSaveInsured({ ...selectedInsured, notes: val || undefined });
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5"
                />
              </div>

              {/* Grupo Familiar / Dependientes */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <div className="font-bold text-slate-800">
                  Grupo Familiar / Dependientes ({selectedInsured.dependents?.length ?? 0})
                </div>
                {(selectedInsured.dependents ?? []).length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(selectedInsured.dependents ?? []).map((dep) => (
                      <div
                        key={dep.id}
                        className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2"
                      >
                        <div>
                          <div className="font-semibold text-slate-900">{dep.fullName}</div>
                          <div className="text-[11px] text-slate-500">
                            {dep.relationship}
                            {dep.cedulaRif ? ` · ${dep.cedulaRif}` : ''}
                            {dep.birthDate ? ` · Nac: ${dep.birthDate}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void onSaveInsured({
                              ...selectedInsured,
                              dependents: (selectedInsured.dependents ?? []).filter(
                                (item) => item.id !== dep.id,
                              ),
                            })
                          }
                          className="text-red-600 font-semibold hover:underline cursor-pointer"
                        >
                          Quitar
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={depName}
                    onChange={(e) => setDepName(e.target.value)}
                    placeholder="Nombre del dependiente"
                    className="flex-1 min-w-[160px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    value={depCedula}
                    onChange={(e) => setDepCedula(e.target.value)}
                    placeholder="Cédula (opcional)"
                    className="w-32 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                  />
                  <select
                    value={depRel}
                    onChange={(e) =>
                      setDepRel(e.target.value as DependentItem['relationship'])
                    }
                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-semibold"
                  >
                    <option value="Cónyuge">Cónyuge</option>
                    <option value="Hijo/a">Hijo/a</option>
                    <option value="Padre/Madre">Padre/Madre</option>
                    <option value="Empleado">Empleado</option>
                    <option value="Otro">Otro</option>
                  </select>
                  <input
                    type="text"
                    value={depBirth}
                    onChange={(e) => setDepBirth(e.target.value)}
                    placeholder="Nac. DD/MM/YYYY"
                    className="w-32 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!depName.trim()) return;
                      const nextDep: DependentItem = {
                        id: crypto.randomUUID().slice(0, 8),
                        fullName: depName.trim(),
                        cedulaRif: depCedula.trim() || undefined,
                        relationship: depRel,
                        birthDate: depBirth.trim() || undefined,
                      };
                      void onSaveInsured({
                        ...selectedInsured,
                        dependents: [...(selectedInsured.dependents ?? []), nextDep],
                      });
                      setDepName('');
                      setDepCedula('');
                      setDepBirth('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                  >
                    + Agregar Dependiente
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PÓLIZAS Y EXCLUSIONES */}
          {detailTab === 'policies' && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-slate-600">
                  Sube el <strong>Cuadro de Póliza (PDF o foto)</strong> para que la IA extraiga coberturas, deducible, suma asegurada y exclusiones automáticamente.
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => policyUploadRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    {isProcessing ? 'Leyendo con IA...' : '+ Subir Cuadro de Póliza (OCR)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPolInsurer(selectedInsured.defaultInsurer || 'Seguros Mercantil');
                      setPolRamo(selectedInsured.primaryRamo || 'Salud / HCM');
                      setShowNewPolicyForm((prev) => !prev);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-semibold hover:bg-slate-200 cursor-pointer"
                  >
                    {showNewPolicyForm ? 'Cancelar' : '+ Manual'}
                  </button>
                </div>
              </div>

              {showNewPolicyForm && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Aseguradora</label>
                      <InsurerCombobox value={polInsurer} onChange={setPolInsurer} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Ramo</label>
                      <select
                        value={polRamo}
                        onChange={(e) => setPolRamo(e.target.value as RamoType)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-semibold"
                      >
                        <option value="Salud / HCM">Salud / HCM</option>
                        <option value="Automóvil">Automóvil</option>
                        <option value="Patrimonial / Pólizas">Patrimonial / Pólizas</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">N° Póliza</label>
                      <input
                        type="text"
                        value={polNumber}
                        onChange={(e) => setPolNumber(e.target.value)}
                        placeholder="Ej. POL-HCM-88412"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Suma Asegurada (USD)</label>
                      <input
                        type="number"
                        value={polSum}
                        onChange={(e) => setPolSum(e.target.value)}
                        placeholder="Ej. 50000"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Deducible (USD)</label>
                      <input
                        type="number"
                        value={polDeductible}
                        onChange={(e) => setPolDeductible(e.target.value)}
                        placeholder="Ej. 500"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Frecuencia Pago</label>
                      <select
                        value={polFreq}
                        onChange={(e) =>
                          setPolFreq(
                            e.target.value as NonNullable<PolicyRecord['paymentFrequency']>,
                          )
                        }
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                      >
                        <option value="Anual">Anual</option>
                        <option value="Semestral">Semestral</option>
                        <option value="Trimestral">Trimestral</option>
                        <option value="Mensual">Mensual</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Inicio Vigencia</label>
                      <input
                        type="text"
                        value={polStart}
                        onChange={(e) => setPolStart(e.target.value)}
                        placeholder="DD/MM/YYYY"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Fecha Renovación</label>
                      <input
                        type="text"
                        value={polRenewal}
                        onChange={(e) => setPolRenewal(e.target.value)}
                        placeholder="DD/MM/YYYY"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Estatus</label>
                      <select
                        value={polStatus}
                        onChange={(e) => setPolStatus(e.target.value as PolicyStatus)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-semibold"
                      >
                        <option value="Vigente">Vigente</option>
                        <option value="Por Renovar">Por Renovar</option>
                        <option value="Vencida">Vencida</option>
                        <option value="Suspendida">Suspendida</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Antigüedad</label>
                      <input
                        type="text"
                        value={polSeniority}
                        onChange={(e) => setPolSeniority(e.target.value)}
                        placeholder="Ej. Desde 2021"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">Procedencia otra Cía.</label>
                      <input
                        type="text"
                        value={polPrevInsurer}
                        onChange={(e) => setPolPrevInsurer(e.target.value)}
                        placeholder="Ej. Seguros Caracas (con continuidad)"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        void onSavePolicy({
                          id: crypto.randomUUID(),
                          insuredId: selectedInsured.id,
                          insurer: polInsurer.trim() || 'Por asignar',
                          ramo: polRamo,
                          policyNumber: polNumber.trim() || undefined,
                          insuredSumUsd: polSum ? Number.parseFloat(polSum) : undefined,
                          deductibleUsd: polDeductible ? Number.parseFloat(polDeductible) : undefined,
                          paymentFrequency: polFreq,
                          startDate: polStart.trim() || undefined,
                          renewalDate: polRenewal.trim() || undefined,
                          status: polStatus,
                          seniority: polSeniority.trim() || undefined,
                          previousInsurer: polPrevInsurer.trim() || undefined,
                          exclusions: [],
                        });
                        setShowNewPolicyForm(false);
                        setPolNumber('');
                        setPolSum('');
                        setPolDeductible('');
                      }}
                      className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                    >
                      Guardar Póliza
                    </button>
                  </div>
                </div>
              )}

              {insPolicies.length === 0 ? (
                <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-5 text-center text-slate-500">
                  Aún no hay pólizas registradas en esta ficha. Usa <strong>+ Nueva Póliza</strong> para cargar la primera.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {insPolicies.map((pol) => {
                    const near = isPolicyNearRenewal(pol);
                    return (
                      <div
                        key={pol.id}
                        className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">{pol.insurer}</div>
                            <div className="text-[11px] text-slate-500">
                              {pol.ramo} ·{' '}
                              <span className="font-mono">{pol.policyNumber || 'Sin número'}</span>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              near || pol.status === 'Vencida'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {near ? 'Por Renovar' : pol.status}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 font-mono">
                          {pol.insuredSumUsd !== undefined && (
                            <span>Suma: {formatUsd(pol.insuredSumUsd)}</span>
                          )}
                          {pol.deductibleUsd !== undefined && (
                            <span>Deducible: {formatUsd(pol.deductibleUsd)}</span>
                          )}
                          {pol.paymentFrequency && (
                            <span className="font-sans">Pago: {pol.paymentFrequency}</span>
                          )}
                          {(pol.startDate || pol.renewalDate) && (
                            <span>
                              Vigencia: {pol.startDate || '?'} → {pol.renewalDate || '?'}
                            </span>
                          )}
                        </div>
                        {pol.notes && (
                          <div className="text-[11px] text-slate-500 line-clamp-3 leading-relaxed">
                            {pol.notes}
                          </div>
                        )}
                        {(pol.exclusions?.length ?? 0) > 0 && (
                          <div className="text-[11px] text-amber-800 bg-amber-50/80 border border-amber-200/70 rounded px-2 py-1">
                            <strong>Exclusiones ({pol.exclusions?.length}):</strong>{' '}
                            {pol.exclusions?.map((e) => e.condition).join(' · ')}
                          </div>
                        )}
                        <div className="flex items-center justify-end gap-3">
                          {pol.policySchedulePath && (
                            <button
                              type="button"
                              onClick={() => void onOpenStorageFile(pol.policySchedulePath!)}
                              className="text-[11px] text-indigo-700 font-semibold hover:underline cursor-pointer"
                            >
                              Ver original
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onDeletePolicy(pol.id)}
                            className="text-[11px] text-red-600 font-semibold hover:underline cursor-pointer"
                          >
                            Eliminar póliza
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Exclusiones del Asegurado (RF-03 / RF-04) */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <div className="font-bold text-slate-800">
                  Exclusiones Médicas Declaradas (Permanentes / Temporales — RF-03 / RF-04)
                </div>
                {(selectedInsured.exclusions ?? []).length > 0 && (
                  <div className="space-y-1.5">
                    {(selectedInsured.exclusions ?? []).map((ex) => (
                      <div
                        key={ex.id}
                        className="flex items-center justify-between gap-2 bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-1.5"
                      >
                        <span>
                          <strong>{ex.condition}</strong> · {ex.type}
                          {ex.endDate ? ` (hasta ${ex.endDate})` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void onSaveInsured({
                              ...selectedInsured,
                              exclusions: (selectedInsured.exclusions ?? []).filter(
                                (item) => item.id !== ex.id,
                              ),
                            })
                          }
                          className="text-red-600 font-semibold cursor-pointer"
                        >
                          Quitar
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={exclCond}
                    onChange={(e) => setExclCond(e.target.value)}
                    placeholder="Condición (ej. Rodilla / Hernia)"
                    className="flex-1 min-w-[160px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                  />
                  <select
                    value={exclType}
                    onChange={(e) => setExclType(e.target.value as 'Permanente' | 'Temporal')}
                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-semibold"
                  >
                    <option value="Permanente">Permanente</option>
                    <option value="Temporal">Temporal</option>
                  </select>
                  {exclType === 'Temporal' && (
                    <input
                      type="text"
                      value={exclEnd}
                      onChange={(e) => setExclEnd(e.target.value)}
                      placeholder="DD/MM/YYYY"
                      className="w-28 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (!exclCond.trim()) return;
                      const nextEx: ExclusionItem = {
                        id: crypto.randomUUID().slice(0, 8),
                        condition: exclCond.trim(),
                        type: exclType,
                        endDate:
                          exclType === 'Temporal' && exclEnd.trim() ? exclEnd.trim() : undefined,
                      };
                      void onSaveInsured({
                        ...selectedInsured,
                        exclusions: [...(selectedInsured.exclusions ?? []), nextEx],
                      });
                      setExclCond('');
                      setExclEnd('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 cursor-pointer"
                  >
                    + Agregar Exclusión
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: SINIESTROS DEL ASEGURADO + DROPZONE INTEGRADO */}
          {detailTab === 'claims' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500">Total Siniestros</div>
                  <div className="text-lg font-bold font-mono text-slate-900">{insCases.length}</div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500">Total Reclamado</div>
                  <div className="text-lg font-bold font-mono text-blue-700">
                    {formatUsd(totalClaimedUsd)}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500">Total Aprobado / Liquidado</div>
                  <div className="text-lg font-bold font-mono text-emerald-700">
                    {formatUsd(totalApprovedUsd)}
                  </div>
                </div>
              </div>

              {/* Dropzone directo para este asegurado */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files.length > 0) {
                    void onUploadForInsured(e.dataTransfer.files, selectedInsured);
                  }
                }}
                className="bg-blue-50/50 border-2 border-dashed border-blue-300 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="font-bold text-slate-900">
                    + Nuevo Siniestro para {selectedInsured.fullName}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Arrastra fotos o PDFs aquí para abrir un nuevo trámite ya pre-vinculado a este asegurado.
                  </div>
                </div>
                <input
                  ref={claimUploadRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.txt"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      void onUploadForInsured(e.target.files, selectedInsured);
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => claimUploadRef.current?.click()}
                  className="px-3.5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {isProcessing ? 'Procesando...' : 'Subir Recaudos de Siniestro'}
                </button>
              </div>

              {insCases.length === 0 ? (
                <p className="text-slate-500 text-center py-4">
                  Este asegurado aún no tiene siniestros cargados.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-[11px]">
                        <th className="py-2 pr-3">Fecha</th>
                        <th className="py-2 px-3">Trámite / Ramo</th>
                        <th className="py-2 px-3">Diagnóstico / Motivo</th>
                        <th className="py-2 px-3 text-right">Reclamado</th>
                        <th className="py-2 px-3">Estatus</th>
                        <th className="py-2 pl-3 text-right">Acción</th>
                      </tr>
                    </thead>
                    <tbody>
                      {insCases.map((c) => {
                        const tot = computeCaseTotals(c.documents, c.bcvRate || bcvRate);
                        return (
                          <tr key={c.id} className="border-b border-slate-100 hover:bg-slate-50">
                            <td className="py-2 pr-3 font-mono whitespace-nowrap">{c.eventDate}</td>
                            <td className="py-2 px-3">
                              <span className="font-semibold">{c.caseType ?? 'Reembolso'}</span> ·{' '}
                              {c.ramo}
                            </td>
                            <td className="py-2 px-3 max-w-xs truncate">{c.diagnosisOrReason}</td>
                            <td className="py-2 px-3 text-right font-mono">
                              {formatUsd(tot.totalUsd)}
                              <div className="text-[10px] text-slate-400">
                                {formatBs(tot.totalBs)}
                              </div>
                            </td>
                            <td className="py-2 px-3">{c.status}</td>
                            <td className="py-2 pl-3 text-right">
                              <button
                                type="button"
                                onClick={() => onOpenClaim(c.id)}
                                className="px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 cursor-pointer"
                              >
                                Abrir Siniestro →
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: DOCUMENTOS PERMANENTES */}
          {detailTab === 'docs' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-600">
                  Cédulas, Cuadros de Póliza y Planillas de Emisión vinculados a este asegurado.
                </span>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => policyUploadRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {isProcessing ? 'Leyendo Cuadro con IA...' : '+ Subir Cuadro de Póliza (OCR)'}
                </button>
              </div>
              {permanentDocs.length === 0 && policyScheduleDocs.length === 0 ? (
                <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-5 text-center text-slate-500">
                  Aún no hay Cédula o Cuadro de Póliza guardado para este asegurado. Usa el botón de arriba para leerlo con IA.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {policyScheduleDocs.map((pol) => (
                      <div
                        key={`pol-doc-${pol.id}`}
                        className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-indigo-950 truncate">
                            Cuadro de Póliza · {pol.insurer}
                          </div>
                          <div className="text-[11px] text-indigo-700 truncate font-mono">
                            {pol.policyNumber || pol.ramo}
                            {pol.renewalDate ? ` · Renueva: ${pol.renewalDate}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {pol.policySchedulePath && (
                            <button
                              type="button"
                              onClick={() => void onOpenStorageFile(pol.policySchedulePath!)}
                              className="px-2.5 py-1 rounded bg-indigo-600 text-[11px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                            >
                              Ver original
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailTab('policies')}
                            className="px-2.5 py-1 rounded bg-white border border-indigo-200 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                          >
                            Ver póliza
                          </button>
                        </div>
                      </div>
                    ))}
                  {permanentDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{doc.filename}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {doc.category} {doc.date ? `· ${doc.date}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {doc.storagePath && (
                          <button
                            type="button"
                            onClick={() => void onOpenStorageFile(doc.storagePath!)}
                            className="px-2.5 py-1 rounded bg-indigo-600 text-[11px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                          >
                            Ver original
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenClaim(doc.caseId)}
                          className="px-2.5 py-1 rounded bg-white border border-slate-200 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
                        >
                          Ver
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  // =========================================================================
  // VISTA LISTA: CARTERA DE ASEGURADOS (CRM)
  // =========================================================================
  return (
    <section className="space-y-4">
      {/* KPIs de Cartera */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="card-fintech rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Total Asegurados</div>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1">
            {stats.totalInsured}
          </div>
        </div>
        <div className="card-fintech rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Pólizas por Renovar (≤30d)</div>
          <div className="text-xl font-bold font-mono text-amber-600 mt-1">
            {stats.nearRenewalCount}
          </div>
        </div>
        <div className="card-fintech rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Sin Cuadro de Póliza</div>
          <div className="text-xl font-bold font-mono text-indigo-600 mt-1">
            {stats.noScheduleCount}
          </div>
        </div>
        <div className="card-fintech rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Siniestros Abiertos</div>
          <div className="text-xl font-bold font-mono text-blue-600 mt-1">
            {stats.openClaimsCount}
          </div>
        </div>
      </div>

      {/* Tabla de Cartera */}
      <div className="card-fintech rounded-2xl p-4 sm:p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Cartera de Asegurados (CRM)</h2>
            <p className="text-[11px] text-slate-500">
              1 asegurado → múltiples pólizas, dependientes, exclusiones y siniestros.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewInsuredForm((prev) => !prev)}
            className="px-3.5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
          >
            {showNewInsuredForm ? 'Cancelar' : '+ Nuevo Asegurado'}
          </button>
        </div>

        {showNewInsuredForm && (
          <form
            onSubmit={(e) => void handleCreateInsured(e)}
            className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="Nombre completo *"
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
              />
              <input
                type="text"
                required
                value={newCedula}
                onChange={(e) => setNewCedula(e.target.value)}
                placeholder="Cédula o RIF (ej. V-18452910) *"
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
              />
              <input
                type="text"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="WhatsApp (ej. +58 412...)"
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
              />
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Correo electrónico"
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
              />
              <InsurerCombobox value={newInsurer} onChange={setNewInsurer} />
              <select
                value={newRamo}
                onChange={(e) => setNewRamo(e.target.value as RamoType)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-semibold"
              >
                <option value="Salud / HCM">Salud / HCM</option>
                <option value="Automóvil">Automóvil</option>
                <option value="Patrimonial / Pólizas">Patrimonial / Pólizas</option>
              </select>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
              >
                Guardar Asegurado
              </button>
            </div>
          </form>
        )}

        {/* Buscador + Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, cédula, aseguradora o N° póliza..."
            className="flex-1 min-w-[240px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5"
          />
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'Todos'],
                ['renewal', 'Por Renovar'],
                ['no_schedule', 'Sin Cuadro de Póliza'],
                ['exclusions', 'Con Exclusiones'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  filterMode === key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Tabla de Asegurados */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-[11px]">
                <th className="py-2 pr-3">Asegurado</th>
                <th className="py-2 px-3">Cédula / RIF</th>
                <th className="py-2 px-3">Aseguradora / Ramo</th>
                <th className="py-2 px-3 text-center">Pólizas</th>
                <th className="py-2 px-3 text-center">Exclusiones</th>
                <th className="py-2 px-3 text-center">Siniestros</th>
                <th className="py-2 pl-3 text-right">Ficha</th>
              </tr>
            </thead>
            <tbody>
              {filteredInsured.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No hay asegurados que coincidan con este filtro.
                  </td>
                </tr>
              ) : (
                filteredInsured.map((ins) => {
                  const insPolicies = policies.filter((p) => p.insuredId === ins.id);
                  const insClaims = getCasesForInsured(ins);
                  const exclCount =
                    (ins.exclusions?.length ?? 0) +
                    insPolicies.reduce((acc, p) => acc + (p.exclusions?.length ?? 0), 0);
                  const missingSchedule = !hasPolicySchedule(ins);
                  return (
                    <tr
                      key={ins.id}
                      className="border-b border-slate-100 hover:bg-slate-50/80 transition"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900">{ins.fullName}</div>
                        <div className="text-[11px] text-slate-400">
                          {ins.phone || ins.email || 'Sin contacto'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">{ins.cedulaRif}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-800">{ins.defaultInsurer}</div>
                        <div className="text-[11px] text-slate-500">{ins.primaryRamo}</div>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        <span>{insPolicies.length}</span>
                        {missingSchedule && (
                          <span
                            className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-sans"
                            title="Falta Cuadro de Póliza"
                          >
                            Sin cuadro
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {exclCount > 0 ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            {exclCount}
                          </span>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-blue-700">
                        {insClaims.length}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedInsuredId(ins.id);
                            setDetailTab('profile');
                          }}
                          className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 cursor-pointer"
                        >
                          Abrir Ficha →
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
