import type { CaseRecord } from '../../../../shared/schemas';
import type { BrokerSessionInfo, SupabaseSyncStatus } from '../../../../infrastructure/supabase/repositories';
import type { GlobalViewMode } from './AppHeader';

interface AppSidebarProps {
  globalView: GlobalViewMode;
  setGlobalView: (view: GlobalViewMode) => void;
  stageMode: 'dropzone' | 'case';
  onNewCase: () => void;
  casesCount: number;
  insuredCount: number;
  filteredCases: CaseRecord[];
  activeCaseId: string;
  onSelectCase: (caseId: string) => void;
  sidebarSearch: string;
  setSidebarSearch: (q: string) => void;
  supabaseStatus: SupabaseSyncStatus;
  brokerSession: BrokerSessionInfo | null;
  onOpenAuth: () => void;
  onOpenSettings: () => void;
  onOpenPrivacy: () => void;
}

/**
 * Sidebar lateral oscuro estilo Fintech (Stripe / Linear) con navegación, casos y acceso de cuenta.
 */
export function AppSidebar({
  globalView,
  setGlobalView,
  stageMode,
  onNewCase,
  casesCount,
  insuredCount,
  filteredCases,
  activeCaseId,
  onSelectCase,
  sidebarSearch,
  setSidebarSearch,
  supabaseStatus,
  brokerSession,
  onOpenAuth,
  onOpenSettings,
  onOpenPrivacy,
}: AppSidebarProps) {
  return (
    <aside className="w-full lg:w-64 lg:sticky lg:top-0 lg:h-screen shrink-0 bg-[#0B1120] text-slate-200 border-b lg:border-b-0 lg:border-r border-slate-800/80 flex flex-col justify-between">
      <div className="p-3.5 space-y-4">
        {/* Marca + Estado */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-sm">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <div>
              <div className="font-bold text-sm text-white tracking-tight leading-tight">
                SegurOCR
              </div>
              <div className="text-[10px] text-slate-400 leading-tight">Venezuela</div>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded-full font-medium border ${
              supabaseStatus.schemaReady
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
            }`}
            title={
              supabaseStatus.schemaReady
                ? 'Supabase Conectado ✓'
                : 'Modo Local (Falta correr SQL en Supabase)'
            }
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                supabaseStatus.schemaReady ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            {supabaseStatus.schemaReady ? 'En línea' : 'Local'}
          </span>
        </div>

        {/* Botón primario */}
        <button
          type="button"
          onClick={onNewCase}
          className="w-full flex items-center justify-center gap-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white py-2 px-3 rounded-lg text-xs font-semibold shadow-sm hover:brightness-110 transition cursor-pointer"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          Nuevo Siniestro
        </button>

        {/* Navegación principal */}
        <nav className="space-y-0.5 text-xs">
          <button
            type="button"
            onClick={() => setGlobalView('main')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg font-medium transition cursor-pointer ${
              globalView === 'main'
                ? 'bg-white/10 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
              </svg>
              Siniestros
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
              {casesCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setGlobalView('crm')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg font-medium transition cursor-pointer ${
              globalView === 'crm'
                ? 'bg-white/10 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              Asegurados (CRM)
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
              {insuredCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setGlobalView('templates')}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg font-medium transition cursor-pointer ${
              globalView === 'templates'
                ? 'bg-white/10 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
            Plantillas
          </button>
        </nav>

        {/* Buscador y Casos Recientes */}
        <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
          <div className="relative">
            <svg
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
            </svg>
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder="Buscar asegurado o CI..."
              className="w-full bg-slate-900/90 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-blue-500"
            />
          </div>

          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 px-1">
            <span>Siniestros Recientes</span>
            <span className="font-mono">{filteredCases.length}</span>
          </div>

          <div className="space-y-1 max-h-[280px] lg:max-h-[380px] overflow-y-auto pr-0.5">
            {filteredCases.length === 0 ? (
              <p className="text-[11px] text-slate-500 text-center py-5 px-2">
                Sin siniestros aún. Suelta tus archivos a la derecha.
              </p>
            ) : (
              filteredCases.map((c) => {
                const isActive = globalView === 'main' && stageMode === 'case' && activeCaseId === c.id;
                const ready = c.status === 'Listo para Aseguradora' || c.status === 'Enviado';
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectCase(c.id)}
                    className={`w-full text-left p-2 rounded-lg border-l-2 transition cursor-pointer ${
                      isActive
                        ? 'bg-white/10 border-blue-500 text-white'
                        : 'border-transparent hover:bg-white/5 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{c.patientName}</span>
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          ready ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mt-0.5">
                      <span className="font-mono">{c.cedulaRif || 'Sin CI'}</span>
                      <span className="truncate ml-2">{c.ramo}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Footer del Sidebar */}
      <div className="p-3 border-t border-slate-800/80 space-y-1 text-xs">
        <button
          type="button"
          onClick={onOpenAuth}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-white/5 transition cursor-pointer"
        >
          <span className="flex items-center gap-2 truncate">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                brokerSession ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
            <span className="truncate font-medium">
              {brokerSession ? brokerSession.email : 'Cuenta Privada'}
            </span>
          </span>
          <span className="text-[10px] text-slate-500 shrink-0">
            {brokerSession ? 'Activa' : 'Demo'}
          </span>
        </button>

        <div className="flex items-center gap-1 pt-0.5">
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex-1 px-2 py-1.5 rounded-lg text-[11px] text-slate-400 hover:text-slate-200 hover:bg-white/5 transition cursor-pointer text-left"
          >
            ⚙ Motor OCR
          </button>
          <button
            type="button"
            onClick={onOpenPrivacy}
            className="flex-1 px-2 py-1.5 rounded-lg text-[11px] text-slate-400 hover:text-slate-200 hover:bg-white/5 transition cursor-pointer text-left"
          >
            🔒 Privacidad
          </button>
        </div>
      </div>
    </aside>
  );
}
