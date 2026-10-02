import { useState, useEffect, useMemo, useCallback } from 'react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import type { Funcionario, PontoLog, PontoTipo, TotemDevice } from '@/types/ponto'
import {
  calculateDailyWorkHours,
  formatMinutes,
  extractTimeHHMM,
  parseDateMs,
  getTipoMeta,
} from '@/lib/pontoCalculo'
import { fetchTotems } from '@/services/pontoService'
import {
  Printer,
  Calendar,
  User,
  Building2,
  FileSpreadsheet,
  AlertCircle,
  HelpCircle,
  CheckCircle2,
  RefreshCw,
  Clock,
  Briefcase,
  Monitor,
  Edit2,
  Plus,
} from 'lucide-react'
import {
  InlineEditPontoModal,
  type InlineEditTarget,
} from '@/components/admin/InlineEditPontoModal'

interface EspelhoPontoProps {
  initialFuncionarioId?: string
  initialMonth?: number
  initialYear?: number
}

interface DayRowData {
  day: number
  dateStr: string // YYYY-MM-DD
  dayOfWeekName: string
  isWeekend: boolean
  isToday: boolean
  isPast: boolean
  entrada: { time: string; manual: boolean; totem?: string; justif?: string; log?: PontoLog } | null
  pausaInicio: {
    time: string
    manual: boolean
    totem?: string
    justif?: string
    log?: PontoLog
  } | null
  pausaFim: {
    time: string
    manual: boolean
    totem?: string
    justif?: string
    log?: PontoLog
  } | null
  saida: { time: string; manual: boolean; totem?: string; justif?: string; log?: PontoLog } | null
  totalWorkedFormatted: string
  totalPauseFormatted: string
  totalWorkedMinutes: number
  totalPauseMinutes: number
  isFalta: boolean
  logs: PontoLog[]
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]

const DAYS_OF_WEEK_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export function EspelhoPontoAssinavel({
  initialFuncionarioId,
  initialMonth,
  initialYear,
}: EspelhoPontoProps) {
  const now = new Date()
  const [selectedYear, setSelectedYear] = useState<number>(initialYear || now.getFullYear())
  const [selectedMonth, setSelectedMonth] = useState<number>(initialMonth || now.getMonth() + 1)
  const [selectedFuncionarioId, setSelectedFuncionarioId] = useState<string>(
    initialFuncionarioId || '',
  )

  const { user } = useAuth()
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [totems, setTotems] = useState<TotemDevice[]>([])
  const [logs, setLogs] = useState<PontoLog[]>([])
  const [loading, setLoading] = useState(false)
  const [feedbackMessage, setFeedbackMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  // Inline edit modal state
  const [editingTarget, setEditingTarget] = useState<InlineEditTarget | null>(null)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)

  // Map of device ID to friendly device name
  const totemNameMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const t of totems) {
      map.set(t.identificador, t.nome)
    }
    return map
  }, [totems])

  // Load all employees and totems
  useEffect(() => {
    Promise.all([
      pb.collection('funcionarios').getFullList<Funcionario>({ sort: 'nome' }),
      fetchTotems(),
    ])
      .then(([funcs, totemsList]) => {
        setFuncionarios(funcs)
        setTotems(totemsList)
        if (!selectedFuncionarioId && funcs.length > 0) {
          setSelectedFuncionarioId(funcs[0].id)
        }
      })
      .catch(console.warn)
  }, [])

  // Sync props if passed
  useEffect(() => {
    if (initialFuncionarioId) setSelectedFuncionarioId(initialFuncionarioId)
  }, [initialFuncionarioId])

  useEffect(() => {
    if (initialMonth) setSelectedMonth(initialMonth)
    if (initialYear) setSelectedYear(initialYear)
  }, [initialMonth, initialYear])

  // Selected employee object
  const selectedFuncionario = useMemo(() => {
    return funcionarios.find((f) => f.id === selectedFuncionarioId) || null
  }, [funcionarios, selectedFuncionarioId])

  // Fetch month logs for selected employee
  const fetchMonthLogs = useCallback(async () => {
    if (!selectedFuncionarioId) return
    setLoading(true)
    try {
      const startStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-01 00:00:00`
      const lastDay = new Date(selectedYear, selectedMonth, 0).getDate()
      const endStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')} 23:59:59`

      const records = await pb.collection('ponto_logs').getFullList<PontoLog>({
        filter: `funcionario_id = "${selectedFuncionarioId}" && data_hora_servidor >= "${startStr}" && data_hora_servidor <= "${endStr}"`,
        sort: 'data_hora_servidor',
      })
      setLogs(records)
    } catch (err) {
      console.warn('Erro ao carregar batidas do funcionário para o espelho:', err)
      setLogs([])
    } finally {
      setLoading(false)
    }
  }, [selectedFuncionarioId, selectedYear, selectedMonth])

  useEffect(() => {
    fetchMonthLogs()
  }, [fetchMonthLogs])

  // Group logs by day and map into 30/31 days of the month
  const daysData = useMemo<DayRowData[]>(() => {
    const totalDays = new Date(selectedYear, selectedMonth, 0).getDate()
    const todayYMD = now.toISOString().slice(0, 10)

    // Group logs by YYYY-MM-DD
    const logsByDay = new Map<string, PontoLog[]>()
    for (const log of logs) {
      const dateKey = log.data_hora_servidor ? log.data_hora_servidor.split(' ')[0] : ''
      if (dateKey) {
        const arr = logsByDay.get(dateKey) || []
        arr.push(log)
        logsByDay.set(dateKey, arr)
      }
    }

    const rows: DayRowData[] = []

    for (let day = 1; day <= totalDays; day++) {
      const d = new Date(selectedYear, selectedMonth - 1, day)
      const dayOfWeek = d.getDay() // 0 = Dom, 6 = Sáb
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6
      const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      const isToday = dateStr === todayYMD
      const isPast = dateStr < todayYMD

      const dayLogs = logsByDay.get(dateStr) || []
      const sorted = [...dayLogs].sort(
        (a, b) => parseDateMs(a.data_hora_servidor) - parseDateMs(b.data_hora_servidor),
      )

      let entradaLog: PontoLog | null = null
      let pausaInicioLog: PontoLog | null = null
      let pausaFimLog: PontoLog | null = null
      let saidaLog: PontoLog | null = null

      for (const item of sorted) {
        const tipo = item.tipo || 'entrada'
        if (tipo === 'entrada' && !entradaLog) {
          entradaLog = item
        } else if (tipo === 'pausa_inicio' && !pausaInicioLog) {
          pausaInicioLog = item
        } else if (tipo === 'pausa_fim' && !pausaFimLog) {
          pausaFimLog = item
        } else if (tipo === 'saida') {
          saidaLog = item // last exit
        }
      }

      const summary = calculateDailyWorkHours(sorted)

      const isFalta = !isWeekend && isPast && sorted.length === 0

      const formatEntry = (log: PontoLog | null) => {
        if (!log) return null
        const time = extractTimeHHMM(log.data_hora_servidor) || '--:--'
        const isManual = log.origem_registro === 'manual' || log.tipo_entrada === 'Manual'
        const totem = totemNameMap.get(log.dispositivo_origem) || log.dispositivo_origem || 'Totem'
        return {
          time,
          manual: isManual,
          totem,
          justif: log.justificativa,
          log,
        }
      }
      rows.push({
        day,
        dateStr,
        dayOfWeekName: DAYS_OF_WEEK_SHORT[dayOfWeek],
        isWeekend,
        isToday,
        isPast,
        entrada: formatEntry(entradaLog),
        pausaInicio: formatEntry(pausaInicioLog),
        pausaFim: formatEntry(pausaFimLog),
        saida: formatEntry(saidaLog),
        totalWorkedFormatted: sorted.length > 0 ? summary.totalWorkedFormatted : '00:00',
        totalPauseFormatted: sorted.length > 0 ? summary.totalPauseFormatted : '00:00',
        totalWorkedMinutes: summary.totalWorkedMinutes,
        totalPauseMinutes: summary.totalPauseMinutes,
        isFalta,
        logs: sorted,
      })
    }

    return rows
  }, [selectedYear, selectedMonth, logs, totemNameMap, now])

  // Aggregated totals
  const monthlySummary = useMemo(() => {
    let workedMinutesTotal = 0
    let pauseMinutesTotal = 0
    let workedDaysCount = 0
    let faltasCount = 0
    let manualBatidasCount = 0

    for (const r of daysData) {
      if (r.logs.length > 0) {
        workedDaysCount++
        workedMinutesTotal += r.totalWorkedMinutes
        pauseMinutesTotal += r.totalPauseMinutes
      } else if (r.isFalta) {
        faltasCount++
      }

      for (const l of r.logs) {
        if (l.origem_registro === 'manual' || l.tipo_entrada === 'Manual') {
          manualBatidasCount++
        }
      }
    }

    return {
      workedDaysCount,
      faltasCount,
      manualBatidasCount,
      totalHoursFormatted: formatMinutes(workedMinutesTotal),
      totalPauseFormatted: formatMinutes(pauseMinutesTotal),
    }
  }, [daysData])

  const handlePrint = () => {
    window.print()
  }

  // Open inline edit modal for a slot
  const handleOpenInlineEdit = (
    row: DayRowData,
    tipo: PontoTipo,
    tipoLabel: string,
    existingEntry: { time: string; manual: boolean; justif?: string; log?: PontoLog } | null,
  ) => {
    setFeedbackMessage(null)
    const target: InlineEditTarget = {
      day: row.day,
      dateStr: row.dateStr,
      dayOfWeekName: row.dayOfWeekName,
      isWeekend: row.isWeekend,
      tipo,
      tipoLabel,
      existingLog: existingEntry?.log || null,
      currentTime: existingEntry?.time || '',
      existingJustificativa: existingEntry?.justif || '',
      entradaTime: tipo === 'entrada' ? null : row.entrada?.time || null,
      pausaInicioTime: tipo === 'pausa_inicio' ? null : row.pausaInicio?.time || null,
      pausaFimTime: tipo === 'pausa_fim' ? null : row.pausaFim?.time || null,
      saidaTime: tipo === 'saida' ? null : row.saida?.time || null,
    }
    setEditingTarget(target)
    setIsEditModalOpen(true)
  }

  // Save inline edit (create or update)
  const handleSaveInlineEdit = async (params: {
    tipo: PontoTipo
    dateStr: string
    newTime: string
    justificativa: string
    existingLogId?: string
  }) => {
    if (!selectedFuncionarioId) return
    const adminEmail = (user && (user.email || (user as any).username)) || 'admin'
    const combinedDateTime = `${params.dateStr} ${params.newTime}:00`

    if (params.existingLogId) {
      // Update existing record
      const updated = await pb.collection('ponto_logs').update<PontoLog>(params.existingLogId, {
        data_hora_servidor: combinedDateTime,
        data_hora_cliente: combinedDateTime,
        tipo_entrada: 'Manual',
        tipo: params.tipo,
        origem_registro: 'manual',
        justificativa: params.justificativa,
        registrado_por: adminEmail,
      })

      // Immediate local state update for zero latency
      setLogs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)))
    } else {
      // Create new record
      const localId = `manual-inline-${selectedFuncionarioId}-${params.dateStr}-${params.tipo}-${Date.now()}`
      const created = await pb.collection('ponto_logs').create<PontoLog>({
        funcionario_id: selectedFuncionarioId,
        data_hora_servidor: combinedDateTime,
        data_hora_cliente: combinedDateTime,
        tipo_entrada: 'Manual',
        tipo: params.tipo,
        dispositivo_origem: 'painel-admin-espelho-inline',
        geolocalizacao: 'Edição Inline Espelho de Ponto',
        sincronizado: true,
        local_id: localId,
        origem_registro: 'manual',
        justificativa: params.justificativa,
        registrado_por: adminEmail,
      })

      setLogs((prev) => [...prev, created])
    }

    const meta = getTipoMeta(params.tipo)
    setFeedbackMessage({
      type: 'success',
      text: `Horário de ${meta.label} (${params.newTime}) atualizado com sucesso no dia ${params.dateStr.split('-').reverse().join('/')}.`,
    })

    // Sync in background to guarantee freshness
    fetchMonthLogs()
  }

  // Delete inline edit
  const handleDeleteInlineEdit = async (existingLogId: string, _justificativa: string) => {
    await pb.collection('ponto_logs').delete(existingLogId)

    // Immediate local state update
    setLogs((prev) => prev.filter((l) => l.id !== existingLogId))
    setFeedbackMessage({
      type: 'success',
      text: 'Batida de ponto removida com sucesso. Célula retornou para em branco (—).',
    })

    fetchMonthLogs()
  }

  return (
    <div className="space-y-6">
      {/* Feedback Alert if any */}
      {feedbackMessage && (
        <div
          className={`no-print p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
            feedbackMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            )}
            <span className="font-medium">{feedbackMessage.text}</span>
          </div>
          <button
            onClick={() => setFeedbackMessage(null)}
            className="text-[11px] font-semibold hover:underline px-2 py-0.5"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Non-printable Control Toolbar */}
      <div className="no-print bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap gap-4 items-center justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Employee selector */}
          <div className="flex items-center gap-2">
            <User className="w-4 h-4 text-teal-600" />
            <select
              value={selectedFuncionarioId}
              onChange={(e) => setSelectedFuncionarioId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
            >
              {funcionarios.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome} ({f.matricula}) {f.setor ? `— ${f.setor}` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Month / Year */}
          <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
            <Calendar className="w-4 h-4 text-slate-400" />
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(parseInt(e.target.value, 10))}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
            >
              {MONTH_NAMES.map((name, idx) => (
                <option key={name} value={idx + 1}>
                  {name}
                </option>
              ))}
            </select>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(parseInt(e.target.value, 10))}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={fetchMonthLogs}
            disabled={loading}
            className="p-2 text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition-colors"
            title="Recarregar batidas"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={handlePrint}
            className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-2 shadow-sm transition-transform active:scale-95"
          >
            <Printer className="w-4 h-4 text-teal-400" />
            <span>Imprimir / Salvar PDF</span>
          </button>
        </div>
      </div>

      {/* Printable Sheet Container */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 md:p-8 print:p-0 print:border-none print:shadow-none text-slate-900">
        {/* Non-printable inline edit instructions hint */}
        <div className="no-print mb-4 p-3 bg-teal-50/70 border border-teal-200 rounded-xl flex items-center justify-between text-xs text-teal-900">
          <div className="flex items-center gap-2">
            <span className="p-1 rounded-md bg-teal-600 text-white">
              <Edit2 className="w-3.5 h-3.5" />
            </span>
            <span>
              <strong>Edição rápida na folha:</strong> Clique em qualquer horário (preenchido ou em
              branco) para alterar, adicionar batida ou limpar com justificativa auditada.
            </span>
          </div>
          <span className="text-[11px] text-teal-700 font-medium">
            Recálculo automático imediato
          </span>
        </div>

        {/* Folha Header */}
        <div className="border-b-2 border-slate-900 pb-4 mb-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl md:text-2xl font-black tracking-tight uppercase text-slate-900">
                  ESPELHO DE PONTO ELETRÔNICO
                </span>
                <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-300 font-mono font-bold no-print">
                  REP-P
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                PontoIntel • Sistema Eletrônico de Ponto & Biometria Inteligente
              </p>
            </div>

            <div className="text-left sm:text-right">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
                Período de Apuração
              </span>
              <span className="text-base font-extrabold text-teal-700 block">
                {MONTH_NAMES[selectedMonth - 1]} de {selectedYear}
              </span>
              <span className="text-[10px] text-slate-400">
                Emitido em {now.toLocaleDateString('pt-BR')} às {now.toLocaleTimeString('pt-BR')}
              </span>
            </div>
          </div>

          {/* Dados do Empregado */}
          <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50/70 p-3 rounded-xl border print:bg-transparent print:border-slate-300">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">
                Colaborador
              </span>
              <span className="font-extrabold text-slate-900 text-sm">
                {selectedFuncionario?.nome || '—'}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">
                Matrícula
              </span>
              <span className="font-mono font-bold text-slate-800">
                {selectedFuncionario?.matricula || '—'}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">
                Cargo / Função
              </span>
              <span className="font-medium text-slate-800">
                {selectedFuncionario?.cargo || 'Não especificado'}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">
                Setor / Lotação
              </span>
              <span className="font-medium text-slate-800">
                {selectedFuncionario?.setor || 'Geral'}
              </span>
            </div>
          </div>
        </div>

        {/* Tabela Clássica de Folha de Ponto */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border border-slate-300">
            <thead>
              <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300 text-[11px] print:bg-slate-200">
                <th className="py-2 px-2.5 border-r border-slate-300 w-12 text-center">Dia</th>
                <th className="py-2 px-2.5 border-r border-slate-300 w-14 text-center">Semana</th>
                <th className="py-2 px-2.5 border-r border-slate-300 text-center">Entrada</th>
                <th className="py-2 px-2.5 border-r border-slate-300 text-center">Saída Interv.</th>
                <th className="py-2 px-2.5 border-r border-slate-300 text-center">Ret. Interv.</th>
                <th className="py-2 px-2.5 border-r border-slate-300 text-center">Saída</th>
                <th className="py-2 px-2.5 border-r border-slate-300 text-center w-20">
                  Total Dia
                </th>
                <th className="py-2 px-2.5 border-r border-slate-300 text-center w-20">Pausas</th>
                <th className="py-2 px-2.5 text-center w-28 print:w-36">Visto / Assinatura</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {daysData.map((row) => {
                const isWeekend = row.isWeekend
                const isFalta = row.isFalta

                const rowBg = isWeekend
                  ? 'bg-slate-50/80 text-slate-400 print:bg-slate-100'
                  : isFalta
                    ? 'bg-rose-50/40 text-slate-900 print:bg-transparent'
                    : 'hover:bg-slate-50/60 transition-colors'

                return (
                  <tr key={row.day} className={`text-xs ${rowBg}`}>
                    {/* Dia numérico */}
                    <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-bold font-mono">
                      {String(row.day).padStart(2, '0')}
                    </td>

                    {/* Dia da semana */}
                    <td
                      className={`py-1.5 px-2.5 border-r border-slate-300 text-center font-semibold text-[11px] ${
                        isWeekend ? 'text-slate-400' : 'text-slate-700'
                      }`}
                    >
                      {row.dayOfWeekName}
                    </td>

                    {/* Entrada */}
                    <td
                      onClick={() => handleOpenInlineEdit(row, 'entrada', 'Entrada', row.entrada)}
                      className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono tabular-nums cursor-pointer hover:bg-teal-50/80 transition-colors group relative print:cursor-default print:hover:bg-transparent"
                      title={
                        row.entrada
                          ? `Clique para editar Entrada (${row.entrada.time})${row.entrada.justif ? ` • Justificativa: ${row.entrada.justif}` : ''}`
                          : 'Clique para lançar Entrada deste dia'
                      }
                    >
                      {row.entrada ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="font-semibold text-slate-900 group-hover:text-teal-700">
                            {row.entrada.time}
                          </span>
                          {row.entrada.manual && (
                            <span
                              className="text-[10px] font-black text-amber-600 print:text-black cursor-help"
                              title={`Lançamento manual (${row.entrada.justif || 'sem justificativa'})`}
                            >
                              *
                            </span>
                          )}
                        </span>
                      ) : isWeekend ? (
                        <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                          —
                        </span>
                      ) : isFalta ? (
                        <span className="text-rose-600 font-bold text-[10px] print:text-black uppercase group-hover:text-rose-700">
                          FALTA
                        </span>
                      ) : (
                        <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                          —
                        </span>
                      )}
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-teal-600 opacity-60">
                        <Edit2 className="w-2.5 h-2.5" />
                      </span>
                    </td>

                    {/* Saída Intervalo (Pausa Início) */}
                    <td
                      onClick={() =>
                        handleOpenInlineEdit(
                          row,
                          'pausa_inicio',
                          'Saída Intervalo',
                          row.pausaInicio,
                        )
                      }
                      className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono tabular-nums cursor-pointer hover:bg-teal-50/80 transition-colors group relative print:cursor-default print:hover:bg-transparent"
                      title={
                        row.pausaInicio
                          ? `Clique para editar Saída Intervalo (${row.pausaInicio.time})${row.pausaInicio.justif ? ` • Justificativa: ${row.pausaInicio.justif}` : ''}`
                          : 'Clique para lançar Saída Intervalo deste dia'
                      }
                    >
                      {row.pausaInicio ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="font-semibold text-slate-900 group-hover:text-teal-700">
                            {row.pausaInicio.time}
                          </span>
                          {row.pausaInicio.manual && (
                            <span
                              className="text-[10px] font-black text-amber-600 print:text-black cursor-help"
                              title={`Lançamento manual (${row.pausaInicio.justif || 'sem justificativa'})`}
                            >
                              *
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                          —
                        </span>
                      )}
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-teal-600 opacity-60">
                        <Edit2 className="w-2.5 h-2.5" />
                      </span>
                    </td>

                    {/* Retorno Intervalo (Pausa Fim) */}
                    <td
                      onClick={() =>
                        handleOpenInlineEdit(row, 'pausa_fim', 'Retorno Intervalo', row.pausaFim)
                      }
                      className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono tabular-nums cursor-pointer hover:bg-teal-50/80 transition-colors group relative print:cursor-default print:hover:bg-transparent"
                      title={
                        row.pausaFim
                          ? `Clique para editar Retorno Intervalo (${row.pausaFim.time})${row.pausaFim.justif ? ` • Justificativa: ${row.pausaFim.justif}` : ''}`
                          : 'Clique para lançar Retorno Intervalo deste dia'
                      }
                    >
                      {row.pausaFim ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="font-semibold text-slate-900 group-hover:text-teal-700">
                            {row.pausaFim.time}
                          </span>
                          {row.pausaFim.manual && (
                            <span
                              className="text-[10px] font-black text-amber-600 print:text-black cursor-help"
                              title={`Lançamento manual (${row.pausaFim.justif || 'sem justificativa'})`}
                            >
                              *
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                          —
                        </span>
                      )}
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-teal-600 opacity-60">
                        <Edit2 className="w-2.5 h-2.5" />
                      </span>
                    </td>

                    {/* Saída */}
                    <td
                      onClick={() => handleOpenInlineEdit(row, 'saida', 'Saída', row.saida)}
                      className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono tabular-nums cursor-pointer hover:bg-teal-50/80 transition-colors group relative print:cursor-default print:hover:bg-transparent"
                      title={
                        row.saida
                          ? `Clique para editar Saída (${row.saida.time})${row.saida.justif ? ` • Justificativa: ${row.saida.justif}` : ''}`
                          : 'Clique para lançar Saída deste dia'
                      }
                    >
                      {row.saida ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="font-semibold text-slate-900 group-hover:text-teal-700">
                            {row.saida.time}
                          </span>
                          {row.saida.manual && (
                            <span
                              className="text-[10px] font-black text-amber-600 print:text-black cursor-help"
                              title={`Lançamento manual (${row.saida.justif || 'sem justificativa'})`}
                            >
                              *
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                          —
                        </span>
                      )}
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-teal-600 opacity-60">
                        <Edit2 className="w-2.5 h-2.5" />
                      </span>
                    </td>

                    {/* Total do Dia */}
                    <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono font-bold text-slate-900 tabular-nums">
                      {row.logs.length > 0 ? (
                        row.totalWorkedFormatted
                      ) : isWeekend ? (
                        <span className="text-slate-400 font-sans font-normal text-[10px]">
                          Repouso
                        </span>
                      ) : (
                        <span className="text-slate-300 font-sans font-normal text-[10px]">
                          00:00
                        </span>
                      )}
                    </td>

                    {/* Total de Pausas */}
                    <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono text-slate-600 tabular-nums">
                      {row.logs.length > 0 && row.totalPauseMinutes > 0
                        ? row.totalPauseFormatted
                        : '—'}
                    </td>

                    {/* Assinatura diária em branco */}
                    <td className="py-1.5 px-2.5 text-center text-slate-300 font-sans text-[10px]">
                      &nbsp;
                    </td>
                  </tr>
                )
              })}
            </tbody>
            {/* Totais do Rodapé da Tabela */}
            <tfoot>
              <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-xs print:bg-slate-200">
                <td
                  colSpan={2}
                  className="py-2.5 px-3 border-r border-slate-300 text-right uppercase"
                >
                  Totais do Mês:
                </td>
                <td colSpan={4} className="py-2.5 px-3 border-r border-slate-300">
                  <div className="flex items-center justify-around text-slate-800">
                    <span>
                      Dias Trabalhados: <strong>{monthlySummary.workedDaysCount}</strong>
                    </span>
                    <span>
                      Faltas:{' '}
                      <strong className="text-rose-700">{monthlySummary.faltasCount}</strong>
                    </span>
                    {monthlySummary.manualBatidasCount > 0 && (
                      <span className="text-amber-800">
                        Batidas Manuais (*): <strong>{monthlySummary.manualBatidasCount}</strong>
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-mono text-sm text-teal-800 font-black">
                  {monthlySummary.totalHoursFormatted}
                </td>
                <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-mono text-slate-700">
                  {monthlySummary.totalPauseFormatted}
                </td>
                <td className="py-2.5 px-2 text-center text-[10px] text-slate-400 font-normal">
                  Folha Mensal
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Rodapé: Notas legais, legenda de batidas manuais e blocos de assinatura oficial */}
        <div className="mt-5 space-y-6 print:break-inside-avoid">
          {/* Legenda */}
          <div className="text-[11px] text-slate-600 space-y-1 bg-slate-50 p-3 rounded-xl border border-slate-200 print:bg-transparent print:border-none print:p-0">
            <p className="font-semibold text-slate-800 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-teal-600" />
              <span>Observações e Legenda do Espelho de Ponto:</span>
            </p>
            <p className="leading-relaxed">
              <strong>(*) Batida Manual:</strong> O asterisco indica lançamentos ou correções
              manuais realizadas pela administração com justificativa registrada em sistema,
              conforme legislação trabalhista e portarias do Ministério do Trabalho e Emprego
              (REP-P).
            </p>
            <p className="text-[10px] text-slate-500">
              Registros eletrônicos capturados por reconhecimento facial e crachá QR Code possuem
              marca temporal e geolocalização auditáveis no banco de dados.
            </p>
          </div>

          {/* Declaração e Assinaturas Oficiais */}
          <div className="pt-4 border-t border-slate-200">
            <p className="text-[11px] text-slate-700 text-justify mb-8 leading-relaxed">
              Reconheço a exatidão das anotações constantes neste espelho de ponto eletrônico, nada
              havendo a reclamar quanto aos horários de entrada, saída, descansos e horas
              trabalhadas no período apurado acima.
            </p>

            <div className="grid grid-cols-2 gap-12 pt-6">
              {/* Assinatura Colaborador */}
              <div className="text-center space-y-1">
                <div className="border-t border-slate-900 w-3/4 mx-auto pt-2" />
                <span className="font-bold text-xs text-slate-900 block">
                  {selectedFuncionario?.nome || 'Assinatura do Empregado'}
                </span>
                <span className="text-[10px] text-slate-500 font-mono block">
                  CPF/Matrícula: {selectedFuncionario?.matricula || '—'}
                </span>
                <span className="text-[10px] text-slate-400 block">
                  Data: _____/_____/_________
                </span>
              </div>

              {/* Assinatura Responsável / RH */}
              <div className="text-center space-y-1">
                <div className="border-t border-slate-900 w-3/4 mx-auto pt-2" />
                <span className="font-bold text-xs text-slate-900 block">
                  Responsável / Recursos Humanos
                </span>
                <span className="text-[10px] text-slate-500 block">PontoIntel • Administração</span>
                <span className="text-[10px] text-slate-400 block">
                  Data: _____/_____/_________
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Edit Modal */}
      <InlineEditPontoModal
        open={isEditModalOpen}
        target={editingTarget}
        funcionarioNome={selectedFuncionario?.nome || 'Colaborador'}
        currentUserEmail={(user && (user.email || (user as any).username)) || 'admin'}
        onClose={() => {
          setIsEditModalOpen(false)
          setEditingTarget(null)
        }}
        onSave={handleSaveInlineEdit}
        onDelete={handleDeleteInlineEdit}
      />
    </div>
  )
}
export default EspelhoPontoAssinavel
