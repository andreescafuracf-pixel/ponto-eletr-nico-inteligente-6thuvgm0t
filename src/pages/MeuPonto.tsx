import { useState, useEffect, useCallback } from 'react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import type { Funcionario, PontoLog } from '@/types/ponto'
import {
  FolhaFuncionarioSingle,
  buildDaysDataForEmployee,
  computeMonthlySummary,
} from '@/components/admin/FolhaFuncionarioSingle'
import {
  CalendarDays,
  Clock,
  FileSpreadsheet,
  History,
  Lock,
  Printer,
  RefreshCw,
  ShieldAlert,
  User,
  CheckCircle2,
  Calendar,
} from 'lucide-react'
import { formatDateTime } from '@/lib/dateUtils'
import { getTipoMeta } from '@/lib/pontoCalculo'
import { fetchSaldoAntigo } from '@/services/horasExtrasService'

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

export default function MeuPonto() {
  const { user, linkedFuncionarioId } = useAuth()
  const now = new Date()
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1)
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())

  const [loading, setLoading] = useState(true)
  const [funcionario, setFuncionario] = useState<Funcionario | null>(null)
  const [pontoLogs, setPontoLogs] = useState<PontoLog[]>([])
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'espelho' | 'historico'>('espelho')
  // Saldo de "Horas Extras Antigas" (equipamento anterior) — somente leitura
  const [saldoAntigoMinutos, setSaldoAntigoMinutos] = useState<number | null>(null)

  // Find linked funcionario for this user
  const loadFuncionarioAndLogs = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)

    try {
      let foundFunc: Funcionario | null = null

      // 1. Tenta pelo campo de vínculo direto funcionario_id se configurado
      if (linkedFuncionarioId) {
        try {
          foundFunc = await pb.collection('funcionarios').getOne<Funcionario>(linkedFuncionarioId)
        } catch {
          /* intentionally ignored */
        }
      }

      // 2. Se não encontrou, tenta buscar por email_corporativo do usuário autenticado
      if (!foundFunc && user?.email) {
        try {
          const list = await pb.collection('funcionarios').getList<Funcionario>(1, 1, {
            filter: `email_corporativo = "${user.email.toLowerCase()}"`,
          })
          if (list.items.length > 0) {
            foundFunc = list.items[0]
          }
        } catch {
          /* intentionally ignored */
        }
      }

      // 3. Fallback: buscar pelo nome do usuário
      if (!foundFunc && user?.name) {
        try {
          const list = await pb.collection('funcionarios').getList<Funcionario>(1, 1, {
            filter: `nome ~ "${user.name}"`,
          })
          if (list.items.length > 0) {
            foundFunc = list.items[0]
          }
        } catch {
          /* intentionally ignored */
        }
      }

      // Se ainda não encontrou e é o primeiro cadastro
      if (!foundFunc) {
        try {
          const list = await pb.collection('funcionarios').getList<Funcionario>(1, 1, {
            sort: 'created',
          })
          if (list.items.length > 0) {
            foundFunc = list.items[0]
          }
        } catch {
          /* intentionally ignored */
        }
      }

      setFuncionario(foundFunc)

      if (!foundFunc) {
        setLoading(false)
        return
      }

      // Carregar os logs de ponto do mês deste funcionário
      // Intervalo UTC para o mês em Brasília (UTC-3)
      const startMs = Date.UTC(selectedYear, selectedMonth - 1, 1, 3, 0, 0)
      const lastDay = new Date(selectedYear, selectedMonth, 0).getDate()
      const endMs =
        Date.UTC(selectedYear, selectedMonth - 1, lastDay, 3, 0, 0) + 24 * 60 * 60 * 1000 - 1

      const startUtcStr = new Date(startMs).toISOString().replace('T', ' ').slice(0, 19)
      const endUtcStr = new Date(endMs).toISOString().replace('T', ' ').slice(0, 19)

      const logsRes = await pb.collection('ponto_logs').getList<PontoLog>(1, 500, {
        filter: `funcionario_id = "${foundFunc.id}" && data_hora_servidor >= "${startUtcStr}" && data_hora_servidor <= "${endUtcStr}"`,
        sort: 'data_hora_servidor',
      })

      setPontoLogs(logsRes.items)

      // Saldo de horas extras antigas do período (somente leitura para o colaborador)
      fetchSaldoAntigo(foundFunc.id, selectedYear, selectedMonth)
        .then((rec) => setSaldoAntigoMinutos(rec ? rec.saldo_minutos : null))
        .catch(() => setSaldoAntigoMinutos(null))
    } catch (err: any) {
      console.error('Erro ao carregar Meu Ponto:', err)
      setErrorMsg('Não foi possível carregar os registros de ponto.')
    } finally {
      setLoading(false)
    }
  }, [linkedFuncionarioId, user?.email, user?.name, selectedMonth, selectedYear])

  useEffect(() => {
    loadFuncionarioAndLogs()
  }, [loadFuncionarioAndLogs])

  const emptyTotemMap = new Map<string, string>()
  const daysData = funcionario
    ? buildDaysDataForEmployee(selectedYear, selectedMonth, pontoLogs, emptyTotemMap)
    : []

  const summary = computeMonthlySummary(daysData)

  const handlePrint = () => {
    window.print()
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-sm">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <span>Meu Ponto</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
                  Somente Leitura
                </span>
              </h1>
              <p className="text-xs text-slate-500">
                Consulte seu espelho mensal e histórico pessoal de registros de ponto
              </p>
            </div>
          </div>
        </div>

        {/* Month selector & actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-sm text-xs">
            <CalendarDays className="w-4 h-4 text-slate-400 ml-1.5" />
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(parseInt(e.target.value, 10))}
              className="px-2 py-1 bg-transparent font-semibold text-slate-800 focus:outline-none"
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
              className="px-2 py-1 bg-transparent font-semibold text-slate-800 focus:outline-none"
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={loadFuncionarioAndLogs}
            disabled={loading}
            className="p-2 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
            title="Recarregar"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handlePrint}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-transform active:scale-95"
          >
            <Printer className="w-3.5 h-3.5 text-teal-400" />
            <span>Imprimir / Salvar PDF</span>
          </button>
        </div>
      </div>

      {/* Tabs Switch */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 no-print">
        <button
          onClick={() => setActiveTab('espelho')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'espelho'
              ? 'bg-teal-600 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Espelho do Mês (Folha)</span>
        </button>

        <button
          onClick={() => setActiveTab('historico')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'historico'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Meu Histórico de Batidas</span>
        </button>
      </div>

      {/* Info notice: read-only access */}
      <div className="p-3.5 bg-slate-100 border border-slate-200 rounded-2xl flex items-center gap-3 text-xs text-slate-700 no-print">
        <div className="w-8 h-8 rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center flex-shrink-0">
          <Lock className="w-4 h-4" />
        </div>
        <div>
          <span className="font-bold block">Acesso de Colaborador (Somente Leitura)</span>
          <span className="text-slate-600">
            Você está visualizando seu próprio espelho e histórico pessoal. Para correções, ajustes
            de horários ou lançamentos retroativos, procure o gestor ou departamento de RH.
          </span>
        </div>
      </div>

      {/* Loading state */}
      {loading ? (
        <div className="p-16 text-center bg-white rounded-2xl border border-slate-200">
          <RefreshCw className="w-8 h-8 text-teal-600 animate-spin mx-auto mb-3" />
          <p className="text-xs text-slate-500 font-medium">Carregando seu espelho de ponto...</p>
        </div>
      ) : !funcionario ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200">
          <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto mb-3" />
          <h3 className="font-bold text-sm text-slate-900 mb-1">
            Nenhum colaborador vinculado a este usuário
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto mb-4">
            Sua conta de usuário ({user?.email}) ainda não possui um cadastro de funcionário
            correspondente. Solicite ao administrador ou RH a vinculação do seu cadastro.
          </p>
        </div>
      ) : activeTab === 'espelho' ? (
        <div className="space-y-6">
          {/* Summary Mini Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 no-print">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                Total Trabalhado
              </span>
              <div className="text-2xl font-black text-emerald-600 mt-1 tabular-nums">
                {summary.totalHoursFormatted}h
              </div>
              <span className="text-[11px] text-slate-400">
                {summary.workedDaysCount} dias com registro no mês
              </span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                Total de Pausas
              </span>
              <div className="text-2xl font-black text-slate-800 mt-1 tabular-nums">
                {summary.totalPauseFormatted}h
              </div>
              <span className="text-[11px] text-slate-400">Intervalos de almoço / descanso</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                Dias sem Registro (Úteis)
              </span>
              <div className="text-2xl font-black text-rose-600 mt-1 tabular-nums">
                {summary.faltasCount}
              </div>
              <span className="text-[11px] text-slate-400">Dias úteis sem batidas cadastradas</span>
            </div>
          </div>

          {/* Printable Sheet */}
          <FolhaFuncionarioSingle
            funcionario={funcionario}
            year={selectedYear}
            month={selectedMonth}
            daysData={daysData}
            allowInlineEdit={false}
            isAdmin={false}
            horasExtrasAntigasMinutos={saldoAntigoMinutos}
            temRegistroAntigo={saldoAntigoMinutos !== null}
          />
        </div>
      ) : (
        /* Histórico Pessoal */
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-700">
              <span className="font-semibold">
                Histórico de batidas de {funcionario.nome} ({pontoLogs.length} registros no mês)
              </span>
              <span className="text-slate-500 font-mono text-[11px]">
                {MONTH_NAMES[selectedMonth - 1]} / {selectedYear}
              </span>
            </div>

            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Data e Hora</th>
                  <th className="py-3 px-4">Método</th>
                  <th className="py-3 px-4">Dispositivo</th>
                  <th className="py-3 px-4">Origem</th>
                  <th className="py-3 px-4">Justificativa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pontoLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-400">
                      Nenhuma batida registrada neste período.
                    </td>
                  </tr>
                ) : (
                  [...pontoLogs].reverse().map((log) => {
                    const tipoMeta = getTipoMeta(log.tipo)
                    const dStr = log.data_hora_servidor
                      ? formatDateTime(log.data_hora_servidor, true)
                      : '—'

                    return (
                      <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${tipoMeta.bg} ${tipoMeta.text} ${tipoMeta.border}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${tipoMeta.dot}`} />
                            <span>{tipoMeta.label}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800 tabular-nums">
                          {dStr}
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                            {log.tipo_entrada}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                          {log.dispositivo_origem || '—'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              log.origem_registro === 'manual'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {log.origem_registro === 'manual' ? 'Manual' : 'Automático'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                          {log.justificativa ? (
                            <span className="italic">{log.justificativa}</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
