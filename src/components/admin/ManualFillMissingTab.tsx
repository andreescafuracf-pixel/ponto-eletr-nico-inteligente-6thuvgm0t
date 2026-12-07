import { useState, useEffect, useCallback } from 'react'
import type { Funcionario, PontoLog, PontoTipo } from '@/types/ponto'
import pb from '@/lib/pocketbase/client'
import { extractTimeHHMM, getTipoMeta, calculateDailyWorkHours } from '@/lib/pontoCalculo'
import { localToUTCISO, getLocalDayUTCRange, getTodayYMD } from '@/lib/dateUtils'
import {
  realocarBatidaNoDia,
  realocarLoteNoDia,
  getLabelTipo,
  type BatidaSlot,
  type SlotReordenado,
} from '@/lib/reordenarBatidas'
import { ArrowDownUp } from 'lucide-react'
import {
  UserCheck,
  CalendarDays,
  Clock,
  AlertCircle,
  CheckCircle2,
  FileText,
  PlusCircle,
  HelpCircle,
  Sparkles,
  RefreshCw,
  Check,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react'

interface ManualFillMissingTabProps {
  funcionarios: Funcionario[]
  currentUserEmail: string
  isAdmin?: boolean
  initialFuncionarioId?: string
  initialDate?: string
  onSuccess: (date: string, funcionarioId: string) => void
}

interface SlotState {
  tipo: PontoTipo
  label: string
  existingLog?: PontoLog
  newTime: string
  justificativa: string
  submitting: boolean
  error?: string | null
  success?: boolean
}

export function ManualFillMissingTab({
  funcionarios,
  currentUserEmail,
  isAdmin = true,
  initialFuncionarioId,
  initialDate,
  onSuccess,
}: ManualFillMissingTabProps) {
  const todayStr = getTodayYMD()

  const [selectedFuncionarioId, setSelectedFuncionarioId] = useState<string>(
    initialFuncionarioId || funcionarios[0]?.id || '',
  )
  const [selectedDate, setSelectedDate] = useState<string>(initialDate || todayStr)

  // Logs found for this day & employee
  const [dayLogs, setDayLogs] = useState<PontoLog[]>([])
  const [loadingLogs, setLoadingLogs] = useState(false)
  const [generalError, setGeneralError] = useState<string | null>(null)
  const [generalSuccess, setGeneralSuccess] = useState<string | null>(null)

  // Single common justification for filling multiple slots quickly
  const [batchJustificativa, setBatchJustificativa] = useState<string>('')

  // Slot states
  const [slots, setSlots] = useState<
    Record<PontoTipo, { time: string; justificativa: string; error?: string }>
  >({
    entrada: { time: '', justificativa: '' },
    pausa_inicio: { time: '', justificativa: '' },
    pausa_fim: { time: '', justificativa: '' },
    saida: { time: '', justificativa: '' },
  })
  const [savingSlot, setSavingSlot] = useState<PontoTipo | 'all' | null>(null)

  // Fetch logs for the selected employee & day
  const fetchDayLogs = useCallback(async () => {
    if (!selectedFuncionarioId || !selectedDate) {
      setDayLogs([])
      return
    }

    setLoadingLogs(true)
    setGeneralError(null)

    try {
      const { start, end } = getLocalDayUTCRange(selectedDate)

      const res = await pb.collection('ponto_logs').getFullList<PontoLog>({
        filter: `funcionario_id = "${selectedFuncionarioId}" && data_hora_servidor >= "${start}" && data_hora_servidor <= "${end}"`,
        sort: 'data_hora_servidor',
        requestKey: null,
      })
      setDayLogs(res)
    } catch (err: any) {
      console.warn('Erro ao carregar batidas do dia selecionado:', err)
      setDayLogs([])
      setGeneralError('Não foi possível carregar as batidas existentes para este dia.')
    } finally {
      setLoadingLogs(false)
    }
  }, [selectedFuncionarioId, selectedDate])

  useEffect(() => {
    fetchDayLogs()
  }, [fetchDayLogs])

  // Map existing logs to the 4 standard slots
  // Note: if multiple logs have the same tipo, find the first or most representative
  const existingByTipo = {
    entrada: dayLogs.find((l) => l.tipo === 'entrada'),
    pausa_inicio: dayLogs.find((l) => l.tipo === 'pausa_inicio'),
    pausa_fim: dayLogs.find((l) => l.tipo === 'pausa_fim'),
    saida: dayLogs.find((l) => l.tipo === 'saida'),
  }

  // Calculate day summary
  const daySummary = calculateDailyWorkHours(dayLogs)

  // Identify missing slots
  const missingTypes: PontoTipo[] = (
    ['entrada', 'pausa_inicio', 'pausa_fim', 'saida'] as PontoTipo[]
  ).filter((tipo) => !existingByTipo[tipo])

  const toMinutes = (hhmm: string): number => {
    const [h, m] = hhmm.split(':').map((v) => parseInt(v, 10))
    return (h || 0) * 60 + (m || 0)
  }

  // Estado do dia para a cronologia: batidas existentes (com logId, para o
  // relabel via update) + horários digitados nos slots em branco.
  const buildSlotsDoDia = (): BatidaSlot[] =>
    (['entrada', 'pausa_inicio', 'pausa_fim', 'saida'] as PontoTipo[]).map((t) => ({
      tipo: t,
      hora: existingByTipo[t]
        ? extractTimeHHMM(existingByTipo[t]!.data_hora_servidor)
        : slots[t].time.trim(),
      logId: existingByTipo[t]?.id,
    }))

  // Validation helper across existing + newly typed times.
  // Ordem cronológica real COM RELABEL: o horário entra na posição correta e
  // as batidas existentes que mudam de posição são reclassificadas (update).
  // Erro apenas quando não cabe em posição nenhuma — nada é gravado nesse caso.
  const validateChronology = (
    targetTipo: PontoTipo,
    newTimeStr: string,
  ): {
    valid: boolean
    error?: string
    tipoFinal?: PontoTipo
    relabels?: { logId?: string; hora: string; tipoAnterior?: PontoTipo; tipoNovo: PontoTipo }[]
    resumo?: string
  } => {
    const resultado = realocarBatidaNoDia({
      slotsDoDia: buildSlotsDoDia(),
      tipoSugerido: targetTipo,
      horaNova: newTimeStr,
      // Se o slot alvo já tem log existente, este lançamento é uma correção
      // dele (mesma situação do espelho inline).
      editandoSlotExistente: !!existingByTipo[targetTipo],
    })
    if (!resultado.ok) {
      return { valid: false, error: resultado.erro }
    }
    const nova = resultado.sequencia!.find((s) => s.situacao === 'nova')
    const relabels = resultado
      .sequencia!.filter((s) => s.situacao === 'reposicionada' && s.logId)
      .map((s) => ({
        logId: s.logId,
        hora: s.hora,
        tipoAnterior: s.tipoAnterior,
        tipoNovo: s.tipo,
      }))
    return { valid: true, tipoFinal: nova?.tipo, relabels, resumo: resultado.resumo }
  }

  // Grava as reclassificações (update mantendo justificativa, marca Manual e
  // auditoria) — chamado antes de criar as batidas novas.
  const aplicarRelabels = async (
    relabels: { logId?: string; hora: string; tipoAnterior?: PontoTipo; tipoNovo: PontoTipo }[],
    adminEmail: string,
  ) => {
    for (const relabel of relabels) {
      if (!relabel.logId) continue
      await pb.collection('ponto_logs').update<PontoLog>(relabel.logId, {
        tipo: relabel.tipoNovo,
        tipo_entrada: 'Manual',
        origem_registro: 'manual',
        registrado_por: adminEmail,
      })
    }
  }

  const formatarReclassificacoes = (
    relabels: { hora: string; tipoAnterior?: PontoTipo; tipoNovo: PontoTipo }[],
  ): string =>
    relabels
      .map((r) => `${r.hora}: ${getLabelTipo(r.tipoAnterior!)} → ${getLabelTipo(r.tipoNovo)}`)
      .join(' · ')

  // Handle saving a single missing slot WITH DOUBLE CONFIRMATION FOR ADMIN
  const handleSaveSingleSlot = async (tipo: PontoTipo) => {
    setGeneralError(null)
    setGeneralSuccess(null)

    if (!isAdmin) {
      setGeneralError('Apenas administradores podem lançar batidas de ponto manuais.')
      return
    }

    const timeVal = slots[tipo].time.trim()
    const justVal = slots[tipo].justificativa.trim() || batchJustificativa.trim()

    if (!timeVal) {
      setSlots((prev) => ({
        ...prev,
        [tipo]: { ...prev[tipo], error: 'Informe o horário para este lançamento.' },
      }))
      return
    }

    if (!justVal) {
      setSlots((prev) => ({
        ...prev,
        [tipo]: {
          ...prev[tipo],
          error: 'Justificativa obrigatória para registrar batida em branco.',
        },
      }))
      return
    }

    // Validate chronology (ordem cronológica real COM relabel — o tipo final
    // pode diferir do campo onde o admin digitou o horário, e batidas
    // existentes podem ser reclassificadas)
    const check = validateChronology(tipo, timeVal)
    if (!check.valid) {
      setSlots((prev) => ({
        ...prev,
        [tipo]: { ...prev[tipo], error: check.error },
      }))
      return
    }
    const tipoGravado = check.tipoFinal || tipo
    const relabels = check.relabels || []

    // Step 2 double confirmation for single slot
    const meta = getTipoMeta(tipoGravado)
    const confirmed = window.confirm(
      `Confirmar gravação do horário de ${meta.label} (${timeVal}) no dia ${selectedDate.split('-').reverse().join('/')}?` +
        (relabels.length
          ? `\n\nReclassificação pela ordem cronológica (nada é apagado): ${formatarReclassificacoes(relabels)}`
          : '') +
        `\n\nEsta ação ficará registrada na auditoria.`,
    )
    if (!confirmed) {
      return
    }

    setSavingSlot(tipo)
    const adminEmail = currentUserEmail || 'admin'
    const utcDateTime = localToUTCISO(selectedDate, timeVal)
    const localId = `manual-missing-${selectedFuncionarioId}-${selectedDate}-${tipoGravado}-${Date.now()}`

    try {
      await aplicarRelabels(relabels, adminEmail)

      await pb.collection('ponto_logs').create({
        funcionario_id: selectedFuncionarioId,
        data_hora_servidor: utcDateTime,
        data_hora_cliente: utcDateTime,
        tipo_entrada: 'Manual',
        tipo: tipoGravado,
        dispositivo_origem: 'painel-admin-completar-branco',
        geolocalizacao: 'Lançamento Manual Admin (Completar Horários)',
        sincronizado: true,
        local_id: localId,
        origem_registro: 'manual',
        justificativa: justVal,
        registrado_por: adminEmail,
      })

      // Clear this slot state
      setSlots((prev) => ({
        ...prev,
        [tipo]: { time: '', justificativa: '', error: undefined },
      }))
      const metaGravado = getTipoMeta(tipoGravado)
      setGeneralSuccess(
        tipoGravado !== tipo
          ? `Horário ${timeVal} lançado como ${metaGravado.label} (ordem cronológica do dia).`
          : `Horário de ${metaGravado.label} (${timeVal}) lançado com sucesso!`,
      )
      await fetchDayLogs()
      onSuccess(selectedDate, selectedFuncionarioId)
    } catch (err: any) {
      console.error('Erro ao salvar horário faltante:', err)
      setSlots((prev) => ({
        ...prev,
        [tipo]: { ...prev[tipo], error: err.message || 'Falha ao registrar batida manual.' },
      }))
    } finally {
      setSavingSlot(null)
    }
  }

  // Handle saving ALL filled missing slots at once WITH DOUBLE CONFIRMATION FOR ADMIN
  const handleSaveAllFilledSlots = async () => {
    setGeneralError(null)
    setGeneralSuccess(null)

    if (!isAdmin) {
      setGeneralError('Apenas administradores podem lançar batidas de ponto manuais.')
      return
    }

    // Gather filled missing slots — a ordem cronológica do LOTE é calculada
    // em uma passada única (todos os horários digitados + existentes), então
    // cada batida recebe o tipo da posição correta do ciclo.
    const digitados: { tipo: PontoTipo; hora: string; justificativa: string }[] = []

    for (const tipo of missingTypes) {
      const timeVal = slots[tipo].time.trim()
      const justVal = slots[tipo].justificativa.trim() || batchJustificativa.trim()
      if (timeVal) {
        if (!justVal) {
          setGeneralError(
            `A justificativa é obrigatória para salvar o horário de ${getTipoMeta(tipo).label}.`,
          )
          return
        }
        digitados.push({ tipo, hora: timeVal, justificativa: justVal })
      }
    }

    if (digitados.length === 0) {
      setGeneralError('Preencha ao menos um dos horários em branco antes de salvar todos.')
      return
    }

    // Posiciona o LOTE inteiro numa passada única (realocarLoteNoDia): batidas
    // existentes + todos os horários digitados, reclassificando as existentes
    // que mudam de posição (ex.: 11:32 Entrada → Saída do Intervalo).
    let toSave: { tipo: PontoTipo; hora: string; justificativa: string }[] = []
    let relabelsLote: {
      logId?: string
      hora: string
      tipoAnterior?: PontoTipo
      tipoNovo: PontoTipo
    }[] = []
    let reordenouLote = false
    try {
      const resultado = realocarLoteNoDia({
        slotsDoDia: buildSlotsDoDia(),
        novos: digitados.map((d) => ({ tipoSugerido: d.tipo, hora: d.hora })),
      })
      if (!resultado.ok) {
        throw new Error(resultado.erro || 'Erro de cronologia.')
      }
      for (const s of resultado.sequencia!) {
        if (s.situacao === 'nova') {
          toSave.push({
            tipo: s.tipo,
            hora: s.hora,
            justificativa: digitados.find((d) => d.hora === s.hora)?.justificativa || '',
          })
          if (s.tipo !== digitados.find((d) => d.hora === s.hora)?.tipo) reordenouLote = true
        } else if (s.situacao === 'reposicionada' && s.logId) {
          relabelsLote.push({
            logId: s.logId,
            hora: s.hora,
            tipoAnterior: s.tipoAnterior,
            tipoNovo: s.tipo,
          })
        }
      }
    } catch (err: any) {
      setGeneralError(err.message || 'Erro de cronologia — nada foi gravado.')
      return
    }

    if (toSave.length === 0) {
      setGeneralError('Preencha ao menos um dos horários em branco antes de salvar todos.')
      return
    }

    // Step 2 double confirmation prompt (mostra a ordem cronológica final):
    const resumoLote = toSave
      .map((item) => `${getTipoMeta(item.tipo).label} ${item.hora}`)
      .join(' · ')
    const confirmed = window.confirm(
      `Confirmar lançamento de ${toSave.length} horário(s) no dia ${selectedDate.split('-').reverse().join('/')}?` +
        `\n\nOrdem cronológica do dia: ${resumoLote}` +
        (reordenouLote
          ? '\n\nOs horários foram reordenados automaticamente para a posição correta do ciclo.'
          : '') +
        (relabelsLote.length
          ? `\n\nReclassificação de batidas existentes (nada é apagado): ${formatarReclassificacoes(relabelsLote)}`
          : '') +
        `\n\nEsta ação ficará registrada na auditoria.`,
    )
    if (!confirmed) {
      return
    }

    setSavingSlot('all')
    const adminEmail = currentUserEmail || 'admin'

    try {
      await aplicarRelabels(relabelsLote, adminEmail)
      for (const item of toSave) {
        const utcDateTime = localToUTCISO(selectedDate, item.hora)
        const localId = `manual-missing-batch-${selectedFuncionarioId}-${selectedDate}-${item.tipo}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`

        await pb.collection('ponto_logs').create({
          funcionario_id: selectedFuncionarioId,
          data_hora_servidor: utcDateTime,
          data_hora_cliente: utcDateTime,
          tipo_entrada: 'Manual',
          tipo: item.tipo,
          dispositivo_origem: 'painel-admin-completar-branco',
          geolocalizacao: 'Lançamento Manual Admin (Completar Horários)',
          sincronizado: true,
          local_id: localId,
          origem_registro: 'manual',
          justificativa: item.justificativa,
          registrado_por: adminEmail,
        })
      }

      // Reset slots
      setSlots({
        entrada: { time: '', justificativa: '' },
        pausa_inicio: { time: '', justificativa: '' },
        pausa_fim: { time: '', justificativa: '' },
        saida: { time: '', justificativa: '' },
      })
      setGeneralSuccess(
        `${toSave.length} horário(s) faltante(s) lançado(s) com sucesso na ordem cronológica do dia!`,
      )
      await fetchDayLogs()
      onSuccess(selectedDate, selectedFuncionarioId)
    } catch (err: any) {
      console.error('Erro ao salvar horários faltantes:', err)
      setGeneralError(err.message || 'Erro ao registrar lote de batidas em branco.')
    } finally {
      setSavingSlot(null)
    }
  }

  const selectedFuncionario = funcionarios.find((f) => f.id === selectedFuncionarioId)

  const slotDefinitions: {
    tipo: PontoTipo
    stepNum: number
    title: string
    hint: string
    colorClasses: {
      badge: string
      border: string
      bg: string
      text: string
    }
  }[] = [
    {
      tipo: 'entrada',
      stepNum: 1,
      title: 'Entrada',
      hint: 'Início do expediente matutino ou de abertura do dia',
      colorClasses: {
        badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        border: 'border-emerald-200',
        bg: 'bg-emerald-50/40',
        text: 'text-emerald-800',
      },
    },
    {
      tipo: 'pausa_inicio',
      stepNum: 2,
      title: 'Saída para Intervalo',
      hint: 'Saída para almoço ou intervalo regulamentar',
      colorClasses: {
        badge: 'bg-amber-100 text-amber-800 border-amber-300',
        border: 'border-amber-200',
        bg: 'bg-amber-50/40',
        text: 'text-amber-800',
      },
    },
    {
      tipo: 'pausa_fim',
      stepNum: 3,
      title: 'Retorno do Intervalo',
      hint: 'Fim do almoço e reinício das atividades da tarde',
      colorClasses: {
        badge: 'bg-blue-100 text-blue-800 border-blue-300',
        border: 'border-blue-200',
        bg: 'bg-blue-50/40',
        text: 'text-blue-800',
      },
    },
    {
      tipo: 'saida',
      stepNum: 4,
      title: 'Saída (Encerramento)',
      hint: 'Fim do expediente diário do colaborador',
      colorClasses: {
        badge: 'bg-rose-100 text-rose-800 border-rose-300',
        border: 'border-rose-200',
        bg: 'bg-rose-50/40',
        text: 'text-rose-800',
      },
    },
  ]

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6">
      {!isAdmin && (
        <div className="p-3.5 bg-slate-100 border border-slate-300 text-slate-800 rounded-xl flex items-center gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-slate-600 flex-shrink-0" />
          <span>
            <strong>Acesso restrito:</strong> Apenas administradores podem preencher horários em
            branco. O formulário está em modo somente leitura.
          </span>
        </div>
      )}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-teal-50 text-teal-700">
              <Clock className="w-5 h-5" />
            </span>
            <h3 className="text-base font-bold text-slate-900">
              Aba 2 — Completar Horários em Branco
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Selecione o colaborador e o dia: o sistema analisa os registros existentes e indica
            quais batidas do ciclo estão em branco para você lançar manualmente.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchDayLogs}
          disabled={loadingLogs}
          className="self-start sm:self-auto px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
          <span>Recarregar registros do dia</span>
        </button>
      </div>

      {/* Selectors: Employee & Date */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50/60 p-4 rounded-2xl border border-slate-200">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-teal-600" />
            <span>Colaborador *</span>
          </label>
          <select
            value={selectedFuncionarioId}
            onChange={(e) => setSelectedFuncionarioId(e.target.value)}
            className="w-full px-3.5 py-2.5 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/30 font-medium"
          >
            {funcionarios.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome} — Matrícula: {f.matricula} {f.setor ? `(${f.setor})` : ''}
              </option>
            ))}
          </select>
          {selectedFuncionario && (
            <span className="text-[11px] text-slate-500 mt-1 block">
              {selectedFuncionario.cargo || 'Cargo não informado'} • Setor:{' '}
              {selectedFuncionario.setor || 'Geral'}
            </span>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-teal-600" />
            <span>Dia a Analisar *</span>
          </label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-full px-3.5 py-2.5 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/30 font-medium"
          />
          <span className="text-[11px] text-slate-500 mt-1 block">
            Mostrando jornada de {selectedDate.split('-').reverse().join('/')}
          </span>
        </div>
      </div>

      {/* Daily Diagnostic summary card */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-600" />
            <span className="text-xs font-bold text-slate-800">
              Diagnóstico do Dia ({selectedDate.split('-').reverse().join('/')})
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="text-slate-500">
              Batidas registradas: <strong className="text-slate-900">{dayLogs.length}</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-slate-500">
              Em branco:{' '}
              <strong className={missingTypes.length > 0 ? 'text-amber-600' : 'text-emerald-600'}>
                {missingTypes.length}
              </strong>
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-slate-500">
              Trabalhado:{' '}
              <strong className="text-emerald-600">{daySummary.totalWorkedFormatted}h</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-slate-500">
              Pausas: <strong>{daySummary.totalPauseFormatted}h</strong>
            </span>
          </div>
        </div>

        {missingTypes.length === 0 ? (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>
              Todos os 4 horários padrão (Entrada, Intervalo e Saída) já estão devidamente
              preenchidos neste dia. Caso precise alterar algum horário existente, utilize a tabela
              de histórico abaixo.
            </span>
          </div>
        ) : (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2">
            <HelpCircle className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold block">Horários em branco identificados:</span>
              <span>
                Faltam {missingTypes.length} batida(s) no ciclo deste dia:{' '}
                <strong>{missingTypes.map((t) => getTipoMeta(t).label).join(', ')}</strong>. Você
                pode preenchê-las individualmente ou em conjunto abaixo.
              </span>
            </div>
          </div>
        )}
      </div>

      {generalError && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
          <span>{generalError}</span>
        </div>
      )}

      {generalSuccess && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span className="font-medium">{generalSuccess}</span>
        </div>
      )}

      {/* Batch justification helper */}
      {missingTypes.length > 0 && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-teal-600" />
              <span>Justificativa Padrão para os Horários em Branco</span>
            </label>
            <span className="text-[11px] text-slate-400">
              Aplicada automaticamente em todos os horários que você lançar
            </span>
          </div>
          <input
            type="text"
            value={batchJustificativa}
            onChange={(e) => setBatchJustificativa(e.target.value)}
            placeholder="Ex: Esqueceu de registrar saída para intervalo; Correção de ponto autorizada pelo RH; etc."
            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </div>
      )}

      {/* Grid of 4 slots: filled vs missing */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {slotDefinitions.map((slot) => {
          const existing = existingByTipo[slot.tipo]
          const isMissing = !existing
          const slotState = slots[slot.tipo]
          const isSaving = savingSlot === slot.tipo || savingSlot === 'all'

          const existingTime = existing ? extractTimeHHMM(existing.data_hora_servidor) : null
          const existingOrigem =
            existing?.origem_registro === 'manual' ? 'Manual' : `Auto (${existing?.tipo_entrada})`

          return (
            <div
              key={slot.tipo}
              className={`rounded-2xl border p-4 space-y-3 transition-all ${
                isMissing
                  ? 'border-amber-300 bg-amber-50/20 shadow-2xs'
                  : 'border-slate-200 bg-slate-50/40 opacity-90'
              }`}
            >
              {/* Slot Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      isMissing ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {slot.stepNum}
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">{slot.title}</h4>
                    <span className="text-[10px] text-slate-400 font-mono block">
                      tipo: {slot.tipo}
                    </span>
                  </div>
                </div>

                {isMissing ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    Em branco
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 flex items-center gap-1">
                    <Check className="w-3 h-3 text-emerald-700" />
                    Registrado
                  </span>
                )}
              </div>

              {/* Body: Existing vs Missing Form */}
              {!isMissing ? (
                <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Horário registrado:</span>
                    <span className="font-mono font-bold text-slate-900 text-sm">
                      {existingTime || '--:--'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Origem: {existingOrigem}</span>
                    <span>Por: {existing?.registrado_por || 'Sistema'}</span>
                  </div>
                  {existing?.justificativa && (
                    <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-600 italic">
                      &quot;{existing.justificativa}&quot;
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white p-3.5 rounded-xl border border-amber-200 space-y-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Lançar Horário Faltante *
                    </label>
                    <input
                      type="time"
                      value={slotState.time}
                      onChange={(e) =>
                        setSlots((prev) => ({
                          ...prev,
                          [slot.tipo]: {
                            ...prev[slot.tipo],
                            time: e.target.value,
                            error: undefined,
                          },
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono font-bold bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      placeholder="--:--"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Justificativa *
                    </label>
                    <input
                      type="text"
                      value={slotState.justificativa}
                      onChange={(e) =>
                        setSlots((prev) => ({
                          ...prev,
                          [slot.tipo]: {
                            ...prev[slot.tipo],
                            justificativa: e.target.value,
                            error: undefined,
                          },
                        }))
                      }
                      placeholder={
                        batchJustificativa
                          ? `Usando padrão: "${batchJustificativa.slice(0, 30)}..."`
                          : 'Ex: Esqueceu de bater ao sair...'
                      }
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none"
                    />
                  </div>
                  {slotState.error && (
                    <div className="p-2 bg-rose-50 border border-rose-200 text-rose-800 text-[11px] rounded-lg flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{slotState.error}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSaveSingleSlot(slot.tipo)}
                    disabled={isSaving || !isAdmin}
                    className="w-full py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 shadow-2xs transition-transform active:scale-95 disabled:opacity-50"
                  >
                    {isSaving ? (
                      <span>Salvando...</span>
                    ) : !isAdmin ? (
                      <span>Apenas Admin</span>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Salvar {slot.title}</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Bottom Batch Save Action */}
      {missingTypes.length > 1 && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            <span className="font-semibold block text-slate-800">
              Lançar múltiplos horários de uma vez
            </span>
            <span>
              Preencha os campos dos horários em branco acima e clique para validar a cronologia e
              salvar todas as batidas simultaneamente.
            </span>
          </div>
          <button
            type="button"
            onClick={handleSaveAllFilledSlots}
            disabled={savingSlot !== null || missingTypes.length === 0 || !isAdmin}
            className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 shadow-sm transition-transform active:scale-95 disabled:opacity-50"
          >
            {savingSlot === 'all' ? (
              <span>Salvando todos os horários...</span>
            ) : !isAdmin ? (
              <span>Apenas Administradores Podem Salvar</span>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Salvar Todos os Horários Preenchidos (Confirmação)</span>
              </>
            )}
          </button>{' '}
        </div>
      )}
    </div>
  )
}
