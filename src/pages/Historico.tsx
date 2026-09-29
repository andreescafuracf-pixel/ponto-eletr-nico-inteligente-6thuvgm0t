import { useState, useEffect, useMemo, useCallback } from 'react'
import pb from '@/lib/pocketbase/client'
import { useRealtime } from '@/hooks/use-realtime'
import type { PontoLog, Funcionario } from '@/types/ponto'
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
} from 'lucide-react'

export default function Historico() {
  const [logs, setLogs] = useState<PontoLog[]>([])
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [loading, setLoading] = useState(true)

  // Filters
  const todayStr = new Date().toISOString().split('T')[0]
  const [startDate, setStartDate] = useState<string>(todayStr)
  const [endDate, setEndDate] = useState<string>(todayStr)
  const [filterMetodo, setFilterMetodo] = useState<'Todos' | 'Facial' | 'QR'>('Todos')
  const [filterFuncionario, setFilterFuncionario] = useState<string>('Todos')

  // Pagination (25 per page)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalItems, setTotalItems] = useState(0)

  // Load all employees for filter dropdown
  useEffect(() => {
    pb.collection('funcionarios')
      .getFullList<Funcionario>({ sort: 'nome' })
      .then(setFuncionarios)
      .catch(console.warn)
  }, [])

  // Fetch ponto logs with filters and pagination
  const fetchLogs = useCallback(async () => {
    setLoading(true)
    try {
      const filterParts: string[] = []

      // Date range filter
      if (startDate) {
        filterParts.push(`data_hora_servidor >= "${startDate} 00:00:00"`)
      }
      if (endDate) {
        filterParts.push(`data_hora_servidor <= "${endDate} 23:59:59"`)
      }

      // Method filter
      if (filterMetodo !== 'Todos') {
        filterParts.push(`tipo_entrada = "${filterMetodo}"`)
      }

      // Employee filter
      if (filterFuncionario !== 'Todos') {
        filterParts.push(`funcionario_id = "${filterFuncionario}"`)
      }

      const filterQuery = filterParts.join(' && ')

      const res = await pb.collection('ponto_logs').getList<PontoLog>(page, 25, {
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
  }, [page, startDate, endDate, filterMetodo, filterFuncionario])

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

    // Unique employees present today
    const presentEmployees = new Set(
      logs
        .filter((l) => l.data_hora_servidor && l.data_hora_servidor.startsWith(todayStr))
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
        .filter((l) => l.funcionario_id === empId && l.data_hora_servidor?.startsWith(todayStr))
        .sort((a, b) => a.data_hora_servidor.localeCompare(b.data_hora_servidor))

      if (empLogs[0]) {
        const d = new Date(empLogs[0].data_hora_servidor)
        entranceMinutes.push(d.getHours() * 60 + d.getMinutes())
      }
    })

    let avgHora = '08:00'
    if (entranceMinutes.length > 0) {
      const avgMin = Math.round(entranceMinutes.reduce((a, b) => a + b, 0) / entranceMinutes.length)
      const h = String(Math.floor(avgMin / 60)).padStart(2, '0')
      const m = String(avgMin % 60).padStart(2, '0')
      avgHora = `${h}:${m}`
    }

    return {
      totalBatidas,
      presentesHoje,
      faltasHoje,
      avgHora,
    }
  }, [logs, totalItems, funcionarios, todayStr])

  // Export to CSV
  const handleExportCSV = async () => {
    try {
      // Fetch all matching records without pagination for full export
      const filterParts: string[] = []
      if (startDate) filterParts.push(`data_hora_servidor >= "${startDate} 00:00:00"`)
      if (endDate) filterParts.push(`data_hora_servidor <= "${endDate} 23:59:59"`)
      if (filterMetodo !== 'Todos') filterParts.push(`tipo_entrada = "${filterMetodo}"`)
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
        'Data e Hora Servidor',
        'Método de Entrada',
        'Dispositivo de Origem',
        'Geolocalização',
        'Status de Sincronização',
      ]

      const rows = allRecords.map((r) => {
        const f = r.expand?.funcionario_id
        const d = r.data_hora_servidor ? new Date(r.data_hora_servidor).toLocaleString('pt-BR') : ''
        return [
          `"${f?.nome || '—'}"`,
          `"${f?.matricula || '—'}"`,
          `"${f?.cargo || '—'}"`,
          `"${f?.setor || '—'}"`,
          `"${d}"`,
          `"${r.tipo_entrada}"`,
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
              Média de Entrada
            </span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl md:text-3xl font-black text-slate-900 mt-2 tabular-nums">
            {summaryMetrics.avgHora}
          </div>
          <span className="text-[11px] text-slate-400">Primeira marcação</span>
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
              <th className="py-3.5 px-4">Data e Hora (Servidor)</th>
              <th className="py-3.5 px-4">Método</th>
              <th className="py-3.5 px-4">Dispositivo Origem</th>
              <th className="py-3.5 px-4">Geolocalização</th>
              <th className="py-3.5 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Nenhuma batida registrada encontrada para os filtros selecionados.
                </td>
              </tr>
            ) : (
              logs.map((log) => {
                const func = log.expand?.funcionario_id
                const nome = func?.nome || 'Colaborador'
                const horaFormatada = log.data_hora_servidor
                  ? new Date(log.data_hora_servidor).toLocaleString('pt-BR')
                  : '--:--'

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
                            {func?.matricula || '—'}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-800 font-semibold tabular-nums">
                      {horaFormatada}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                          log.tipo_entrada === 'Facial'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {log.tipo_entrada === 'Facial' ? (
                          <Camera className="w-3.5 h-3.5" />
                        ) : (
                          <QrCode className="w-3.5 h-3.5" />
                        )}
                        <span>{log.tipo_entrada}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 font-mono text-[11px]">
                      {log.dispositivo_origem}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 text-[11px]">
                      {log.geolocalizacao ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                          <Globe className="w-3 h-3 text-slate-400" />
                          <span>{log.geolocalizacao}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          log.sincronizado
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            log.sincronizado ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                        <span>{log.sincronizado ? 'Sincronizado' : 'Offline'}</span>
                      </span>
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
              ? new Date(log.data_hora_servidor).toLocaleString('pt-BR')
              : '--:--'

            return (
              <div
                key={log.id}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-teal-50 border border-teal-200 text-teal-700 font-bold flex items-center justify-center text-xs">
                      {nome.charAt(0).toUpperCase()}
                    </div>
                    <span className="font-bold text-slate-900">{nome}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      log.tipo_entrada === 'Facial'
                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}
                  >
                    {log.tipo_entrada}
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-slate-600">
                  <span className="font-semibold">{horaFormatada}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                      log.sincronizado
                        ? 'text-emerald-700 bg-emerald-50'
                        : 'text-amber-700 bg-amber-50'
                    }`}
                  >
                    {log.sincronizado ? 'Sincronizado' : 'Offline'}
                  </span>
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
