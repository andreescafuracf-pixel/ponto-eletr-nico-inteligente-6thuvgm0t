import { useState, useEffect } from 'react'
import { Hourglass, CalendarClock, Check } from 'lucide-react'
import type { PontoTipo } from '@/types/ponto'
import type { InlineEditTarget } from './InlineEditPontoModal'

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((v) => parseInt(v, 10))
  return (h || 0) * 60 + (m || 0)
}

function minutesToHHMM(totalMin: number): string {
  const normalized = ((totalMin % 1440) + 1440) % 1440
  const h = Math.floor(normalized / 60)
  const m = normalized % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function isValidHHMM(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false
  const [h, m] = value.split(':').map((v) => parseInt(v, 10))
  return h >= 0 && h <= 23 && m >= 0 && m <= 59
}

export interface IntervaloPainelValue {
  pausaInicio: string
  pausaFim: string
}

interface IntervaloRapidoPanelProps {
  target: InlineEditTarget
  value: IntervaloPainelValue | null
  onChange: (value: IntervaloPainelValue | null) => void
  onConfirm: () => void
  saving?: boolean
}

/**
 * Painel "Lançar intervalo de 1h" — presente apenas quando o modal é aberto
 * para um slot do ciclo (Entrada / Saída Intervalo / Retorno Intervalo / Saída)
 * e o dia ainda não tem o par de intervalo completo.
 * Pré-preenche os dois horários (saída do intervalo e retorno do intervalo,
 * 1h de diferença) a partir do horário digitado no modal; ambos editáveis.
 */
export function IntervaloRapidoPanel({
  target,
  value,
  onChange,
  onConfirm,
  saving,
}: IntervaloRapidoPanelProps) {
  const baseTime = target.currentTime || ''
  const suggested = value ?? {
    pausaInicio: baseTime,
    pausaFim: minutesToHHMM(timeToMinutes(baseTime) + 60),
  }
  const [local, setLocal] = useState({
    pausaInicio: suggested.pausaInicio,
    pausaFim: suggested.pausaFim,
  })

  // Sincroniza quando o painel é aberto/fechado ou o alvo muda
  useEffect(() => {
    setLocal({
      pausaInicio: suggested.pausaInicio,
      pausaFim: suggested.pausaFim,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.pausaInicio, value?.pausaFim, target.dateStr, target.day])

  if (!value) return null

  const durMin = timeToMinutes(local.pausaFim) - timeToMinutes(local.pausaInicio)
  const durLabel =
    isValidHHMM(local.pausaInicio) && isValidHHMM(local.pausaFim) && durMin > 0
      ? `${Math.floor(durMin / 60)}h${String(durMin % 60).padStart(2, '0')}`
      : null

  const handleChange = (patch: Partial<typeof local>) => {
    const next = { ...local, ...patch }
    setLocal(next)
    onChange(next)
  }

  return (
    <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2.5 animate-in fade-in">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Hourglass className="w-3.5 h-3.5 text-indigo-600" />
          <span className="text-xs font-bold text-indigo-900">
            Lançar intervalo de 1h (colaborador não bateu o intervalo)
          </span>
        </div>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="text-[11px] font-semibold text-indigo-500 hover:text-indigo-700 px-1 py-0.5"
          aria-label="Fechar opção de lançar intervalo de 1h"
        >
          Remover
        </button>
      </div>
      <p className="text-[11px] text-indigo-700 leading-relaxed">
        Preenche automaticamente a <strong>Saída do Intervalo</strong> e o{' '}
        <strong>Retorno do Intervalo</strong> com 1h de diferença. Confirme os horários abaixo —
        eles ficam editáveis antes de salvar.
      </p>
      <div className="flex items-end gap-2">
        <div className="flex-1 space-y-1">
          <label
            htmlFor="intervalo-pausa-inicio"
            className="block text-[10px] font-bold uppercase tracking-wide text-indigo-700"
          >
            Saída do intervalo
          </label>
          <input
            id="intervalo-pausa-inicio"
            type="time"
            value={local.pausaInicio}
            onChange={(e) => handleChange({ pausaInicio: e.target.value })}
            className="w-full px-2.5 py-2 text-sm font-mono font-bold bg-white border border-indigo-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 text-slate-900"
          />
        </div>
        <span className="pb-2 text-indigo-400 text-xs font-bold">→</span>
        <div className="flex-1 space-y-1">
          <label
            htmlFor="intervalo-pausa-fim"
            className="block text-[10px] font-bold uppercase tracking-wide text-indigo-700"
          >
            Retorno do intervalo
          </label>
          <input
            id="intervalo-pausa-fim"
            type="time"
            value={local.pausaFim}
            onChange={(e) => handleChange({ pausaFim: e.target.value })}
            className="w-full px-2.5 py-2 text-sm font-mono font-bold bg-white border border-indigo-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 text-slate-900"
          />
        </div>
      </div>
      {durLabel && (
        <p className="text-[10px] text-indigo-600 flex items-center gap-1">
          <CalendarClock className="w-3 h-3" />
          <span>
            Duração do intervalo: <strong>{durLabel}</strong> (baseada no horário da batida{' '}
            {baseTime || 'informado'})
          </span>
        </p>
      )}
      <button
        type="button"
        onClick={onConfirm}
        disabled={saving}
        className="w-full px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 shadow-sm transition-transform active:scale-[0.99] disabled:opacity-50"
      >
        <Check className="w-4 h-4" />
        <span>{saving ? 'Preparando intervalo...' : 'Confirmar Intervalo'}</span>
      </button>
    </div>
  )
}

export { timeToMinutes, minutesToHHMM }
