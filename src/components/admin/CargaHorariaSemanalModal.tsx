import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { CalendarClock, Clock } from 'lucide-react'
import {
  formatarHHMMComSinal,
  formatarCargaSemanalHoras,
  parseCargaSemanalHoras,
  calcularCargaEsperadaMesMinutos,
  cargaSemanalParaMinutos,
  CARGA_SEMANAL_PADRAO_HORAS,
} from '@/lib/cargaHoraria'
import { formatSignedMinutes } from '@/lib/saldoHoras'

export interface CargaHorariaTarget {
  funcionarioNome: string
  matricula: string
  /** Carga semanal salva em horas decimais (null = não informada / usa padrão) */
  currentHoras: number | null
  /** Horas Atuais do mês (calculadas) em minutos — apenas contexto do modal */
  horasAtuaisMinutos: number
  /** Horas Extras Antigas do período em minutos (0 quando não informadas) */
  horasExtrasAntigasMinutos: number
  /** Ano/mês do espelho (para prever a carga esperada) */
  year: number
  month: number
}

interface CargaHorariaSemanalModalProps {
  open: boolean
  target: CargaHorariaTarget | null
  onClose: () => void
  /** Chamado com a carga semanal validada em horas decimais; rejeita em caso de erro */
  onSave: (cargaHoras: number) => Promise<void>
}

/**
 * Modal de entrada da "Carga Horária Semanal" do colaborador (jornada
 * contratual fixa, persistida por funcionário). Aceita "44", "44:00",
 * "44,5", "36h". A gravação passa pela dupla confirmação padrão do espelho
 * (DoubleConfirmModal) na sequência.
 */
export function CargaHorariaSemanalModal({
  open,
  target,
  onClose,
  onSave,
}: CargaHorariaSemanalModalProps) {
  const [value, setValue] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (open && target) {
      setValue(
        target.currentHoras && target.currentHoras > 0
          ? formatarCargaSemanalHoras(target.currentHoras).replace('h', '')
          : '',
      )
      setIsSubmitting(false)
      setErrorMsg(null)
    }
  }, [open, target])

  if (!target) return null

  const parsed = parseCargaSemanalHoras(value)
  const minutosSemanais = cargaSemanalParaMinutos(parsed)
  const cargaEsperadaPrevista = calcularCargaEsperadaMesMinutos(parsed, target.year, target.month)
  const saldoPrevisto =
    target.horasAtuaisMinutos + target.horasExtrasAntigasMinutos - cargaEsperadaPrevista

  const handleSubmit = async () => {
    if (parsed === null) {
      setErrorMsg(
        `Valor inválido. Use horas semanais, ex.: 44, 44:00 ou 40:30 (padrão CLT: ${CARGA_SEMANAL_PADRAO_HORAS}h).`,
      )
      return
    }
    setIsSubmitting(true)
    setErrorMsg(null)
    try {
      await onSave(parsed)
      onClose()
    } catch (err: any) {
      setErrorMsg(err?.message || 'Falha ao salvar a carga horária semanal.')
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
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-400/20 text-teal-200 border border-teal-400/30 self-start">
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Jornada Contratual do Colaborador</span>
            </span>
            <DialogTitle className="text-base font-bold text-white tracking-tight mt-1">
              Carga Horária Semanal
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300">
              Informe a carga semanal de trabalho deste colaborador. A carga esperada do mês é
              calculada como (carga semanal ÷ 5) × dias úteis do mês (seg–sex) e usada para apurar o
              banco de horas.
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
              <span className="text-[10px] text-slate-400 block">Horas Atuais do Mês</span>
              <strong className="font-mono font-medium text-slate-900">
                {formatSignedMinutes(target.horasAtuaisMinutos)}
              </strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Horas Extras Antigas</span>
              <strong className="font-mono font-medium text-slate-900">
                {formatSignedMinutes(target.horasExtrasAntigasMinutos || 0)}
              </strong>
            </div>
          </div>

          {/* Campo de entrada */}
          <div className="space-y-1.5">
            <label
              htmlFor="carga-horaria-semanal-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Carga horária total de trabalho por semana (horas)
            </label>
            <input
              id="carga-horaria-semanal-input"
              type="text"
              inputMode="decimal"
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setErrorMsg(null)
              }}
              placeholder={`Ex.: 44 ou 44:00 (padrão ${CARGA_SEMANAL_PADRAO_HORAS}h)`}
              autoComplete="off"
              disabled={isSubmitting}
              className="w-full px-3.5 py-2.5 text-sm font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 text-slate-900"
              autoFocus
            />
            {errorMsg && <p className="text-[11px] text-rose-700 font-medium">{errorMsg}</p>}
            <p className="text-[11px] text-slate-500">
              A carga é um dado do cadastro do colaborador (não muda por mês). Sem informar, o
              sistema usa {CARGA_SEMANAL_PADRAO_HORAS}h/semana.
            </p>
          </div>

          {/* Preview do fechamento com o valor digitado */}
          {parsed !== null && (
            <div className="flex items-center gap-2 p-3 bg-teal-50/70 border border-teal-200 rounded-xl text-xs text-teal-900 flex-wrap">
              <Clock className="w-3.5 h-3.5 text-teal-600 flex-shrink-0" />
              <span>
                Previsto: {minutosSemanais / 60}h/sem ÷ 5 ×{' '}
                {calcularCargaEsperadaMesMinutos(parsed, target.year, target.month) > 0
                  ? Math.round(cargaEsperadaPrevista / (minutosSemanais / 5))
                  : 0}{' '}
                dias úteis ={' '}
                <strong className="font-mono">{formatarHHMMComSinal(cargaEsperadaPrevista)}</strong>{' '}
                no mês. Saldo previsto:{' '}
                <strong
                  className={`font-mono ${saldoPrevisto < 0 ? 'text-rose-700' : 'text-emerald-700'}`}
                >
                  {formatarHHMMComSinal(saldoPrevisto)}
                </strong>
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
