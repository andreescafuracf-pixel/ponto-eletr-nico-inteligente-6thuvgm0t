import React, { useState, useEffect, useMemo } from 'react'
import type { PontoLog, PontoTipo } from '@/types/ponto'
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
  posicionarBatidaNoDia,
  formatarParIntervalo,
  getLabelTipo,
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

  useEffect(() => {
    if (target) {
      setTime(target.currentTime || '')
      setJustificativa(target.existingJustificativa || '')
      setErrorMessage(null)
      setConfirmDeleteMode(false)
      setShowIntervaloPanel(false)
      setIntervalo(null)
      setSavingIntervalo(false)
    }
  }, [target, open])

  const slotsDoDia: BatidaSlot[] = useMemo(() => {
    if (!target) return []
    return [
      { tipo: 'entrada' as PontoTipo, hora: target.entradaTime || '' },
      { tipo: 'pausa_inicio' as PontoTipo, hora: target.pausaInicioTime || '' },
      { tipo: 'pausa_fim' as PontoTipo, hora: target.pausaFimTime || '' },
      { tipo: 'saida' as PontoTipo, hora: target.saidaTime || '' },
    ]
  }, [target])

  // Prévia da posição cronológica do horário digitado, ao vivo (não bloqueia digitação)
  const previsualizacao: ResultadoPrevia = useMemo(() => {
    if (!target || !/^\d{2}:\d{2}$/.test(time.trim())) return null
    const tipoAtual = target.tipo
    const editandoExistente = !!target.existingLog
    const r = posicionarBatidaNoDia({
      slotsDoDia,
      tipoSugerido: tipoAtual,
      horaNova: time.trim(),
      editandoSlotExistente: editandoExistente,
    })
    if (!r.ok) return { ok: false, erro: r.erro }
    const seq = r.sequencia!
    const nova = seq.find((s) => s.situacao !== 'existente')
    return {
      ok: true,
      sequencia: seq,
      resumo: r.resumo!,
      tipoFinal: nova?.tipo,
      tipoMudou: !!nova && nova.tipo !== tipoAtual,
    }
  }, [target, time, slotsDoDia])

  if (!target) return null

  const formattedDate = target.dateStr.split('-').reverse().join('/')
  const meta = getTipoMeta(target.tipo)
  const hasExisting = !!target.existingLog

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

    // ===== ORDEM CRONOLÓGICA REAL (ajuste aprovado) =====
    // O sistema identifica onde o horário cabe no ciclo do dia e grava com o
    // tipo da posição correta — sem exigir que o admin apague batidas para
    // relançar em ordem. Só bloqueia quando o horário não cabe em posição
    // nenhuma (sentido lógico do ciclo).
    const resultado = posicionarBatidaNoDia({
      slotsDoDia,
      tipoSugerido: target.tipo,
      horaNova: trimmedTime,
      editandoSlotExistente: hasExisting,
    })

    if (!resultado.ok) {
      setErrorMessage(
        resultado.erro ||
          'Horário inconsistente com as demais batidas do dia — não coube em nenhuma posição válida do ciclo (Entrada → Saída do Intervalo → Retorno → Saída). Nada foi gravado.',
      )
      return
    }

    const tipoFinal = resultado.sequencia!.find((s) => s.situacao !== 'existente')!.tipo

    setSaving(true)
    try {
      await onSave({
        tipo: target.tipo,
        tipoFinal,
        dateStr: target.dateStr,
        newTime: trimmedTime,
        justificativa: trimmedJustif,
        existingLogId: target.existingLog?.id,
        sequenciaFinal: resultado.sequencia,
        resumoSequencia: resultado.resumo,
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

          {/* Prévia da ordem cronológica (o sistema posiciona pela hora real) */}
          {previsualizacao && previsualizacao.ok && previsualizacao.resumo && (
            <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 text-indigo-900 text-[11px] rounded-xl flex items-start gap-2">
              <ArrowDownUp className="w-4 h-4 text-indigo-500 flex-shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-semibold">Ordem cronológica do dia:</span>{' '}
                <span className="font-mono font-semibold">{previsualizacao.resumo}</span>
                {previsualizacao.tipoMudou && previsualizacao.tipoFinal && (
                  <span className="block mt-0.5">
                    O horário será gravado como{' '}
                    <strong>{getLabelTipo(previsualizacao.tipoFinal)}</strong> para respeitar a
                    sequência do ciclo.
                  </span>
                )}
              </div>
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
}
