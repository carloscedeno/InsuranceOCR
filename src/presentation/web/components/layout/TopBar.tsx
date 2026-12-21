import type { GlobalViewMode } from './AppHeader';

interface TopBarProps {
  globalView: GlobalViewMode;
  stageMode: 'dropzone' | 'case';
  activePatientName?: string;
  bcvRate: number;
  setBcvRate: (rate: number) => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
}

/**
 * Barra superior translúcida con breadcrumb de contexto y tasa BCV editable.
 */
export function TopBar({
  globalView,
  stageMode,
  activePatientName,
  bcvRate,
  setBcvRate,
  highContrast,
  onToggleHighContrast,
}: TopBarProps) {
  const sectionLabel =
    globalView === 'crm'
      ? 'Asegurados (CRM)'
      : globalView === 'templates'
        ? 'Plantillas por Ramo'
        : stageMode === 'case' && activePatientName
          ? activePatientName
          : 'Nuevo Siniestro';

  return (
    <header className="sticky top-0 z-20 h-13 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-5 flex items-center justify-between gap-3">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs min-w-0">
        <span className="text-slate-400 font-medium hidden sm:inline">SegurOCR</span>
        <span className="text-slate-300 hidden sm:inline">/</span>
        <span className="text-slate-500 font-medium">
          {globalView === 'main' ? 'Siniestros' : 'Cartera'}
        </span>
        <span className="text-slate-300">/</span>
        <span className="font-semibold text-slate-900 truncate">{sectionLabel}</span>
      </div>

      {/* Controles rápidos derecha */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-1.5 bg-slate-100/90 border border-slate-200/80 rounded-lg px-2.5 py-1 text-xs">
          <span className="text-slate-500 font-semibold text-[11px]">Tasa BCV</span>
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

        <button
          type="button"
          onClick={onToggleHighContrast}
          aria-label="Alternar alto contraste"
          title={highContrast ? 'Desactivar alto contraste' : 'Activar alto contraste'}
          className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition cursor-pointer ${
            highContrast
              ? 'bg-slate-900 text-white border-slate-700'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          ◐
        </button>
      </div>
    </header>
  );
}
