import { useEffect, useRef, useState } from 'react';
import type { BrokerSessionInfo, SupabaseSyncStatus } from '../../../../infrastructure/supabase/repositories';

export type GlobalViewMode = 'main' | 'crm' | 'templates';

interface AppHeaderProps {
  globalView: GlobalViewMode;
  setGlobalView: (view: GlobalViewMode) => void;
  casesCount: number;
  bcvRate: number;
  setBcvRate: (rate: number) => void;
  supabaseStatus: SupabaseSyncStatus;
  brokerSession: BrokerSessionInfo | null;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  onOpenSettings: () => void;
  onOpenPrivacy: () => void;
  onOpenAuth: () => void;
}

/**
 * Barra superior compacta de 1 sola fila con navegación segmentada, tasa BCV y menú unificado.
 */
export function AppHeader({
  globalView,
  setGlobalView,
  casesCount,
  bcvRate,
  setBcvRate,
  supabaseStatus,
  brokerSession,
  highContrast,
  onToggleHighContrast,
  onOpenSettings,
  onOpenPrivacy,
  onOpenAuth,
}: AppHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const navItems: Array<{ id: GlobalViewMode; label: string }> = [
    { id: 'main', label: 'Expedientes' },
    { id: 'crm', label: `Tabla CRM (${casesCount})` },
    { id: 'templates', label: 'Plantillas' },
  ];

  return (
    <header className="bg-white border border-slate-200/90 rounded-xl px-3.5 h-12 flex items-center justify-between gap-3 shadow-xs">
      {/* Izquierda: Logo + Título + Estado discreto */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
          SO
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="font-bold text-sm text-slate-900 tracking-tight whitespace-nowrap">
            SegurOCR
          </h1>
          <span
            className={`inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap ${
              supabaseStatus.schemaReady
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-amber-50 text-amber-700 border border-amber-200'
            }`}
            title={
              supabaseStatus.schemaReady
                ? 'Supabase Conectado ✓'
                : 'Modo Local (Falta correr SQL en Supabase)'
            }
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                supabaseStatus.schemaReady ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span className="hidden md:inline">
              {supabaseStatus.schemaReady ? 'En línea' : 'Local'}
            </span>
          </span>
        </div>
      </div>

      {/* Centro: Navegación segmentada limpia */}
      <nav className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 shrink-0">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setGlobalView(item.id)}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
              globalView === item.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Derecha: BCV + Dropdown unificado de Cuenta y Ajustes */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs">
          <span className="text-slate-500 font-semibold text-[11px]">BCV</span>
          <input
            type="number"
            step="0.01"
            min="1"
            value={bcvRate}
            onChange={(e) => {
              const v = Number.parseFloat(e.target.value);
              if (Number.isFinite(v) && v > 0) setBcvRate(v);
            }}
            aria-label="Tasa BCV"
            className="w-20 bg-white border border-slate-200 rounded px-1.5 py-0.5 font-mono font-semibold text-xs text-slate-900 text-right"
          />
          <span className="text-slate-400 text-[11px]">Bs/$</span>
        </div>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap ${
              brokerSession
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span>{brokerSession ? brokerSession.email.split('@')[0] : 'Cuenta'}</span>
            <span className="text-[10px] text-slate-400">▾</span>
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAuth();
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between cursor-pointer"
              >
                <span className="font-semibold text-slate-800">
                  {brokerSession ? 'Cuenta Privada' : 'Iniciar Sesión / Registro'}
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                    brokerSession
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {brokerSession ? 'Activa' : 'Demo'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSettings();
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                ⚙ Motor OCR
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenPrivacy();
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                🔒 Privacidad y Seguridad
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleHighContrast();
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-50 text-slate-700 flex items-center justify-between cursor-pointer"
              >
                <span>◐ Alto Contraste</span>
                <span className="text-[10px] text-slate-400">
                  {highContrast ? 'Activo' : 'Normal'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
