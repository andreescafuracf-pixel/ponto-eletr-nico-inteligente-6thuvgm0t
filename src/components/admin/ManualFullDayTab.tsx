import { useState, useEffect } from 'react'
import type { Funcionario, PontoLog, PontoTipo } from '@/types/ponto'
import pb from '@/lib/pocketbase/client'
import { localToUTCISO, getTodayYMD, getLocalDayUTCRange, extractTimeHHMM } from '@/lib/dateUtils'
import {
  realocarLoteNoDia,
  getLabelTipo,
  formatarSequenciaCompleta,
  type BatidaSlot,
} from '@/lib/reordenarBatidas'
import { ArrowDownUp } from 'lucide-react'
import {
  CalendarDays,
  Clock,
  UserCheck,
  AlertCircle,
  CheckCircle2,
  FileText,
  Sparkles,
  ArrowRight,
  Info,
} from 'lucide-react'

interface ManualFullDayTabProps {
  funcionarios: Funcionario[]
  currentUserEmail: string
  isAdmin?: boolean
  onSuccess: (date: string, funcionarioId: string) => void
}

interface FullDayFormState {
  funcionarioId: string
  data: string
  entrada: string
  pausaInicio: string
  pausaFim: string
  saida: string
  justificativa: string
}

export function ManualFullDayTab({
  funcionarios,
  currentUserEmail,
  isAdmin = true,
  onSuccess,
}: ManualFullDayTabProps) {
  const todayStr = getTodayYMD()

  const [form, setForm] = useState<FullDayFormState>({
    funcionarioId: funcionarios[0]?.id || '',
    data: todayStr,
    entrada: '08:00',
    pausaInicio: '12:00',
    pausaFim: '13:00',
    saida: '17:00',
    justificativa: '',
  })

  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [confirmStep, setConfirmStep] = useState(false)
  const [validationCache, setValidationCache] = useState<{
    itemsToCreate: { tipo: PontoTipo; hora: string }[]
    relabels: { logId?: string; hora: string; tipoAnterior?: PontoTipo; tipoNovo: PontoTipo }[]
  } | null>(null)
  const [reordenouAviso, setReordenouAviso] = useState<string | null>(null)
  // Batidas já gravadas do dia selecionado (totem ou manual) — entram na
  // realocação cronológica e podem ser reclassificadas (update) ao salvar.
  const [dayLogs, setDayLogs] = useState<PontoLog[]>([])

  useEffect(() => {
    let cancelado = false
    const carregar = async () => {
      if (!form.funcionarioId || !form.data) {
        setDayLogs([])
        return
      }
      try {
        const { start, end } = getLocalDayUTCRange(form.data)
        const res = await pb.collection('ponto_logs').getFullList<PontoLog>({
          filter: `funcionario_id = "${form.funcionarioId}" && data_hora_servidor >= "${start}" && data_hora_servidor <= "${end}"`,
          sort: 'data_hora_servidor',
          requestKey: null,
        })
        if (!cancelado) setDayLogs(res)
      } catch {
        if (!cancelado) setDayLogs([])
      }
    }
    carregar()
    return () => {
      cancelado = true
    }
  }, [form.funcionarioId, form.data])

  const existingByTipo = {
    entrada: dayLogs.find((l) => l.tipo === 'entrada'),
    pausa_inicio: dayLogs.find((l) => l.tipo === 'pausa_inicio'),
    pausa_fim: dayLogs.find((l) => l.tipo === 'pausa_fim'),
    saida: dayLogs.find((l) => l.tipo === 'saida'),
  }

  // Estado real do dia (existentes com logId, para relabel via update).
  const buildSlotsDoDia = (): BatidaSlot[] =>
    (['entrada', 'pausa_inicio', 'pausa_fim', 'saida'] as PontoTipo[]).map((t) => ({
      tipo: t,
      hora: existingByTipo[t] ? extractTimeHHMM(existingByTipo[t]!.data_hora_servidor) : '',
      logId: existingByTipo[t]?.id,
    }))
  // Quick preset helper
  const applyPreset = (preset: 'padrao8h' | 'manha' | 'limpar') => {
    setErrorMessage(null)
    setSuccessMessage(null)
    if (preset === 'padrao8h') {
      setForm((prev) => ({
        ...prev,
        entrada: '08:00',
        pausaInicio: '12:00',
        pausaFim: '13:00',
        saida: '17:00',
      }))
    } else if (preset === 'manha') {
      setForm((prev) => ({
        ...prev,
        entrada: '08:00',
        pausaInicio: '',
        pausaFim: '',
        saida: '12:00',
      }))
    } else {
      setForm((prev) => ({
        ...prev,
        entrada: '',
        pausaInicio: '',
        pausaFim: '',
        saida: '',
      }))
    }
  }

  const validateTimes = (): {
    valid: boolean
    error?: string
    itemsToCreate?: { tipo: PontoTipo; hora: string }[]
    relabels?: { logId?: string; hora: string; tipoAnterior?: PontoTipo; tipoNovo: PontoTipo }[]
    reordenou?: boolean
    resumoFinal?: string
  } => {
    const rawItems: { tipo: PontoTipo; hora: string; label: string }[] = []

    if (form.entrada.trim()) {
      rawItems.push({ tipo: 'entrada', hora: form.entrada.trim(), label: 'Entrada' })
    }
    if (form.pausaInicio.trim()) {
      rawItems.push({
        tipo: 'pausa_inicio',
        hora: form.pausaInicio.trim(),
        label: 'Saída para Intervalo',
      })
    }
    if (form.pausaFim.trim()) {
      rawItems.push({
        tipo: 'pausa_fim',
        hora: form.pausaFim.trim(),
        label: 'Retorno do Intervalo',
      })
    }
    if (form.saida.trim()) {
      rawItems.push({ tipo: 'saida', hora: form.saida.trim(), label: 'Saída (Encerramento)' })
    }

    if (rawItems.length === 0) {
      return { valid: false, error: 'Preencha pelo menos um horário para lançar o ponto.' }
    }

    // Regra de completude do par do intervalo (mantida):
    if (form.pausaInicio.trim() && !form.pausaFim.trim() && form.saida.trim()) {
      return {
        valid: false,
        error:
          'Você informou a saída para intervalo, mas não informou o retorno do intervalo antes da saída final.',
      }
    }
    if (!form.pausaInicio.trim() && form.pausaFim.trim()) {
      return {
        valid: false,
        error: 'Você informou o retorno do intervalo sem informar a saída para o intervalo.',
      }
    }

    // ===== ORDEM CRONOLÓGICA REAL (ajuste aprovado) =====
    // O lote digitado + as batidas já gravadas do dia são ordenados juntos e
    // cada posição cronológica recebe o rótulo do ciclo. Batidas existentes
    // que mudam de rótulo (ex.: totem gravou "Entrada 11:32" e a entrada
    // verdadeira é 08:00) são reclassificadas via update ao salvar.
    const resultado = realocarLoteNoDia({
      slotsDoDia: buildSlotsDoDia(),
      novos: rawItems.map((r) => ({ tipoSugerido: r.tipo, hora: r.hora })),
    })
    if (!resultado.ok || !resultado.sequencia) {
      return { valid: false, error: resultado.erro }
    }

    const itemsToCreate: { tipo: PontoTipo; hora: string }[] = []
    const relabels: {
      logId?: string
      hora: string
      tipoAnterior?: PontoTipo
      tipoNovo: PontoTipo
    }[] = []
    for (const s of resultado.sequencia) {
      if (s.situacao === 'nova') {
        itemsToCreate.push({ tipo: s.tipo, hora: s.hora })
      } else if (s.situacao === 'reposicionada' && s.logId) {
        relabels.push({
          logId: s.logId,
          hora: s.hora,
          tipoAnterior: s.tipoAnterior,
          tipoNovo: s.tipo,
        })
      }
    }
    // Reordenação: o tipo gravado em cada hora difere do campo onde foi digitado
    // (ou um tipo novo apareceu porque o campo estava em branco).
    const reordenou = resultado.sequencia.some((s) =>
      s.situacao === 'nova'
        ? rawItems.find((r) => r.hora === s.hora)?.tipo !== s.tipo
        : s.situacao === 'reposicionada',
    )
    return {
      valid: true,
      itemsToCreate,
      relabels,
      reordenou,
      resumoFinal: formatarSequenciaCompleta(resultado.sequencia),
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setSuccessMessage(null)

    if (!isAdmin) {
      setErrorMessage('Apenas administradores podem realizar lançamentos manuais de ponto.')
      return
    }

    if (!form.funcionarioId) {
      setErrorMessage('Selecione o colaborador.')
      return
    }
    if (!form.data) {
      setErrorMessage('Selecione o dia do ponto.')
      return
    }
    if (!form.justificativa.trim()) {
      setErrorMessage('A justificativa é obrigatória para qualquer lançamento manual de ponto.')
      return
    }

    const validation = validateTimes()
    if (!validation.valid || !validation.itemsToCreate) {
      setErrorMessage(validation.error || 'Erro na validação de horários.')
      return
    }

    // Sequência efetiva que será gravada (já na ordem cronológica), com as
    // reclassificações de batidas existentes do dia.
    const sequenciaFinal = {
      itemsToCreate: validation.itemsToCreate,
      relabels: validation.relabels || [],
    }

    // Step 1: Open double confirmation dialog if not confirmed yet
    if (!confirmStep) {
      setValidationCache(sequenciaFinal)
      setReordenouAviso(
        validation.reordenou
          ? `Ajuste automático aplicado — os horários serão gravados na ordem cronológica: ${validation.resumoFinal}.` +
              (validation.relabels?.length
                ? ` Batidas existentes reclassificadas (nada é apagado): ${validation.relabels
                    .map(
                      (r) =>
                        `${r.hora}: ${getLabelTipo(r.tipoAnterior!)} → ${getLabelTipo(r.tipoNovo)}`,
                    )
                    .join(' · ')}.`
                : '')
          : null,
      )
      setConfirmStep(true)
      return
    }

    setSubmitting(true)
    const adminEmail = currentUserEmail || 'admin'
    const itemsToSave = validationCache?.itemsToCreate || validation.itemsToCreate
    const relabelsToApply = validationCache?.relabels || []

    try {
      // Reclassifica as batidas existentes que mudaram de posição no ciclo
      // (update mantendo justificativa e auditoria — nada é apagado).
      for (const relabel of relabelsToApply) {
        if (!relabel.logId) continue
        await pb.collection('ponto_logs').update<PontoLog>(relabel.logId, {
          tipo: relabel.tipoNovo,
          tipo_entrada: 'Manual',
          origem_registro: 'manual',
          registrado_por: adminEmail,
        })
      }

      // Create records sequentially to guarantee order and correct timestamps
      const createdRecords: string[] = []

      for (const item of itemsToSave) {
        const utcDateTime = localToUTCISO(form.data, item.hora)
        const localId = `manual-full-${form.funcionarioId}-${form.data}-${item.tipo}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`

        const record = await pb.collection('ponto_logs').create({
          funcionario_id: form.funcionarioId,
          data_hora_servidor: utcDateTime,
          data_hora_cliente: utcDateTime,
          tipo_entrada: 'Manual',
          tipo: item.tipo,
          dispositivo_origem: 'painel-admin-dia-completo',
          geolocalizacao: 'Lançamento Manual Admin (Dia Completo)',
          sincronizado: true,
          local_id: localId,
          origem_registro: 'manual',
          justificativa: form.justificativa.trim(),
          registrado_por: adminEmail,
        })
        createdRecords.push(record.id)
      }

      setSuccessMessage(
        `Sucesso! ${itemsToSave.length} batida(s) lançada(s) com sucesso para o dia ${form.data.split('-').reverse().join('/')}.` +
          (relabelsToApply.length
            ? ` ${relabelsToApply.length} batida(s) existente(s) reclassificada(s): ${relabelsToApply
                .map(
                  (r) =>
                    `${r.hora}: ${getLabelTipo(r.tipoAnterior!)} → ${getLabelTipo(r.tipoNovo)}`,
                )
                .join(' · ')}.`
            : '') +
          ' Registrado na auditoria.',
      )
      // Reset justification & confirmation
      setConfirmStep(false)
      setValidationCache(null)
      setForm((prev) => ({ ...prev, justificativa: '' }))
      onSuccess(form.data, form.funcionarioId)
    } catch (err: any) {
      console.error('Erro ao salvar dia completo:', err)
      setErrorMessage(
        err.message ||
          'Falha ao registrar batidas manuais. Verifique suas permissões de administrador.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const selectedFuncionario = funcionarios.find((f) => f.id === form.funcionarioId)

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6">
      {!isAdmin && (
        <div className="p-3.5 bg-slate-100 border border-slate-300 text-slate-800 rounded-xl flex items-center gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-slate-600 flex-shrink-0" />
          <span>
            <strong>Acesso restrito:</strong> Apenas administradores podem realizar lançamentos de
            dia completo. Os controles abaixo estão desabilitados para o seu perfil.
          </span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-teal-50 text-teal-700">
              <CalendarDays className="w-5 h-5" />
            </span>
            <h3 className="text-base font-bold text-slate-900">
              Aba 1 — Lançamento de Dia Completo
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Selecione o colaborador e o dia para lançar os quatro horários do ciclo de jornada (ou
            jornada corrida) de uma só vez.
          </p>
        </div>

        {/* Quick presets */}
        <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-xl border border-slate-200 text-xs">
          <span className="text-[11px] font-medium text-slate-500 px-2 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-teal-600" />
            Preencher:
          </span>
          <button
            type="button"
            disabled={!isAdmin}
            onClick={() => applyPreset('padrao8h')}
            className="px-2.5 py-1 bg-white hover:bg-slate-100 font-semibold text-slate-700 rounded-lg shadow-2xs border border-slate-200 transition-colors disabled:opacity-50"
          >
            Padrão 8h (08-12-13-17)
          </button>
          <button
            type="button"
            disabled={!isAdmin}
            onClick={() => applyPreset('manha')}
            className="px-2.5 py-1 bg-white hover:bg-slate-100 font-semibold text-slate-700 rounded-lg shadow-2xs border border-slate-200 transition-colors disabled:opacity-50"
          >
            Meio Período (08-12)
          </button>
          <button
            type="button"
            disabled={!isAdmin}
            onClick={() => applyPreset('limpar')}
            className="px-2 py-1 text-slate-500 hover:text-slate-800 rounded-lg transition-colors disabled:opacity-50"
          >
            Limpar
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="font-semibold block">Atenção no preenchimento:</span>
            <span>{errorMessage}</span>
          </div>
        </div>
      )}

      {reordenouAviso && (
        <div className="p-3.5 bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs rounded-xl flex items-start gap-2.5">
          <ArrowDownUp className="w-4 h-4 text-indigo-600 flex-shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="font-semibold block">
              O sistema posicionou as batidas na ordem cronológica correta:
            </span>
            <span>{reordenouAviso}</span>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span className="font-medium">{successMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Row 1: Employee and Date */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-teal-600" />
              <span>Colaborador *</span>
            </label>
            <select
              disabled={!isAdmin}
              value={form.funcionarioId}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, funcionarioId: e.target.value }))
                setConfirmStep(false)
              }}
              className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 font-medium disabled:opacity-60"
              required
            >
              <option value="">Selecione o colaborador...</option>
              {funcionarios.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome} — Matrícula: {f.matricula} {f.setor ? `(${f.setor})` : ''}
                </option>
              ))}
            </select>
            {selectedFuncionario && (
              <span className="text-[11px] text-slate-400 mt-1 block">
                Cargo: {selectedFuncionario.cargo || 'Não informado'} • Setor:{' '}
                {selectedFuncionario.setor || 'Geral'}
              </span>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-teal-600" />
              <span>Data da Jornada *</span>
            </label>
            <input
              disabled={!isAdmin}
              type="date"
              value={form.data}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, data: e.target.value }))
                setConfirmStep(false)
              }}
              className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 font-medium disabled:opacity-60"
              required
            ></input>
            <span className="text-[11px] text-slate-400 mt-1 block">
              As batidas serão criadas no fuso local desse dia.
            </span>
          </div>
        </div>

        {/* Row 2: Four Clock-in boxes */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-teal-600" />
              <span>Horários da Jornada (Ciclo Completo)</span>
            </span>
            <span className="text-[11px] text-slate-400">
              Ordem: Entrada → Saída Int. → Retorno Int. → Saída
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Box 1: Entrada */}
            <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  1. Entrada
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 uppercase bg-emerald-100/70 px-1.5 py-0.5 rounded">
                  entrada
                </span>
              </div>
              <input
                disabled={!isAdmin}
                type="time"
                value={form.entrada}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, entrada: e.target.value }))
                  setConfirmStep(false)
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-emerald-300 rounded-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:opacity-60"
                placeholder="--:--"
              />
              <span className="text-[10px] text-slate-500 block leading-tight">
                Início do primeiro expediente do dia.
              </span>
            </div>

            {/* Box 2: Saída Intervalo */}
            <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  2. Saída Intervalo
                </span>
                <span className="text-[10px] font-semibold text-amber-700 uppercase bg-amber-100/70 px-1.5 py-0.5 rounded">
                  pausa_inicio
                </span>
              </div>
              <input
                disabled={!isAdmin}
                type="time"
                value={form.pausaInicio}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, pausaInicio: e.target.value }))
                  setConfirmStep(false)
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-amber-300 rounded-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:opacity-60"
                placeholder="--:--"
              />
              <span className="text-[10px] text-slate-500 block leading-tight">
                Saída para almoço ou intervalo.
              </span>
            </div>

            {/* Box 3: Retorno Intervalo */}
            <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/40 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-500" />
                  3. Retorno Intervalo
                </span>
                <span className="text-[10px] font-semibold text-blue-700 uppercase bg-blue-100/70 px-1.5 py-0.5 rounded">
                  pausa_fim
                </span>
              </div>
              <input
                disabled={!isAdmin}
                type="time"
                value={form.pausaFim}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, pausaFim: e.target.value }))
                  setConfirmStep(false)
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-blue-300 rounded-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60"
                placeholder="--:--"
              />
              <span className="text-[10px] text-slate-500 block leading-tight">
                Fim do intervalo e retorno ao trabalho.
              </span>
            </div>

            {/* Box 4: Saída Encerramento */}
            <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/40 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  4. Saída Final
                </span>
                <span className="text-[10px] font-semibold text-rose-700 uppercase bg-rose-100/70 px-1.5 py-0.5 rounded">
                  saida
                </span>
              </div>
              <input
                disabled={!isAdmin}
                type="time"
                value={form.saida}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, saida: e.target.value }))
                  setConfirmStep(false)
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-rose-300 rounded-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/30 disabled:opacity-60"
                placeholder="--:--"
              />
              <span className="text-[10px] text-slate-500 block leading-tight">
                Encerramento da jornada diária.
              </span>
            </div>
          </div>
        </div>

        {/* Row 3: Justificativa */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-teal-600" />
            <span>Justificativa Obrigatória *</span>
          </label>
          <textarea
            disabled={!isAdmin}
            rows={3}
            value={form.justificativa}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, justificativa: e.target.value }))
              setConfirmStep(false)
            }}
            placeholder="Descreva detalhadamente o motivo do lançamento manual (ex: Colaborador esqueceu de registrar o ciclo completo; Falha de energia nos totens; Ajuste aprovado pela diretoria/RH)..."
            className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 font-medium text-slate-900 disabled:opacity-60"
            required
          />{' '}
          <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
            <span className="flex items-center gap-1">
              <Info className="w-3 h-3 text-slate-400" />
              Responsável registrado:{' '}
              <strong className="text-slate-600 font-mono">{currentUserEmail || 'admin'}</strong>
            </span>
            <span>Mínimo 5 caracteres</span>
          </div>
        </div>

        {/* Footer actions */}
        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <span>Sequência:</span>
            <span className="font-semibold text-slate-700">Entrada</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="font-semibold text-slate-700">Pausa Início</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="font-semibold text-slate-700">Pausa Fim</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="font-semibold text-slate-700">Saída</span>
          </div>

          {/* Double confirmation box if in step 2 */}
          {confirmStep && isAdmin && (
            <div className="w-full p-4 bg-amber-50 border border-amber-300 rounded-2xl space-y-2 animate-in fade-in">
              <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                <AlertCircle className="w-4 h-4 text-amber-600" />
                <span>Dupla Confirmação do Administrador (Etapa 2 de 2)</span>
              </div>
              <p className="text-xs text-amber-800">
                Confirmar lançamento das batidas de <strong>{selectedFuncionario?.nome}</strong>{' '}
                para o dia <strong>{form.data.split('-').reverse().join('/')}</strong>? Esta ação
                ficará registrada na auditoria com seu usuário ({currentUserEmail || 'admin'}).
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm transition-transform active:scale-95 disabled:opacity-50"
                >
                  {submitting ? (
                    <span>Gravando na Auditoria...</span>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirmar e Gravar Ciclo</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmStep(false)}
                  disabled={submitting}
                  className="px-3 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-medium rounded-xl hover:bg-slate-50 transition-colors"
                >
                  Voltar / Cancelar
                </button>
              </div>
            </div>
          )}

          {!confirmStep && (
            <button
              type="submit"
              disabled={submitting || !isAdmin}
              className="w-full sm:w-auto px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 shadow-sm transition-transform active:scale-95 disabled:opacity-50"
            >
              {!isAdmin ? (
                <span>Apenas Administradores Podem Salvar</span>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Salvar Batidas do Dia (Requer Confirmação)</span>
                </>
              )}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
