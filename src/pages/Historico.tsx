import { useState, useEffect, useMemo, useCallback } from 'react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { useRealtime } from '@/hooks/use-realtime'
import { Link } from 'react-router-dom'
import type { PontoLog, Funcionario, PontoTipo, TotemDevice } from '@/types/ponto'
import {
  groupLogsByDayAndFuncionario,
  getTipoMeta,
  calculateDailyWorkHours,
  formatMinutes,
} from '@/lib/pontoCalculo'
import {
  extractTimeHHMM,
  extractDateYMD,
  formatDateTime,
  getLocalDayUTCRange,
  getTodayYMD,
  parseDateMs,
} from '@/lib/dateUtils'
import { fetchTotems } from '@/services/pontoService'
import {
  History,
  Download,
  Filter,
  Camera,
  QrCode,
  Calendar,
  Users,
  Clock,
  UserCheck,
  UserX,
  Wifi,
  ChevronLeft,
  ChevronRight,
  Globe,
  Briefcase,
  FileEdit,
  SlidersHorizontal,
  Coffee,
  CheckCircle2,
  Monitor,
} from 'lucide-react'

export default function Historico() {
  const { isMaster } = useAuth()
  const [logs, setLogs] = useState<PontoLog[]>([])
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [totemsList, setTotemsList] = useState<TotemDevice[]>([])
  const [loading, setLoading] = useState(true)

  // Filters
  const todayStr = getTodayYMD()
  const [startDate, setStartDate] = useState<string>(todayStr)
  const [endDate, setEndDate] = useState<string>(todayStr)
  const [filterMetodo, setFilterMetodo] = useState<'Todos' | 'Facial' | 'QR' | 'Manual'>('Todos')
  const [filterTipo, setFilterTipo] = useState<string>('Todos')
  const [filterFuncionario, setFilterFuncionario] = useState<string>('Todos')
  const [filterTotem, setFilterTotem] = useState<string>('Todos')

  // Pagination (30 per page)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalItems, setTotalItems] = useState(0)

  // Map totem ID to friendly name
  const totemNameMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const t of totemsList) {
      map.set(t.identificador, t.nome)
    }
    return map
  }, [totemsList])

  // Load all employees and totems
  useEffect(() => {
    Promise.all([
      pb.collection('funcionarios').getFullList<Funcionario>({ sort: 'nome' }),
      fetchTotems(),
    ])
      .then(([funcs, totems]) => {
        setFuncionarios(funcs)
        setTotemsList(totems)
      })
      .catch(console.warn)
  }, [])

  // Fetch ponto logs with filters and pagination
  const fetchLogs = useCallback(async () => {
    setLoading(true)
    try {
      const filterParts: string[] = []

      // Date range filter using local day UTC range (America/Sao_Paulo)
      if (startDate && endDate) {
        const { start } = getLocalDayUTCRange(startDate)
        const { end } = getLocalDayUTCRange(endDate)
        filterParts.push(`data_hora_servidor >= "${start}"`)
        filterParts.push(`data_hora_servidor <= "${end}"`)
      } else if (startDate) {
        const { start } = getLocalDayUTCRange(startDate)
        filterParts.push(`data_hora_servidor >= "${start}"`)
      } else if (endDate) {
        const { end } = getLocalDayUTCRange(endDate)
        filterParts.push(`data_hora_servidor <= "${end}"`)
      }

      // Method filter
      if (filterMetodo !== 'Todos') {
        filterParts.push(`tipo_entrada = "${filterMetodo}"`)
      }

      // Tipo de batida filter
      if (filterTipo !== 'Todos') {
        filterParts.push(`tipo = "${filterTipo}"`)
      }

      // Employee filter
      if (filterFuncionario !== 'Todos') {
        filterParts.push(`funcionario_id = "${filterFuncionario}"`)
      }

      // Totem / Device filter
      if (filterTotem !== 'Todos') {
        filterParts.push(`dispositivo_origem = "${filterTotem}"`)
      }

      const filterQuery = filterParts.join(' && ')

      const res = await pb.collection('ponto_logs').getList<PontoLog>(page, 30, {
        filter: filterQuery,
        sort: '-data_hora_servidor',
        expand: 'funcionario_id',
      })

      setLogs(res.items)
      setTotalPages(res.totalPages || 1)
      setTotalItems(res.totalItems)
    } catch (err) {
      console.warn('Erro ao carregar histórico:', err)
      setLogs([])
    } finally {
      setLoading(false)
    }
  }, [page, startDate, endDate, filterMetodo, filterTipo, filterFuncionario, filterTotem])

  useEffect(() => {
    fetchLogs()
  }, [fetchLogs])

  // Realtime updates
  useRealtime<PontoLog>('ponto_logs', () => {
    fetchLogs()
  })

  // Summary Metrics calculations (for today's activity)
  const summaryMetrics = useMemo(() => {
    // Total batidas in the filtered set
    const totalBatidas = totalItems

    // Unique employees present today (comparing local YMD date)
    const presentEmployees = new Set(
      logs
        .filter((l) => l.data_hora_servidor && extractDateYMD(l.data_hora_servidor) === todayStr)
        .map((l) => l.funcionario_id),
    )
    const presentesHoje = presentEmployees.size

    // Active employees absent today
    const totalAtivos = funcionarios.filter((f) => f.ativo).length
    const faltasHoje = Math.max(0, totalAtivos - presentesHoje)

    // Average first entrance time
    const entranceMinutes: number[] = []
    presentEmployees.forEach((empId) => {
      const empLogs = logs
        .filter(
          (l) => l.funcionario_id === empId && extractDateYMD(l.data_hora_servidor) === todayStr,
        )
        .sort((a, b) => parseDateMs(a.data_hora_servidor) - parseDateMs(b.data_hora_servidor))

      if (empLogs[0]) {
        const timeHHMM = extractTimeHHMM(empLogs[0].data_hora_servidor)
        if (timeHHMM) {
          const [h, m] = timeHHMM.split(':').map((v) => parseInt(v, 10) || 0)
          entranceMinutes.push(h * 60 + m)
        }
      }
    })

    let avgHora = '08:00'
    if (entranceMinutes.length > 0) {
      const avgMin = Math.round(entranceMinutes.reduce((a, b) => a + b, 0) / entranceMinutes.length)
      const h = String(Math.floor(avgMin / 60)).padStart(2, '0')
      const m = String(avgMin % 60).padStart(2, '0')
      avgHora = `${h}:${m}`
    }

    // Calculate total hours worked in today's logs
    const todayLogs = logs.filter((l) => extractDateYMD(l.data_hora_servidor) === todayStr)
    const todayGroups = groupLogsByDayAndFuncionario(todayLogs)
    let totalWorkedMinutesToday = 0
    todayGroups.forEach((summary) => {
      totalWorkedMinutesToday += summary.totalWorkedMinutes
    })
    const totalHorasHoje = formatMinutes(totalWorkedMinutesToday)

    return {
      totalBatidas,
      presentesHoje,
      faltasHoje,
      avgHora,
      totalHorasHoje,
    }
  }, [logs, totalItems, funcionarios, todayStr])

  // Daily summary map for calculating worked hours per employee on visible records
  const dailySummaries = useMemo(() => {
    return groupLogsByDayAndFuncionario(logs)
  }, [logs])

  // Export to CSV
  const handleExportCSV = async () => {
    try {
      // Fetch all matching records without pagination for full export
      const filterParts: string[] = []
      if (startDate && endDate) {
        const { start } = getLocalDayUTCRange(startDate)
        const { end } = getLocalDayUTCRange(endDate)
        filterParts.push(`data_hora_servidor >= "${start}"`)
        filterParts.push(`data_hora_servidor <= "${end}"`)
      } else if (startDate) {
        const { start } = getLocalDayUTCRange(startDate)
        filterParts.push(`data_hora_servidor >= "${start}"`)
      } else if (endDate) {
        const { end } = getLocalDayUTCRange(endDate)
        filterParts.push(`data_hora_servidor <= "${end}"`)
      }
      if (filterMetodo !== 'Todos') filterParts.push(`tipo_entrada = "${filterMetodo}"`)
      if (filterTipo !== 'Todos') filterParts.push(`tipo = "${filterTipo}"`)
      if (filterFuncionario !== 'Todos') filterParts.push(`funcionario_id = "${filterFuncionario}"`)

      const allRecords = await pb.collection('ponto_logs').getFullList<PontoLog>({
        filter: filterParts.join(' && '),
        sort: '-data_hora_servidor',
        expand: 'funcionario_id',
      })

      // CSV Headers in pt-BR
      const headers = [
        'Funcionário',
        'Matrícula',
        'Cargo',
        'Setor',
        'Tipo de Batida',
        'Data e Hora Servidor',
        'Método de Entrada',
        'Origem',
        'Justificativa',
        'Registrado Por',
        'Dispositivo',
        'Geolocalização',
        'Status Sincronização',
      ]

      const rows = allRecords.map((r) => {
        const f = r.expand?.funcionario_id
        const d = r.data_hora_servidor ? formatDateTime(r.data_hora_servidor, true) : ''
        return [
          `"${f?.nome || '—'}"`,
          `"${f?.matricula || '—'}"`,
          `"${f?.cargo || '—'}"`,
          `"${f?.setor || '—'}"`,
          `"${r.tipo ? getTipoMeta(r.tipo).label : '—'}"`,
          `"${d}"`,
          `"${r.tipo_entrada}"`,
          `"${r.origem_registro || 'auto'}"`,
          `"${r.justificativa || '—'}"`,
          `"${r.registrado_por || '—'}"`,
          `"${r.dispositivo_origem}"`,
          `"${r.geolocalizacao || '—'}"`,
          `"${r.sincronizado ? 'Sincronizado' : 'Offline'}"`,
        ].join(';')
      })

      const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n')
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.setAttribute('href', url)
      link.setAttribute('download', `relatorio-pontointel-${startDate}-${endDate}.csv`)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (err) {
      console.error('Erro na exportação CSV:', err)
      alert('Falha ao exportar relatório CSV.')
    }
  }

  return (
    <div className="flex-1 p-4 md:p-8 max-w-7xl mx-auto w-full space-y-6">
      {/* Page Title & CSV Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <History className="w-6 h-6 text-teal-600" />
            <span>Histórico e Auditoria de Pontos</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Registro detalhado de batidas, geolocalização e métodos biométricos
          </p>
        </div>

        <button
          onClick={handleExportCSV}
          className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 shadow-sm btn-hover-scale"
        >
          <Download className="w-4 h-4 text-teal-400" />
          <span>Exportar Relatório CSV</span>
        </button>
      </div>

      {/* SUMMARY CARDS ROW */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Total de Batidas
            </span>
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl md:text-3xl font-black text-slate-900 mt-2 tabular-nums">
            {summaryMetrics.totalBatidas}
          </div>
          <span className="text-[11px] text-slate-400">Registros no período</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Presentes Hoje
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl md:text-3xl font-black text-emerald-600 mt-2 tabular-nums">
            {summaryMetrics.presentesHoje}
          </div>
          <span className="text-[11px] text-slate-400">Colaboradores ativos</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Faltas Estimadas
            </span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <UserX className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl md:text-3xl font-black text-slate-700 mt-2 tabular-nums">
            {summaryMetrics.faltasHoje}
          </div>
          <span className="text-[11px] text-slate-400">Sem batida hoje</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Horas Trab. Hoje
            </span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl md:text-3xl font-black text-blue-600 mt-2 tabular-nums">
            {summaryMetrics.totalHorasHoje}h
          </div>
          <span className="text-[11px] text-slate-400">
            Média entrada: {summaryMetrics.avgHora}
          </span>
        </div>
      </div>

      {/* FILTER CONTROLS BAR */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-sm flex flex-wrap gap-4 items-center justify-between">
        <div className="flex flex-wrap gap-3 items-center w-full lg:w-auto">
          {/* Date range picker */}
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value)
                setPage(1)
              }}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
            />
            <span className="text-xs text-slate-400">até</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value)
                setPage(1)
              }}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
            />
          </div>

          {/* Tipo de Batida filter */}
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-slate-400" />
            <select
              value={filterTipo}
              onChange={(e) => {
                setFilterTipo(e.target.value)
                setPage(1)
              }}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
            >
              <option value="Todos">Todos os Tipos de Batida</option>
              <option value="entrada">Entrada</option>
              <option value="pausa_inicio">Início de Pausa</option>
              <option value="pausa_fim">Retorno de Pausa</option>
              <option value="saida">Saída</option>
            </select>
          </div>

          {/* Método filter */}
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-slate-400" />
            <select
              value={filterMetodo}
              onChange={(e) => {
                setFilterMetodo(e.target.value as any)
                setPage(1)
              }}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
            >
              <option value="Todos">Todos os Métodos</option>
              <option value="Facial">Reconhecimento Facial</option>
              <option value="QR">Código QR / Crachá</option>
              <option value="Manual">Lançamento Manual</option>
            </select>
          </div>

          {/* Funcionário filter */}
          <select
            value={filterFuncionario}
            onChange={(e) => {
              setFilterFuncionario(e.target.value)
              setPage(1)
            }}
            className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
          >
            <option value="Todos">Todos os Colaboradores</option>
            {funcionarios.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome} ({f.matricula})
              </option>
            ))}
          </select>

          {/* Totem filter */}
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-slate-400" />
            <select
              value={filterTotem}
              onChange={(e) => {
                setFilterTotem(e.target.value)
                setPage(1)
              }}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
            >
              <option value="Todos">Todos os Totems / Terminais</option>
              {totemsList.map((t) => (
                <option key={t.id} value={t.identificador}>
                  {t.nome} ({t.identificador})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="text-xs text-slate-500 font-medium">
          Mostrando {logs.length} de {totalItems} registros
        </div>
      </div>

      {/* AUDIT LOG TABLE (Desktop) */}
      <div className="hidden md:block bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="py-3.5 px-4">Colaborador</th>
              <th className="py-3.5 px-4">Tipo de Batida</th>
              <th className="py-3.5 px-4">Data e Hora</th>
              <th className="py-3.5 px-4">Método / Origem</th>
              <th className="py-3.5 px-4">Totem / Terminal</th>
              <th className="py-3.5 px-4">Resumo do Dia</th>
              <th className="py-3.5 px-4">Geolocalização</th>
              <th className="py-3.5 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-400">
                  Nenhuma batida registrada encontrada para os filtros selecionados.
                </td>
              </tr>
            ) : (
              logs.map((log) => {
                const func = log.expand?.funcionario_id
                const nome = func?.nome || 'Colaborador'
                const horaFormatada = log.data_hora_servidor
                  ? formatDateTime(log.data_hora_servidor, true)
                  : '--:--'

                const dateStr = extractDateYMD(log.data_hora_servidor) || ''
                const dayKey = `${dateStr}___${log.funcionario_id}`
                const daySummary = dailySummaries.get(dayKey)

                const tipoMeta = getTipoMeta(log.tipo)

                return (
                  <tr key={log.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-teal-50 border border-teal-200 text-teal-700 font-bold flex items-center justify-center flex-shrink-0 text-xs">
                          {nome.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <span className="font-bold text-slate-900 block">{nome}</span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {func?.matricula || '—'} {func?.setor ? `• ${func.setor}` : ''}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${tipoMeta.bg} ${tipoMeta.text} ${tipoMeta.border}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${tipoMeta.dot}`} />
                        <span>{tipoMeta.label}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-800 font-semibold tabular-nums text-xs">
                      <div>{horaFormatada}</div>
                      {log.origem_registro === 'manual' && log.justificativa && (
                        <div
                          className="text-[10px] text-amber-700 italic mt-0.5 truncate max-w-[200px]"
                          title={log.justificativa}
                        >
                          Justif: {log.justificativa}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col gap-1 items-start">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            log.tipo_entrada === 'Facial'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : log.tipo_entrada === 'QR'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-purple-50 text-purple-700 border border-purple-200'
                          }`}
                        >
                          {log.tipo_entrada === 'Facial' ? (
                            <Camera className="w-3 h-3" />
                          ) : log.tipo_entrada === 'QR' ? (
                            <QrCode className="w-3 h-3" />
                          ) : (
                            <FileEdit className="w-3 h-3" />
                          )}
                          <span>{log.tipo_entrada}</span>
                        </span>
                        {log.origem_registro === 'manual' && (
                          <span className="text-[9px] bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded border border-amber-200 font-semibold">
                            Manual {log.registrado_por ? `(${log.registrado_por})` : ''}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-1.5">
                        <Monitor className="w-3.5 h-3.5 text-teal-600 flex-shrink-0" />
                        <span
                          className="font-medium text-slate-800 text-xs"
                          title={log.dispositivo_origem}
                        >
                          {totemNameMap.get(log.dispositivo_origem) ||
                            log.dispositivo_origem ||
                            'Totem'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 text-xs">
                      {daySummary ? (
                        <div className="space-y-0.5">
                          <div className="font-bold text-slate-900 flex items-center gap-1">
                            <span>Trab: {daySummary.totalWorkedFormatted}</span>
                            {daySummary.isOpen && (
                              <span className="text-[10px] text-amber-600 font-normal bg-amber-50 px-1.5 rounded border border-amber-200">
                                em aberto
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Pausas: {daySummary.totalPauseFormatted}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 text-[11px]">
                      {log.geolocalizacao ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                          <Globe className="w-3 h-3 text-slate-400" />
                          <span>{log.geolocalizacao}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[10px]">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {isMaster ? (
                        <Link
                          to={`/admin?tab=lancamentos&funcionario=${log.funcionario_id}&data=${dateStr}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors border border-teal-200"
                          title="Corrigir ou lançar batida para este colaborador"
                        >
                          <FileEdit className="w-3 h-3" />
                          <span>Corrigir</span>
                        </Link>
                      ) : (
                        <span
                          className="text-[11px] text-slate-400 italic cursor-not-allowed"
                          title="Apenas perfil Master pode editar ou corrigir batidas"
                        >
                          Leitura
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* MOBILE LIST CARDS (<768px) */}
      <div className="md:hidden space-y-3">
        {logs.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-slate-400 text-xs">
            Nenhuma batida encontrada.
          </div>
        ) : (
          logs.map((log) => {
            const func = log.expand?.funcionario_id
            const nome = func?.nome || 'Colaborador'
            const horaFormatada = log.data_hora_servidor
              ? formatDateTime(log.data_hora_servidor, true)
              : '--:--'

            const tipoMeta = getTipoMeta(log.tipo)
            const dateStr = extractDateYMD(log.data_hora_servidor) || ''
            const dayKey = `${dateStr}___${log.funcionario_id}`
            const daySummary = dailySummaries.get(dayKey)

            return (
              <div
                key={log.id}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-teal-50 border border-teal-200 text-teal-700 font-bold flex items-center justify-center text-xs flex-shrink-0">
                      {nome.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 truncate">
                      <span className="font-bold text-slate-900 block truncate">{nome}</span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {func?.matricula}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${tipoMeta.bg} ${tipoMeta.text} ${tipoMeta.border}`}
                  >
                    {tipoMeta.label}
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-slate-600">
                  <span className="font-semibold text-slate-800">{horaFormatada}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      log.tipo_entrada === 'Facial'
                        ? 'bg-blue-50 text-blue-700'
                        : log.tipo_entrada === 'QR'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-purple-50 text-purple-700'
                    }`}
                  >
                    {log.tipo_entrada}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-slate-700 bg-slate-50 p-2 rounded-xl">
                  <Monitor className="w-3.5 h-3.5 text-teal-600" />
                  <span className="font-semibold">
                    {totemNameMap.get(log.dispositivo_origem) || log.dispositivo_origem}
                  </span>
                </div>

                {daySummary && (
                  <div className="p-2 bg-slate-50 rounded-xl flex items-center justify-between text-[11px] text-slate-700">
                    <span>
                      Trabalhado: <strong>{daySummary.totalWorkedFormatted}</strong>
                    </span>
                    <span>Pausas: {daySummary.totalPauseFormatted}</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-slate-400">
                    {log.origem_registro === 'manual' ? 'Lançamento Manual' : 'Automático'}
                  </span>
                  {isMaster ? (
                    <Link
                      to={`/admin?tab=lancamentos&funcionario=${log.funcionario_id}&data=${dateStr}`}
                      className="text-[11px] font-semibold text-teal-700 hover:underline flex items-center gap-1"
                    >
                      <FileEdit className="w-3 h-3" />
                      <span>Corrigir batida</span>
                    </Link>
                  ) : (
                    <span className="text-[10px] text-slate-400 italic">Somente leitura</span>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* PAGINATION */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Anterior</span>
          </button>

          <span className="text-xs text-slate-500 font-medium">
            Página <span className="font-bold text-slate-800">{page}</span> de{' '}
            <span className="font-bold text-slate-800">{totalPages}</span>
          </span>

          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <span>Próxima</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  )
}
