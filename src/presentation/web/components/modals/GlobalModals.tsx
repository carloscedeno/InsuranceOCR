import type { CaseRecord, ExtractedDocument, OcrEngineMode } from '../../../../shared/schemas';
import {
  signInBroker,
  signOutBroker,
  signUpBroker,
  type BrokerSessionInfo,
} from '../../../../infrastructure/supabase/repositories';

export type DeleteTarget =
  | { type: 'case'; caseRecord: CaseRecord }
  | { type: 'document'; docIndex: number; doc: ExtractedDocument }
  | null;

interface GlobalModalsProps {
  deleteTarget: DeleteTarget;
  onCancelDelete: () => void;
  onConfirmDelete: () => Promise<void>;
  showPrivacyModal: boolean;
  onClosePrivacy: () => void;
  showAuthModal: boolean;
  onCloseAuth: () => void;
  brokerSession: BrokerSessionInfo | null;
  authMode: 'login' | 'signup';
  setAuthMode: (mode: 'login' | 'signup') => void;
  authEmail: string;
  setAuthEmail: (email: string) => void;
  authPassword: string;
  setAuthPassword: (pwd: string) => void;
  authError: string;
  setAuthError: (err: string) => void;
  authBusy: boolean;
  setAuthBusy: (busy: boolean) => void;
  showSettings: boolean;
  onCloseSettings: () => void;
  engineMode: OcrEngineMode;
  setEngineMode: (mode: OcrEngineMode) => void;
  onNotify: (msg: string) => void;
}

/**
 * Modales globales de la aplicación: Borrado Seguro, Privacidad, Cuenta Privada y Motor OCR.
 */
export function GlobalModals({
  deleteTarget,
  onCancelDelete,
  onConfirmDelete,
  showPrivacyModal,
  onClosePrivacy,
  showAuthModal,
  onCloseAuth,
  brokerSession,
  authMode,
  setAuthMode,
  authEmail,
  setAuthEmail,
  authPassword,
  setAuthPassword,
  authError,
  setAuthError,
  authBusy,
  setAuthBusy,
  showSettings,
  onCloseSettings,
  engineMode,
  setEngineMode,
  onNotify,
}: GlobalModalsProps) {
  return (
    <>
      {/* MODAL DE CONFIRMACIÓN DE BORRADO SEGURO */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-4 space-y-3 text-xs shadow-lg">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-red-700">Confirmar Eliminación Segura</h3>
              <button
                type="button"
                onClick={onCancelDelete}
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
                onClick={onCancelDelete}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void onConfirmDelete()}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 text-white font-bold hover:bg-red-700 cursor-pointer"
              >
                Sí, Eliminar Definitivamente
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
                onClick={onClosePrivacy}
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
                onClick={onClosePrivacy}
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
                onClick={onCloseAuth}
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
                    onClick={onCloseAuth}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void (async () => {
                        await signOutBroker();
                        onCloseAuth();
                        onNotify('Sesión cerrada. Volviste al espacio demo.');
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
                      onCloseAuth();
                      onNotify(`Bienvenido, ${res.session?.email ?? ''}`);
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
                      onCloseAuth();
                      onNotify('Cuenta privada creada y conectada.');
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
                    onClick={onCloseAuth}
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
                onClick={onCloseSettings}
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
                onClick={onCloseSettings}
                className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
