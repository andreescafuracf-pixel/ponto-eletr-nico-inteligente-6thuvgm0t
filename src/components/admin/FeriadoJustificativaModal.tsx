import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { PartyPopper, CalendarX } from 'lucide-react'

export interface FeriadoJustificativaTarget {
  /** "YYYY-MM-DD" do dia a marcar/desmarcar */
  dateStr: string
  /** true quando o dia JÁ é feriado (ação = desmarcar) */
  isFeriado: boolean
  /** Justificativa atual do feriado (pré-preenche ao desmarcar) */
  currentJustificativa: string
  /** Rótulo legível do período, ex.: "Dezembro de 2025" */
  periodoLabel: string
}

interface FeriadoJustificativaModalProps {
  open: boolean
  target: FeriadoJustificativaTarget | null
  onClose: () => void
  /**
   * Chamado com a justificativa validada; rejeita em caso de erro.
   * Abre a DoubleConfirmModal na sequência (padrão do projeto).
   */
  onConfirm: (justificativa: string) => Promise<void>
}

/**
 * Modal de justificativa obrigatória para marcar/desmarcar um dia como
 * FERIADO no espelho de ponto. Segue o padrão do projeto: modal próprio
 * coleta o valor e, ao confirmar, abre a DoubleConfirmModal com os
 * detalhes auditáveis (data, ação, justificativa, administrador).
 */
export function FeriadoJustificativaModal({
  open,
  target,
  onClose,
  onConfirm,
}: FeriadoJustificativaModalProps) {
  const [justificativa, setJustificativa] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (open && target) {
      setJustificativa(target.currentJustificativa || '')
      setIsSubmitting(false)
      setErrorMsg(null)
    }
  }, [open, target])

  if (!target) return null

  const dataLabel = target.dateStr.split('-').reverse().join('/')
  const desmarcando = target.isFeriado

  const handleSubmit = async () => {
    if (!justificativa.trim()) {
      setErrorMsg('A justificativa é obrigatória para registrar a ação na auditoria.')
      return
    }
    setIsSubmitting(true)
    setErrorMsg(null)
    try {
      await onConfirm(justificativa.trim())
      onClose()
    } catch (err: any) {
      setErrorMsg(err?.message || 'Falha ao registrar o feriado.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-[460px] p-0 overflow-hidden bg-white border border-slate-200 shadow-2xl rounded-3xl">
        {/* Header */}
        <div className="p-5 text-white bg-gradient-to-br from-slate-950 to-slate-800">
          <DialogHeader className="text-left space-y-1">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold self-start border ${
                desmarcando
                  ? 'bg-rose-400/20 text-rose-200 border-rose-400/30'
                  : 'bg-amber-400/20 text-amber-200 border-amber-400/30'
              }`}
            >
              {desmarcando ? (
                <>
                  <CalendarX className="w-3.5 h-3.5" />
                  <span>Desmarcar Feriado</span>
                </>
              ) : (
                <>
                  <PartyPopper className="w-3.5 h-3.5" />
                  <span>Marcar Feriado</span>
                </>
              )}
            </span>
            <DialogTitle className="text-base font-bold text-white tracking-tight mt-1">
              {desmarcando
                ? `Desmarcar feriado de ${dataLabel}`
                : `Marcar dia ${dataLabel} como feriado`}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300">
              {desmarcando
                ? 'O dia voltará a contar como dia útil e volta a gerar falta quando não houver batidas.'
                : 'O dia deixa de contar como falta e sai da carga esperada do mês (dias úteis) para todos os colaboradores.'}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="p-5 space-y-4">
          {/* Detalhes */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-[10px] text-slate-400 block">Data</span>
              <strong className="font-mono font-medium text-slate-900">{dataLabel}</strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Período</span>
              <strong className="font-medium text-slate-900">{target.periodoLabel}</strong>
            </div>
            <div className="col-span-2">
              <span className="text-[10px] text-slate-400 block">Impacto no cálculo</span>
              <strong className="font-medium text-slate-900">
                {desmarcando
                  ? 'Volta a contar dia útil e falta para todos os colaboradores'
                  : 'Deixa de contar falta e reduz os dias úteis / carga esperada do mês'}
              </strong>
            </div>
          </div>

          {/* Campo de justificativa */}
          <div className="space-y-1.5">
            <label
              htmlFor="feriado-justificativa-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Justificativa (obrigatória — registrada na auditoria)
            </label>
            <textarea
              id="feriado-justificativa-input"
              value={justificativa}
              onChange={(e) => {
                setJustificativa(e.target.value)
                setErrorMsg(null)
              }}
              placeholder={
                desmarcando
                  ? 'Ex.: Feriado marcado por engano; o dia deve ser trabalhado normalmente.'
                  : 'Ex.: Feriado municipal (Lei nº X), ponto facultativo decretado pelo município...'
              }
              rows={3}
              autoComplete="off"
              disabled={isSubmitting}
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 text-slate-900 resize-none"
              autoFocus
            />
            {errorMsg && <p className="text-[11px] text-rose-700 font-medium">{errorMsg}</p>}
            {desmarcando && target.currentJustificativa && (
              <p className="text-[11px] text-slate-500">
                Justificativa atual do feriado: “{target.currentJustificativa}”
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="p-5 pt-3 border-t border-slate-100 sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || !justificativa.trim()}
            className={`px-4 py-2 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-sm transition-transform active:scale-95 disabled:opacity-50 ${
              desmarcando ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            <span>{isSubmitting ? 'Processando...' : 'Prosseguir para Confirmação →'}</span>
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
