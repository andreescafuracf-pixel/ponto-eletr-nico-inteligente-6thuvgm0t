import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { History, Clock } from 'lucide-react'
import { formatSignedMinutes, parseSignedHHMM } from '@/lib/saldoHoras'

export interface HorasExtrasAntigasTarget {
  funcionarioNome: string
  matricula: string
  periodoLabel: string
  /** Saldo atual em minutos (0 quando não informado) */
  currentMinutes: number
  /** Horas Atuais do mês (calculadas) em minutos — apenas contexto do modal */
  horasAtuaisMinutos: number
  /** true quando já existe registro salvo para o colaborador/período */
  hasExistingRecord: boolean
}

interface HorasExtrasAntigasModalProps {
  open: boolean
  target: HorasExtrasAntigasTarget | null
  onClose: () => void
  /** Chamado com os minutos validados (pode ser 0); rejeita em caso de erro */
  onSave: (saldoMinutos: number) => Promise<void>
}

/**
 * Modal de entrada do saldo "Horas Extras Antigas" (vindo do equipamento
 * anterior). Aceita positivos e negativos ("12:30", "-05:45"), com dupla
 * confirmação padrão do espelho (DoubleConfirmModal) na sequência.
 */
export function HorasExtrasAntigasModal({
  open,
  target,
  onClose,
  onSave,
}: HorasExtrasAntigasModalProps) {
  const [value, setValue] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (open && target) {
      setValue(target.currentMinutes === 0 ? '' : formatSignedMinutes(target.currentMinutes))
      setIsSubmitting(false)
      setErrorMsg(null)
    }
  }, [open, target])

  if (!target) return null

  const parsed = parseSignedHHMM(value)

  const handleSubmit = async () => {
    if (parsed === null) {
      setErrorMsg('Valor inválido. Use o formato HH:MM, ex.: 12:30 ou -05:45.')
      return
    }
    setIsSubmitting(true)
    setErrorMsg(null)
    try {
      await onSave(parsed)
      onClose()
    } catch (err: any) {
      setErrorMsg(err?.message || 'Falha ao salvar o saldo de horas extras antigas.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const previewSaldo =
    parsed !== null ? formatSignedMinutes(target.horasAtuaisMinutos + parsed) : null

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-[460px] p-0 overflow-hidden bg-white border border-slate-200 shadow-2xl rounded-3xl">
        {/* Header */}
        <div className="p-5 text-white bg-gradient-to-br from-slate-950 to-slate-800">
          <DialogHeader className="text-left space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-400/20 text-teal-200 border border-teal-400/30 self-start">
              <History className="w-3.5 h-3.5" />
              <span>Saldo do Equipamento Anterior</span>
            </span>
            <DialogTitle className="text-base font-bold text-white tracking-tight mt-1">
              Horas Extras Antigas
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300">
              Informe o saldo de horas extras existente no equipamento de ponto anterior para
              consolidar com as horas do mês atual. Valores negativos são subtraídos.
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="p-5 space-y-4">
          {/* Detalhes */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-[10px] text-slate-400 block">Colaborador</span>
              <strong className="font-medium text-slate-900">{target.funcionarioNome}</strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Matrícula</span>
              <strong className="font-mono font-medium text-slate-900">{target.matricula}</strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Período</span>
              <strong className="font-medium text-slate-900">{target.periodoLabel}</strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Horas Atuais do Mês</span>
              <strong className="font-mono font-medium text-slate-900">
                {formatSignedMinutes(target.horasAtuaisMinutos)}
              </strong>
            </div>
          </div>

          {/* Campo de entrada */}
          <div className="space-y-1.5">
            <label
              htmlFor="horas-extras-antigas-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Saldo de horas extras antigas (positivo ou negativo)
            </label>
            <input
              id="horas-extras-antigas-input"
              type="text"
              inputMode="text"
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setErrorMsg(null)
              }}
              placeholder="Ex.: 12:30 ou -05:45"
              autoComplete="off"
              disabled={isSubmitting}
              className="w-full px-3.5 py-2.5 text-sm font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 text-slate-900"
              autoFocus
            />
            {errorMsg && <p className="text-[11px] text-rose-700 font-medium">{errorMsg}</p>}
            <p className="text-[11px] text-slate-500">
              {target.hasExistingRecord
                ? 'Já existe saldo salvo para este colaborador/período; o novo valor o substitui.'
                : 'Deixe em branco e confirme com 00:00 para remover um saldo salvo.'}
            </p>
          </div>

          {/* Preview do saldo final */}
          {previewSaldo && (
            <div className="flex items-center gap-2 p-3 bg-teal-50/70 border border-teal-200 rounded-xl text-xs text-teal-900">
              <Clock className="w-3.5 h-3.5 text-teal-600 flex-shrink-0" />
              <span>
                Saldo Final previsto: <strong className="font-mono">{previewSaldo}</strong>
              </span>
            </div>
          )}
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
            disabled={isSubmitting || parsed === null}
            className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-sm transition-transform active:scale-95 disabled:opacity-50"
          >
            <span>{isSubmitting ? 'Processando...' : 'Prosseguir para Confirmação →'}</span>
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
