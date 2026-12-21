import { useEffect, useMemo, useRef, useState } from 'react';
import { VENEZUELA_INSURERS, filterInsurers } from '../../../../core/venezuela-insurers';

interface InsurerComboboxProps {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  className?: string;
  options?: readonly string[];
}

/**
 * Selector buscable de aseguradoras (subcadena insensible a mayúsculas y acentos).
 */
export function InsurerCombobox({
  value,
  onChange,
  placeholder = 'Buscar aseguradora (ej. Mapfre, Mercantil)...',
  className = '',
  options = VENEZUELA_INSURERS,
}: InsurerComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const matches = useMemo(() => filterInsurers(query, options), [query, options]);

  function selectValue(val: string) {
    setQuery(val);
    onChange(val);
    setOpen(false);
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            onChange(val);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches.length > 0 && open) {
              e.preventDefault();
              selectValue(matches[0]);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          className="w-full bg-white border border-slate-200 rounded-lg pl-2.5 pr-7 py-1.5 text-xs text-slate-800"
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setOpen((prev) => !prev)}
          aria-label="Desplegar aseguradoras"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-[10px] px-1 cursor-pointer"
        >
          ▾
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1 max-h-52 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-40 text-xs">
          {matches.length === 0 ? (
            <button
              type="button"
              onClick={() => selectValue(query.trim() || 'Por asignar')}
              className="w-full text-left px-3 py-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Usar &ldquo;{query.trim() || 'Por asignar'}&rdquo;
            </button>
          ) : (
            matches.map((insurer) => (
              <button
                key={insurer}
                type="button"
                onClick={() => selectValue(insurer)}
                className={`w-full text-left px-3 py-1.5 hover:bg-blue-50 hover:text-blue-700 transition cursor-pointer ${
                  insurer === value ? 'bg-blue-50/80 font-semibold text-blue-700' : 'text-slate-700'
                }`}
              >
                {insurer}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
