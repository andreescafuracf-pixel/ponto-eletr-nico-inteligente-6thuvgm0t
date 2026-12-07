import { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { ShieldAlert, AlertTriangle, CheckCircle2 } from 'lucide-react'

export interface DoubleConfirmAction {
  title: string
  description: string
  confirmText?: string
  cancelText?: string
  variant?: 'danger' | 'warning' | 'primary'
  requireTypedWord?: string // e.g. "CONFIRMAR" or "EXCLUIR" if typed confirmation is desired
  details?: { label: string; value: string }[]
  onConfirm: () => Promise<void> | void
  /** Chamado quando o administrador cancela a dupla confirmação (destrava o modal de origem). */
  onCancel?: () => void
}

interface DoubleConfirmModalProps {
  open: boolean
  action: DoubleConfirmAction | null
  onClose: () => void
}

export function DoubleConfirmModal({ open, action, onClose }: DoubleConfirmModalProps) {
  // Step 1: initial confirmation; Step 2: explicit final warning
  const [step, setStep] = useState<1 | 2>(1)
  const [typedInput, setTypedInput] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setStep(1)
      setTypedInput('')
      setIsSubmitting(false)
      setErrorMsg(null)
    }
  }, [open, action])

  if (!action) return null

  const isDanger = action.variant === 'danger'
  const requireTyped = action.requireTypedWord

  const handleFirstStep = () => {
    setStep(2)
  }

  // Cancelamento em qualquer etapa: fecha e avisa o modal de origem (destrava "Salvando...")
  const handleCancel = () => {
    action.onCancel?.()
    onClose()
  }

  const handleFinalConfirm = async () => {
    if (requireTyped && typedInput.trim().toUpperCase() !== requireTyped.toUpperCase()) {
      setErrorMsg(`Digite exatamente "${requireTyped}" para continuar.`)
      return
    }

    setIsSubmitting(true)
    setErrorMsg(null)
    try {
      await action.onConfirm()
      onClose()
    } catch (err: any) {
      setErrorMsg(err.message || 'Falha ao executar a ação solicitada.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !isSubmitting && handleCancel()}>
      <DialogContent className="sm:max-w-[480px] p-0 overflow-hidden bg-white border border-slate-200 shadow-2xl rounded-3xl">
        {/* Header with step indicator */}
        <div
          className={`p-5 text-white ${
            step === 2
              ? isDanger
                ? 'bg-gradient-to-br from-rose-950 to-rose-800'
                : 'bg-gradient-to-br from-amber-950 to-amber-800'
              : 'bg-gradient-to-br from-slate-950 to-slate-800'
          }`}
        >
          <DialogHeader className="text-left space-y-1">
            <div className="flex items-center justify-between">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  step === 2
                    ? 'bg-rose-400/20 text-rose-200 border border-rose-400/30'
                    : 'bg-teal-400/20 text-teal-200 border border-teal-400/30'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Dupla Confirmação do Administrador (Etapa {step} de 2)</span>
              </span>
            </div>
            <DialogTitle className="text-base font-bold text-white tracking-tight mt-1">
              {step === 1 ? action.title : 'Confirmação Final Obrigatória'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300">
              {step === 1
                ? action.description
                : 'Esta ação altera registros oficiais e ficará salva no histórico de auditoria.'}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Details summary */}
          {action.details && action.details.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2 text-xs">
              <span className="font-bold text-slate-700 block uppercase tracking-wider text-[10px]">
                Detalhes do Registro
              </span>
              <div className="grid grid-cols-2 gap-2 text-slate-800">
                {action.details.map((d, idx) => (
                  <div key={idx}>
                    <span className="text-[10px] text-slate-400 block">{d.label}</span>
                    <strong className="font-medium text-slate-900">{d.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Step 1 Content */}
          {step === 1 && (
            <div className="p-3 bg-teal-50/70 border border-teal-200 text-teal-900 text-xs rounded-xl leading-relaxed space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-teal-600" />
                <span>Etapa 1: Revisão do Lançamento</span>
              </p>
              <p className="text-[11px] text-teal-800">
                Revise os dados acima. Ao prosseguir, o sistema solicitará a confirmação definitiva
                para gravar a alteração de ponto na auditoria.
              </p>
            </div>
          )}

          {/* Step 2 Content */}
          {step === 2 && (
            <div className="space-y-3">
              <div
                className={`p-3.5 rounded-2xl border text-xs leading-relaxed space-y-1.5 ${
                  isDanger
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-sm">
                  <AlertTriangle
                    className={`w-4 h-4 ${isDanger ? 'text-rose-600' : 'text-amber-600'}`}
                  />
                  <span>
                    {isDanger ? 'Atenção: Ação Irreversível' : 'Confirmar alteração de batida?'}
                  </span>
                </div>
                <p className="text-xs">
                  {isDanger
                    ? 'Esta batida de ponto será removida permanentemente da base de dados e da folha do colaborador.'
                    : 'Esta ação ficará registrada na auditoria com o identificador do administrador logado, data e justificativa.'}
                </p>
              </div>

              {requireTyped && (
                <div className="space-y-1.5 pt-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Para confirmar a exclusão, digite exatamente{' '}
                    <span className="font-mono font-black text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                      {requireTyped}
                    </span>{' '}
                    abaixo:
                  </label>
                  <input
                    type="text"
                    value={typedInput}
                    onChange={(e) => {
                      setTypedInput(e.target.value)
                      setErrorMsg(null)
                    }}
                    placeholder={`Digite ${requireTyped}`}
                    className="w-full px-3.5 py-2 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/30 uppercase text-slate-900"
                    autoFocus
                  />
                </div>
              )}
            </div>
          )}

          {/* Footer actions */}
          <DialogFooter className="pt-3 border-t border-slate-100 flex-row sm:justify-between items-center gap-2">
            <div>
              {step === 2 && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  disabled={isSubmitting}
                  className="text-xs text-slate-500 hover:text-slate-800 font-semibold p-1"
                >
                  ← Voltar
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancel}
                disabled={isSubmitting}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancelar
              </button>

              {step === 1 ? (
                <button
                  type="button"
                  onClick={handleFirstStep}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-sm transition-transform active:scale-95"
                >
                  <span>Prosseguir para Confirmação →</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleFinalConfirm}
                  disabled={
                    isSubmitting ||
                    (!!requireTyped &&
                      typedInput.trim().toUpperCase() !== requireTyped.toUpperCase())
                  }
                  className={`px-4 py-2 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-sm transition-transform active:scale-95 disabled:opacity-50 ${
                    isDanger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-teal-600 hover:bg-teal-700'
                  }`}
                >
                  {isSubmitting ? (
                    <span>Processando...</span>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4" />
                      <span>{action.confirmText || 'Confirmar e Gravar na Auditoria'}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
