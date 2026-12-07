import React, { useState, useEffect, useMemo } from 'react'
import type { PontoLog } from '@/types/ponto'
import type { PontoTipo } from '@/lib/reordenarBatidas'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { getTipoMeta } from '@/lib/pontoCalculo'
import {
  realocarBatidaNoDia,
  CORES_TIPO,
  getLabelTipo,
  CICLO_ORDEM,
  formatarSequenciaCompleta,
  type BatidaSlot,
  type SlotReordenado,
} from '@/lib/reordenarBatidas'
import {
  Clock,
  AlertCircle,
  Trash2,
  Check,
  FileText,
  Calendar,
  Hourglass,
  ArrowDownUp,
  Wand2,
} from 'lucide-react'
import {
  IntervaloRapidoPanel,
  isValidHHMM,
  type IntervaloPainelValue,
} from './IntervaloRapidoPanel'

export interface InlineEditTarget {
  day: number
  dateStr: string // YYYY-MM-DD
  dayOfWeekName: string
  isWeekend: boolean
  tipo: PontoTipo
  tipoLabel: string
  existingLog: PontoLog | null
  currentTime: string // HH:MM or empty
  existingJustificativa?: string
  // Sister logs for the day (to validate chronology against)
  entradaTime?: string | null
  pausaInicioTime?: string | null
  pausaFimTime?: string | null
  saidaTime?: string | null
  // ids dos registros existentes (permitem reclassificação via update)
  entradaLogId?: string | null
  pausaInicioLogId?: string | null
  pausaFimLogId?: string | null
  saidaLogId?: string | null
}

interface InlineEditPontoModalProps {
  open: boolean
  target: InlineEditTarget | null
  funcionarioNome: string
  currentUserEmail: string
  onClose: () => void
  onSave: (params: {
    tipo: PontoTipo
    dateStr: string
    newTime: string
    justificativa: string
    existingLogId?: string
    /** Tipo definido pela ordem cronológica (pode diferir da célula clicada). */
    tipoFinal?: PontoTipo
    /** Sequência final do dia após a reordenação — exibida na dupla confirmação. */
    sequenciaFinal?: SlotReordenado[]
    resumoSequencia?: string
    /**
     * Batidas existentes que mudaram de rótulo pela reclassificação
     * cronológica (situacao === 'reposicionada') — gravadas via update
     * na dupla confirmação, mantendo justificativa, marca Manual (*) e
     * registrado_por.
     */
    relabels?: {
      logId?: string
      hora: string
      tipoAnterior?: PontoTipo
      tipoNovo: PontoTipo
    }[]
  }) => Promise<void>
  onDelete: (existingLogId: string, justificativa: string) => Promise<void>
  onSaveIntervalo?: (params: {
    dateStr: string
    pausaInicio: string
    pausaFim: string
    justificativa: string
  }) => Promise<void>
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((v) => parseInt(v, 10))
  return (h || 0) * 60 + (m || 0)
}

/**
 * Aplica os overrides de rótulo decididos na prévia editável, recalculando
 * situacao/tipoAnterior: uma batida já gravada (logId) cujo rótulo final
 * difere do registrado vira 'reposicionada' (relabel via update na dupla
 * confirmação); se o admin devolve o rótulo original, volta a 'existente'.
 */
function aplicarOverrides(
  sequencia: SlotReordenado[],
  tiposOverride: Record<string, PontoTipo>,
): SlotReordenado[] {
  return sequencia.map((s) => {
    const override = tiposOverride[s.hora]
    if (!override) return s
    if (s.situacao === 'nova' || !s.logId) {
      return { ...s, tipo: override }
    }
    const tipoOriginal = s.tipoAnterior ?? s.tipo
    if (override === tipoOriginal) {
      return { ...s, tipo: override, tipoAnterior: undefined, situacao: 'existente' as const }
    }
    return { ...s, tipo: override, tipoAnterior: tipoOriginal, situacao: 'reposicionada' as const }
  })
}

export function InlineEditPontoModal({
  open,
  target,
  funcionarioNome,
  currentUserEmail,
  onClose,
  onSave,
  onDelete,
  onSaveIntervalo,
}: InlineEditPontoModalProps) {
  const [time, setTime] = useState('')
  const [justificativa, setJustificativa] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [confirmDeleteMode, setConfirmDeleteMode] = useState(false)
  const [showIntervaloPanel, setShowIntervaloPanel] = useState(false)
  const [intervalo, setIntervalo] = useState<IntervaloPainelValue | null>(null)
  const [savingIntervalo, setSavingIntervalo] = useState(false)
  /** Override de rótulo por linha (hora → tipo), decidido na prévia editável. */
  const [tiposOverride, setTiposOverride] = useState<Record<string, PontoTipo>>({})

  useEffect(() => {
    if (target) {
      setTime(target.currentTime || '')
      setJustificativa(target.existingJustificativa || '')
      setErrorMessage(null)
      setConfirmDeleteMode(false)
      setShowIntervaloPanel(false)
      setIntervalo(null)
      setSavingIntervalo(false)
      setTiposOverride({})
    }
  }, [target, open])

  const slotsDoDia: BatidaSlot[] = useMemo(() => {
    if (!target) return []
    return [
      {
        tipo: 'entrada' as PontoTipo,
        hora: target.entradaTime || '',
        logId: target.entradaLogId,
      },
      {
        tipo: 'pausa_inicio' as PontoTipo,
        hora: target.pausaInicioTime || '',
        logId: target.pausaInicioLogId,
      },
      {
        tipo: 'pausa_fim' as PontoTipo,
        hora: target.pausaFimTime || '',
        logId: target.pausaFimLogId,
      },
      {
        tipo: 'saida' as PontoTipo,
        hora: target.saidaTime || '',
        logId: target.saidaLogId,
      },
    ]
  }, [target])

  // Prévia da posição cronológica do horário digitado, ao vivo (não bloqueia digitação).
  // Usa a realocação COM relabel completo do dia: quando o horário cai antes de
  // batidas já existentes (ex.: Entrada 08:00 num dia que o totem gravou
  // "Entrada 11:32 · Saída do Intervalo 16:57"), as batidas existentes são
  // reclassificadas pela ordem — 08:00 Entrada · 11:32 Saída do Intervalo ·
  // 16:57 Retorno do Intervalo — e o admin ainda pode ajustar o rótulo de
  // qualquer linha na prévia antes de gravar.
  const previsualizacao: ResultadoPrevia = useMemo(() => {
    if (!target || !/^\d{2}:\d{2}$/.test(time.trim())) return null
    const tipoAtual = target.tipo
    const editandoExistente = !!target.existingLog
    const r = realocarBatidaNoDia({
      slotsDoDia,
      tipoSugerido: tipoAtual,
      horaNova: time.trim(),
      editandoSlotExistente: editandoExistente,
    })
    if (!r.ok) return { ok: false, erro: r.erro }
    const seq = aplicarOverrides(r.sequencia!, tiposOverride)
    const nova = seq.find((s) => s.situacao === 'nova')
    const reposicionadas = seq.filter((s) => s.situacao === 'reposicionada')
    return {
      ok: true,
      sequencia: seq,
      resumo: r.resumo!,
      tipoFinal: nova?.tipo,
      tipoMudou: !!nova && nova.tipo !== tipoAtual,
      reposicionadas,
    }
  }, [target, time, slotsDoDia, tiposOverride])

  if (!target) return null

  const formattedDate = target.dateStr.split('-').reverse().join('/')
  const meta = getTipoMeta(target.tipo)
  const hasExisting = !!target.existingLog

  // Batidas já gravadas que serão reclassificadas ao salvar (prévia + relabels).
  const relabelPendentes =
    previsualizacao && previsualizacao.ok && previsualizacao.sequencia
      ? previsualizacao.sequencia.filter((s) => s.situacao === 'reposicionada')
      : []

  // ===== Lançar intervalo de 1h (colaborador não bateu o intervalo) =====
  const handleSaveIntervalo = async () => {
    if (!onSaveIntervalo) return
    setErrorMessage(null)

    const trimmedJustif = justificativa.trim()
    const inicio = intervalo?.pausaInicio?.trim() || ''
    const fim = intervalo?.pausaFim?.trim() || ''

    if (!isValidHHMM(inicio) || !isValidHHMM(fim)) {
      setErrorMessage(
        'Informe os dois horários do intervalo no formato HH:MM (ex.: 12:00 e 13:00).',
      )
      return
    }

    if (!trimmedJustif) {
      setErrorMessage(
        'A observação / justificativa é obrigatória para lançar o intervalo (aplicada às duas batidas).',
      )
      return
    }

    if (trimmedJustif.length < 3) {
      setErrorMessage('A justificativa deve conter pelo menos 3 caracteres.')
      return
    }

    // Ordem cronológica dentro do par
    if (timeToMinutes(fim) <= timeToMinutes(inicio)) {
      setErrorMessage(
        'Incoerência cronológica: o Retorno do Intervalo (' +
          fim +
          ') deve ser posterior à Saída do Intervalo (' +
          inicio +
          ').',
      )
      return
    }

    // ===== Posição cronológica do PAR no dia =====
    // O par (pausa_inicio + pausa_fim) é reposicionado como um bloco pela
    // ordem real dos horários do dia — mantendo o sentido lógico:
    // Entrada < Saída do Intervalo < Retorno do Intervalo < Saída.
    const entrada = (target.entradaTime || '').trim()
    const saida = (target.saidaTime || '').trim()

    // Sentido lógico do ciclo, sem depender da célula clicada:
    if (entrada && isValidHHMM(entrada) && timeToMinutes(entrada) >= timeToMinutes(inicio)) {
      setErrorMessage(
        'Incoerência cronológica: a Entrada (' +
          entrada +
          ') deve ser anterior à Saída do Intervalo (' +
          inicio +
          '). Nada foi gravado.',
      )
      return
    }
    if (saida && isValidHHMM(saida) && timeToMinutes(saida) <= timeToMinutes(fim)) {
      setErrorMessage(
        'Incoerência cronológica: o Retorno do Intervalo (' +
          fim +
          ') deve ser anterior à Saída (' +
          saida +
          '). Nada foi gravado.',
      )
      return
    }

    // Bloco do intervalo encaixado entre Entrada e Saída já existentes:
    // sempre gravado como pausa_inicio + pausa_fim, na posição correta do dia.
    setSavingIntervalo(true)
    try {
      await onSaveIntervalo({
        dateStr: target.dateStr,
        pausaInicio: inicio,
        pausaFim: fim,
        justificativa: trimmedJustif,
      })
      onClose()
    } catch (err: any) {
      console.error('Erro ao lançar intervalo de 1h:', err)
      if (err?.message !== 'CANCELADO_PELO_USUARIO') {
        setErrorMessage(
          err.message || 'Falha ao lançar o intervalo. Verifique sua conexão e permissões.',
        )
      }
    } finally {
      // Garante que o botão nunca fica preso em "Salvando..." — em sucesso o modal fecha,
      // em erro o estado volta ao normal e a mensagem é exibida.
      setSavingIntervalo(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    const trimmedTime = time.trim()
    const trimmedJustif = justificativa.trim()

    if (!trimmedTime) {
      setErrorMessage('Informe o horário ou utilize a opção "Remover Batida" para limpar.')
      return
    }

    // Validate HH:MM format
    if (!/^\d{2}:\d{2}$/.test(trimmedTime)) {
      setErrorMessage('Formato de horário inválido. Utilize HH:MM.')
      return
    }

    if (!trimmedJustif) {
      setErrorMessage('A observação / justificativa é obrigatória para qualquer alteração manual.')
      return
    }

    if (trimmedJustif.length < 3) {
      setErrorMessage('A justificativa deve conter pelo menos 3 caracteres.')
      return
    }

    // ===== ORDEM CRONOLÓGICA REAL com RELABEL COMPLETO DO DIA (v0.0.30) =====
    // O sistema posiciona o horário pela hora real e RECLASSIFICA as batidas
    // existentes pela ordem do ciclo (sem apagar nada). Só bloqueia quando a
    // sequência resultante não fecha no sentido lógico — nada é gravado.
    const resultado = realocarBatidaNoDia({
      slotsDoDia,
      tipoSugerido: target.tipo,
      horaNova: trimmedTime,
      editandoSlotExistente: hasExisting,
    })

    if (!resultado.ok || !resultado.sequencia) {
      setErrorMessage(
        resultado.erro ||
          'Horário inconsistente com as demais batidas do dia — não coube em nenhuma posição válida do ciclo (Entrada → Saída do Intervalo → Retorno → Saída). Nada foi gravado.',
      )
      return
    }

    const sequenciaFinal: SlotReordenado[] = aplicarOverrides(resultado.sequencia, tiposOverride)

    const tipoFinal = sequenciaFinal.find((s) => s.situacao === 'nova')!.tipo
    const relabels = sequenciaFinal
      .filter((s) => s.situacao === 'reposicionada' && s.logId)
      .map((s) => ({
        logId: s.logId,
        hora: s.hora,
        tipoAnterior: s.tipoAnterior,
        tipoNovo: s.tipo,
      }))

    setSaving(true)
    try {
      await onSave({
        tipo: target.tipo,
        tipoFinal,
        dateStr: target.dateStr,
        newTime: trimmedTime,
        justificativa: trimmedJustif,
        existingLogId: target.existingLog?.id,
        sequenciaFinal,
        resumoSequencia: formatarSequenciaCompleta(sequenciaFinal),
        relabels,
      })
      onClose()
    } catch (err: any) {
      console.error('Erro ao salvar batida inline:', err)
      if (err?.message !== 'CANCELADO_PELO_USUARIO') {
        setErrorMessage(
          err.message || 'Falha ao salvar horário. Verifique sua conexão e permissões.',
        )
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!target.existingLog) return

    const trimmedJustif = justificativa.trim()
    if (!trimmedJustif) {
      setErrorMessage('A justificativa é obrigatória para remover/limpar esta batida de ponto.')
      return
    }

    // Step 2 double confirmation prompt:
    const confirmed = window.confirm(
      'CONFIRMAÇÃO FINAL: Deseja realmente remover esta batida de ponto? Esta ação ficará registrada na auditoria.',
    )
    if (!confirmed) return

    setIsDeleting(true)
    setErrorMessage(null)
    try {
      await onDelete(target.existingLog.id, trimmedJustif)
      onClose()
    } catch (err: any) {
      console.error('Erro ao excluir batida inline:', err)
      if (err?.message !== 'CANCELADO_PELO_USUARIO') {
        setErrorMessage(err.message || 'Falha ao excluir batida.')
      }
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-[460px] p-0 overflow-hidden bg-white border border-slate-200 shadow-xl rounded-2xl">
        {/* Header styling */}
        <div className="p-5 bg-gradient-to-br from-slate-900 to-slate-800 text-white">
          <DialogHeader className="text-left space-y-1">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-400/20 text-teal-300 border border-teal-400/30">
                <Clock className="w-3 h-3 text-teal-400" />
                {target.tipoLabel}
              </span>
              <span className="text-xs text-slate-400 flex items-center gap-1 font-mono">
                <Calendar className="w-3.5 h-3.5" />
                {formattedDate} ({target.dayOfWeekName})
              </span>
            </div>
            <DialogTitle className="text-base font-bold text-white tracking-tight mt-1">
              {hasExisting ? 'Editar Batida de Ponto' : 'Lançar Novo Horário'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300 line-clamp-1">
              Colaborador: <strong className="text-white">{funcionarioNome}</strong>
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-start gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
              <div className="leading-relaxed">{errorMessage}</div>
            </div>
          )}

          {/* Painel: Lançar intervalo de 1h (só admins, via prop onSaveIntervalo) */}
          {onSaveIntervalo && (
            <div className="no-print">
              {!showIntervaloPanel ? (
                <button
                  type="button"
                  onClick={() => {
                    const base = time.trim() || target.currentTime || ''
                    const [h, m] = base.split(':').map((v) => parseInt(v, 10) || 0)
                    setIntervalo({
                      pausaInicio: base || '12:00',
                      pausaFim: `${String((h + 1) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
                    })
                    setShowIntervaloPanel(true)
                    setErrorMessage(null)
                  }}
                  className="w-full px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition-transform active:scale-[0.99]"
                >
                  <Hourglass className="w-4 h-4" />
                  <span>Lançar intervalo de 1h (não bateu)</span>
                </button>
              ) : (
                <IntervaloRapidoPanel
                  target={target}
                  value={intervalo}
                  saving={savingIntervalo}
                  onConfirm={handleSaveIntervalo}
                  onChange={(v) => {
                    setIntervalo(v)
                    if (!v) setShowIntervaloPanel(false)
                  }}
                />
              )}
            </div>
          )}

          {target.isWeekend && (
            <div className="p-2.5 bg-amber-50/70 border border-amber-200 text-amber-800 text-[11px] rounded-xl flex items-center gap-2">
              <span className="font-semibold">Atenção:</span>
              <span>
                Este dia é fim de semana (Repouso). O lançamento será gravado com a justificativa
                informada.
              </span>
            </div>
          )}

          {/* Time Input */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-teal-600" />
                <span>Horário da Batida *</span>
              </span>
              {hasExisting && (
                <span className="text-[11px] text-slate-400">
                  Atual: <strong className="font-mono text-slate-700">{target.currentTime}</strong>
                </span>
              )}
            </label>
            <input
              type="time"
              value={time}
              onChange={(e) => {
                setTime(e.target.value)
                setErrorMessage(null)
              }}
              className="w-full px-3.5 py-2.5 text-base font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 text-slate-900"
              placeholder="--:--"
              aria-label="Horário da Batida"
              autoFocus
            />
          </div>

          {/* Prévia EDITÁVEL da ordem final do dia (reclassificação cronológica) */}
          {previsualizacao && previsualizacao.ok && previsualizacao.sequencia && (
            <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2">
              <div className="text-[11px] font-semibold text-indigo-900 flex items-center gap-1.5">
                <ArrowDownUp className="w-3.5 h-3.5 text-indigo-500" />
                <span>Ordem final do dia (prévia — gravada ao confirmar):</span>
              </div>
              <ul className="space-y-1" aria-label="Prévia da ordem final do dia">
                {previsualizacao.sequencia.map((s, i) => {
                  const isNova = s.situacao === 'nova'
                  const isReposicionada = s.situacao === 'reposicionada'
                  return (
                    <li
                      key={`${s.hora}-${i}`}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-[11px] ${
                        isNova
                          ? 'bg-white border-indigo-300 shadow-2xs'
                          : isReposicionada
                            ? 'bg-amber-50/60 border-amber-200'
                            : 'bg-white/60 border-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full flex-shrink-0"
                          style={{ backgroundColor: CORES_TIPO[s.tipo] }}
                          aria-hidden="true"
                        />
                        <span className="font-mono font-bold text-slate-900">{s.hora}</span>
                        {isNova ? (
                          <span className="text-[10px] font-bold text-indigo-700 bg-indigo-100 border border-indigo-200 rounded-full px-1.5">
                            nova
                          </span>
                        ) : isReposicionada ? (
                          <span
                            className="text-[10px] font-bold text-amber-700 bg-amber-100 border border-amber-300 rounded-full px-1.5"
                            title={`Antes: ${getLabelTipo(s.tipoAnterior!)}`}
                          >
                            {getLabelTipo(s.tipoAnterior!)} →
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">já registrada</span>
                        )}
                      </span>
                      <label className="flex items-center gap-1 flex-shrink-0">
                        <span className="sr-only" id={`lbl-previa-${s.hora}-${i}`}>
                          Tipo da batida das {s.hora}
                        </span>
                        <select
                          aria-labelledby={`lbl-previa-${s.hora}-${i}`}
                          value={s.tipo}
                          onChange={(e) =>
                            setTiposOverride((prev) => ({
                              ...prev,
                              [s.hora]: e.target.value as PontoTipo,
                            }))
                          }
                          className={`text-[11px] font-semibold rounded-lg border px-1.5 py-0.5 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400/40 ${
                            s.tipo !== s.tipoAnterior && s.tipoAnterior
                              ? 'border-amber-300 text-amber-800'
                              : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          {CICLO_ORDEM.map((t) => (
                            <option key={t} value={t}>
                              {getLabelTipo(t)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </li>
                  )
                })}
              </ul>
              {relabelPendentes.length > 0 && (
                <p className="text-[10px] text-amber-800 leading-relaxed">
                  <Wand2 className="w-3 h-3 inline -mt-0.5" /> {relabelPendentes.length} batida(s)
                  já gravada(s) serão reclassificada(s) — nada é apagado; a justificativa, a marca
                  Manual (*) e o administrador responsável são mantidos.
                </p>
              )}
              {previsualizacao.tipoMudou && previsualizacao.tipoFinal && (
                <p className="text-[11px] text-indigo-900 leading-relaxed">
                  O horário digitado será gravado como{' '}
                  <strong>{getLabelTipo(previsualizacao.tipoFinal)}</strong> para respeitar a
                  sequência do ciclo.
                </p>
              )}
            </div>
          )}

          {/* Justificativa Input */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-teal-600" />
                <span>Observação / Justificativa Obrigatória *</span>
              </span>
              <span className="text-[10px] text-rose-600 font-bold uppercase">Obrigatório</span>
            </label>
            <textarea
              rows={3}
              value={justificativa}
              onChange={(e) => {
                setJustificativa(e.target.value)
                setErrorMessage(null)
              }}
              placeholder="Explique o motivo do ajuste ou criação deste horário (ex: Colaborador esqueceu de registrar; Falha de energia; Ajuste autorizado pelo RH; etc.)"
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 text-slate-900"
              required
            />
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>
                Registrado por:{' '}
                <strong className="font-mono text-slate-600">{currentUserEmail || 'admin'}</strong>
              </span>
              <span>
                Origem: <strong className="text-teal-700">Manual (*)</strong>
              </span>
            </div>
          </div>

          {/* Confirm delete prompt inside modal */}
          {confirmDeleteMode && hasExisting && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl space-y-2 animate-in fade-in">
              <p className="text-xs text-rose-800 font-semibold">
                Deseja realmente remover esta batida e deixá-la em branco?
              </p>
              <p className="text-[11px] text-rose-600">
                A justificativa acima será arquivada no histórico de auditoria.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeleting ? 'Removendo...' : 'Sim, remover batida'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMode(false)}
                  disabled={isDeleting}
                  className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* Action buttons */}
          <DialogFooter className="pt-2 border-t border-slate-100 flex-row sm:justify-between items-center gap-2">
            <div>
              {hasExisting && !confirmDeleteMode && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMode(true)}
                  disabled={saving || isDeleting || savingIntervalo}
                  className="text-xs text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 hover:underline p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remover batida (limpar)</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving || isDeleting || savingIntervalo}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || isDeleting || savingIntervalo}
                className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-sm transition-transform active:scale-95 disabled:opacity-50"
              >
                {saving ? (
                  <span>Salvando...</span>
                ) : savingIntervalo ? (
                  <span>Preparando intervalo...</span>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Salvar Horário</span>
                  </>
                )}
              </button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface ResultadoPrevia {
  ok: boolean
  erro?: string
  sequencia?: SlotReordenado[]
  resumo?: string
  tipoFinal?: PontoTipo
  tipoMudou?: boolean
  reposicionadas?: SlotReordenado[]
}
