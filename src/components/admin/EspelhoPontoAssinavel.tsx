import { useState, useEffect, useMemo, useCallback } from 'react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import type { Funcionario, PontoLog, PontoTipo, TotemDevice } from '@/types/ponto'
import { getTipoMeta } from '@/lib/pontoCalculo'
import { getLabelTipo, type SlotReordenado } from '@/lib/reordenarBatidas'
import { localToUTCISO, getLocalMonthUTCRange } from '@/lib/dateUtils'
import { fetchTotems } from '@/services/pontoService'
import {
  Printer,
  Calendar,
  User,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Edit2,
  Users,
  CheckSquare,
  Square,
  Lock,
  FileCheck2,
} from 'lucide-react'
import {
  InlineEditPontoModal,
  type InlineEditTarget,
} from '@/components/admin/InlineEditPontoModal'
import {
  FolhaFuncionarioSingle,
  buildDaysDataForEmployee,
  computeMonthlySummary,
  type DayRowData,
} from '@/components/admin/FolhaFuncionarioSingle'
import { DoubleConfirmModal, type DoubleConfirmAction } from '@/components/admin/DoubleConfirmModal'
import {
  HorasExtrasAntigasModal,
  type HorasExtrasAntigasTarget,
} from '@/components/admin/HorasExtrasAntigasModal'
import {
  fetchSaldosAntigosByPeriodo,
  saveSaldoAntigo,
  type HorasExtrasAntigasRecord,
} from '@/services/horasExtrasService'
import {
  FeriadoJustificativaModal,
  type FeriadoJustificativaTarget,
} from '@/components/admin/FeriadoJustificativaModal'
import {
  fetchFeriadosByMonth,
  saveFeriado,
  deleteFeriado,
  type FeriadoRecord,
} from '@/services/feriadosService'
import { MONTH_NAMES_PT } from '@/components/admin/monthNames'
import { formatSignedMinutes } from '@/lib/saldoHoras'
import {
  CargaHorariaSemanalModal,
  type CargaHorariaTarget,
} from '@/components/admin/CargaHorariaSemanalModal'
import { saveCargaHorariaSemanal } from '@/services/cargaHorariaService'

interface EspelhoPontoProps {
  initialFuncionarioId?: string
  initialMonth?: number
  initialYear?: number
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

  const { user, isAdmin } = useAuth()
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [totems, setTotems] = useState<TotemDevice[]>([])
  const [logs, setLogs] = useState<PontoLog[]>([])
  const [loading, setLoading] = useState(false)
  const [feedbackMessage, setFeedbackMessage] = useState<{
    type: 'success' | 'error' | 'warning'
    text: string
  } | null>(null)

  // Mode: 'individual' vs 'lote'
  const [viewMode, setViewMode] = useState<'individual' | 'lote'>('individual')
  // Checkbox selection of employee IDs for batch generation
  const [selectedBatchIds, setSelectedBatchIds] = useState<Set<string>>(new Set())

  // Inline edit modal state
  const [editingTarget, setEditingTarget] = useState<InlineEditTarget | null>(null)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)

  // Double confirmation modal state for admin actions
  const [doubleConfirmAction, setDoubleConfirmAction] = useState<DoubleConfirmAction | null>(null)
  const [isDoubleConfirmOpen, setIsDoubleConfirmOpen] = useState(false)

  // ===== Horas Extras Antigas (saldo do equipamento anterior) =====
  const [saldosAntigos, setSaldosAntigos] = useState<Map<string, HorasExtrasAntigasRecord>>(
    new Map(),
  )
  const [horasExtrasTarget, setHorasExtrasTarget] = useState<HorasExtrasAntigasTarget | null>(null)
  const [isHorasExtrasOpen, setIsHorasExtrasOpen] = useState(false)
  const [horasExtrasFuncionarioId, setHorasExtrasFuncionarioId] = useState<string | null>(null)

  // ===== Carga Horária Semanal (jornada contratual fixa do colaborador) =====
  const [cargaHorariaTarget, setCargaHorariaTarget] = useState<CargaHorariaTarget | null>(null)
  const [isCargaHorariaOpen, setIsCargaHorariaOpen] = useState(false)
  const [cargaHorariaFuncionarioId, setCargaHorariaFuncionarioId] = useState<string | null>(null)

  // ===== Feriados do mês (coleção `feriados`, por data YMD, empresa inteira) =====
  const [feriadosByDate, setFeriadosByDate] = useState<Map<string, FeriadoRecord>>(new Map())
  const [feriadoTarget, setFeriadoTarget] = useState<FeriadoJustificativaTarget | null>(null)
  const [feriadoRow, setFeriadoRow] = useState<DayRowData | null>(null)
  const [isFeriadoOpen, setIsFeriadoOpen] = useState(false)
  const [feriadoErro, setFeriadoErro] = useState<string | null>(null)

  // Recarrega os feriados sempre que o mês/ano do espelho muda
  useEffect(() => {
    let cancelled = false
    fetchFeriadosByMonth(selectedYear, selectedMonth)
      .then((records) => {
        if (cancelled) return
        const map = new Map<string, FeriadoRecord>()
        for (const r of records) map.set(r.data, r)
        setFeriadosByDate(map)
      })
      .catch((err) => {
        console.warn('Erro ao carregar feriados do mês:', err)
        if (!cancelled) setFeriadosByDate(new Map())
      })
    return () => {
      cancelled = true
    }
  }, [selectedYear, selectedMonth])

  // Carrega os saldos antigos de todos os colaboradores do período selecionado
  useEffect(() => {
    let cancelled = false
    fetchSaldosAntigosByPeriodo(selectedYear, selectedMonth).then((map) => {
      if (!cancelled) setSaldosAntigos(map)
    })
    return () => {
      cancelled = true
    }
  }, [selectedYear, selectedMonth])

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
        // Initialize batch selection with all active employees by default
        const activeIds = funcs.filter((f) => f.ativo).map((f) => f.id)
        setSelectedBatchIds(new Set(activeIds))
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

  // Active employees
  const activeFuncionarios = useMemo(() => {
    return funcionarios.filter((f) => f.ativo)
  }, [funcionarios])

  // Fetch month logs for all or single employee depending on mode
  const fetchMonthLogs = useCallback(async () => {
    setLoading(true)
    try {
      const { start: startStr, end: endStr } = getLocalMonthUTCRange(selectedYear, selectedMonth)

      if (viewMode === 'lote') {
        // Fetch all logs in the month for all employees
        const records = await pb.collection('ponto_logs').getFullList<PontoLog>({
          filter: `data_hora_servidor >= "${startStr}" && data_hora_servidor <= "${endStr}"`,
          sort: 'data_hora_servidor',
          requestKey: null,
        })
        setLogs(records)
      } else {
        if (!selectedFuncionarioId) {
          setLogs([])
          return
        }
        const records = await pb.collection('ponto_logs').getFullList<PontoLog>({
          filter: `funcionario_id = "${selectedFuncionarioId}" && data_hora_servidor >= "${startStr}" && data_hora_servidor <= "${endStr}"`,
          sort: 'data_hora_servidor',
          requestKey: null,
        })
        setLogs(records)
      }
    } catch (err) {
      console.warn('Erro ao carregar batidas para o espelho:', err)
      setLogs([])
    } finally {
      setLoading(false)
    }
  }, [selectedFuncionarioId, selectedYear, selectedMonth, viewMode])

  useEffect(() => {
    fetchMonthLogs()
  }, [fetchMonthLogs])

  // Group logs by employee ID
  const logsByEmployeeId = useMemo(() => {
    const map = new Map<string, PontoLog[]>()
    for (const log of logs) {
      const arr = map.get(log.funcionario_id) || []
      arr.push(log)
      map.set(log.funcionario_id, arr)
    }
    return map
  }, [logs])

  // Single selected employee object
  const selectedFuncionario = useMemo(() => {
    return funcionarios.find((f) => f.id === selectedFuncionarioId) || null
  }, [funcionarios, selectedFuncionarioId])

  // Days data for single selected employee
  const singleEmployeeDaysData = useMemo<DayRowData[]>(() => {
    if (!selectedFuncionarioId) return []
    const empLogs = viewMode === 'lote' ? logsByEmployeeId.get(selectedFuncionarioId) || [] : logs
    return buildDaysDataForEmployee(
      selectedYear,
      selectedMonth,
      empLogs,
      totemNameMap,
      feriadosByDate,
    )
  }, [
    selectedYear,
    selectedMonth,
    selectedFuncionarioId,
    viewMode,
    logs,
    logsByEmployeeId,
    totemNameMap,
    feriadosByDate,
  ])

  // List of employees to render in batch mode
  const batchEmployeesToRender = useMemo(() => {
    return funcionarios.filter((f) => selectedBatchIds.has(f.id))
  }, [funcionarios, selectedBatchIds])

  // Opens the Horas Extras Antigas modal for a specific employee (admin only)
  const handleOpenHorasExtras = useCallback(
    (funcionario: Funcionario) => {
      if (!isAdmin) {
        handleNonAdminBlocked()
        return
      }
      const rec = saldosAntigos.get(funcionario.id)
      // Horas atuais do mês (calculadas dos logs já carregados)
      const empLogs =
        viewMode === 'lote'
          ? logsByEmployeeId.get(funcionario.id) || []
          : funcionario.id === selectedFuncionarioId
            ? logs
            : []
      const empDaysData = buildDaysDataForEmployee(
        selectedYear,
        selectedMonth,
        empLogs,
        totemNameMap,
        feriadosByDate,
      )
      const summary = computeMonthlySummary(empDaysData)
      setHorasExtrasFuncionarioId(funcionario.id)
      setHorasExtrasTarget({
        funcionarioNome: funcionario.nome || 'Colaborador',
        matricula: funcionario.matricula || '—',
        periodoLabel: `${MONTH_NAMES_PT[(selectedMonth - 1) as number]} de ${selectedYear}`,
        currentMinutes: rec ? rec.saldo_minutos : 0,
        horasAtuaisMinutos: summary.workedMinutesTotal,
        hasExistingRecord: !!rec,
      })
      setIsHorasExtrasOpen(true)
    },
    [
      isAdmin,
      saldosAntigos,
      viewMode,
      logsByEmployeeId,
      selectedFuncionarioId,
      logs,
      selectedYear,
      selectedMonth,
      totemNameMap,
      feriadosByDate,
    ],
  )

  // Persist the saldo after the double confirmation modal is accepted
  const handleSaveHorasExtras = useCallback(
    async (saldoMinutos: number) => {
      const funcionarioId = horasExtrasFuncionarioId
      if (!funcionarioId) return
      const funcionario = funcionarios.find((f) => f.id === funcionarioId) || selectedFuncionario
      if (!funcionario) return

      return new Promise<void>((resolve) => {
        const actionName = saldosAntigos.get(funcionarioId)
          ? 'Alteração de Saldo'
          : 'Lançamento de Saldo'
        setDoubleConfirmAction({
          title: `Confirmar ${actionName} de Horas Extras Antigas?`,
          description:
            'O saldo do equipamento anterior será consolidado com as horas atuais do mês no espelho e na folha impressa.',
          details: [
            { label: 'Colaborador', value: funcionario.nome || '—' },
            {
              label: 'Período',
              value: `${MONTH_NAMES_PT[(selectedMonth - 1) as number]} de ${selectedYear}`,
            },
            { label: 'Saldo Informado', value: formatSignedMinutes(saldoMinutos) },
            {
              label: 'Administrador Responsável',
              value: (user && (user.email || user.name)) || 'admin',
            },
          ],
          confirmText: 'Confirmar e Gravar na Auditoria',
          variant: 'primary',
          onConfirm: async () => {
            await saveSaldoAntigo({
              funcionario,
              year: selectedYear,
              month: selectedMonth,
              saldoMinutos,
              registradoPor: (user && (user.email || user.name)) || 'admin',
            })
            const map = await fetchSaldosAntigosByPeriodo(selectedYear, selectedMonth)
            setSaldosAntigos(map)
            setFeedbackMessage({
              type: 'success',
              text: `Horas Extras Antigas salvas (${formatSignedMinutes(
                saldoMinutos,
              )}) para ${funcionario.nome}. Saldo Final atualizado no espelho e na impressão.`,
            })
            resolve()
          },
        })
        setIsDoubleConfirmOpen(true)
      })
    },
    [
      horasExtrasFuncionarioId,
      funcionarios,
      selectedFuncionario,
      saldosAntigos,
      selectedYear,
      selectedMonth,
      user,
    ],
  )

  // Opens the Carga Horária Semanal modal for a specific employee (admin only)
  const handleOpenCargaHoraria = useCallback(
    (funcionario: Funcionario) => {
      if (!isAdmin) {
        handleNonAdminBlocked()
        return
      }
      const empLogs =
        viewMode === 'lote'
          ? logsByEmployeeId.get(funcionario.id) || []
          : funcionario.id === selectedFuncionarioId
            ? logs
            : []
      const empDaysData = buildDaysDataForEmployee(
        selectedYear,
        selectedMonth,
        empLogs,
        totemNameMap,
        feriadosByDate,
      )
      const summary = computeMonthlySummary(empDaysData)
      const antigas = saldosAntigos.get(funcionario.id)?.saldo_minutos ?? 0
      setCargaHorariaFuncionarioId(funcionario.id)
      setCargaHorariaTarget({
        funcionarioNome: funcionario.nome || 'Colaborador',
        matricula: funcionario.matricula || '—',
        currentHoras: funcionario.carga_horaria_semanal ?? null,
        horasAtuaisMinutos: summary.workedMinutesTotal,
        horasExtrasAntigasMinutos: antigas,
        year: selectedYear,
        month: selectedMonth,
      })
      setIsCargaHorariaOpen(true)
    },
    [
      isAdmin,
      saldosAntigos,
      viewMode,
      logsByEmployeeId,
      selectedFuncionarioId,
      logs,
      selectedYear,
      selectedMonth,
      totemNameMap,
      feriadosByDate,
    ],
  )

  // Persist the carga horária semanal after double confirmation (audited)
  const handleSaveCargaHoraria = useCallback(
    async (cargaHoras: number) => {
      const funcionarioId = cargaHorariaFuncionarioId
      if (!funcionarioId) return
      const funcionario = funcionarios.find((f) => f.id === funcionarioId) || selectedFuncionario
      if (!funcionario) return

      return new Promise<void>((resolve) => {
        const temValorAnterior = !!funcionario.carga_horaria_semanal
        setDoubleConfirmAction({
          title: `Confirmar ${temValorAnterior ? 'Alteração' : 'Lançamento'} de Carga Horária Semanal?`,
          description:
            'A jornada contratual semanal do colaborador será atualizada no cadastro e usada no cálculo do banco de horas do espelho (e na folha impressa).',
          details: [
            { label: 'Colaborador', value: funcionario.nome || '—' },
            {
              label: 'Carga Semanal',
              value: `${String(Math.floor(cargaHoras)).padStart(2, '0')}:${String(
                Math.round((cargaHoras % 1) * 60),
              ).padStart(2, '0')}`,
            },
            {
              label: 'Valor Anterior',
              value: funcionario.carga_horaria_semanal
                ? `${formatSignedMinutes(funcionario.carga_horaria_semanal * 60)}/semana`
                : 'não informada (padrão 44h)',
            },
            {
              label: 'Administrador Responsável',
              value: (user && (user.email || user.name)) || 'admin',
            },
          ],
          confirmText: 'Confirmar e Gravar na Auditoria',
          variant: 'primary',
          onConfirm: async () => {
            const updated = await saveCargaHorariaSemanal(
              funcionario,
              cargaHoras,
              (user && (user.email || user.name)) || 'admin',
            )
            setFuncionarios((prev) => prev.map((f) => (f.id === updated.id ? updated : f)))
            setFeedbackMessage({
              type: 'success',
              text: `Carga Horária Semanal de ${funcionario.nome} atualizada para ${updated.carga_horaria_semanal}h. Banco de horas recalculado no espelho e na impressão.`,
            })
            resolve()
          },
        })
        setIsDoubleConfirmOpen(true)
      })
    },
    [cargaHorariaFuncionarioId, funcionarios, selectedFuncionario, user],
  )

  const handlePrint = () => {
    window.print()
  }

  // Abre o modal de justificativa para marcar/desmarcar feriado (somente admin;
  // não-admin vê o badge estático — tratado na própria folha)
  const handleToggleFeriado = useCallback(
    (row: DayRowData, feriado: FeriadoRecord | null) => {
      if (!isAdmin) {
        handleNonAdminBlocked()
        return
      }
      setFeriadoErro(null)
      setFeriadoRow(row)
      setFeriadoTarget({
        dateStr: row.dateStr,
        isFeriado: !!feriado,
        currentJustificativa: feriado?.justificativa || '',
        periodoLabel: `${MONTH_NAMES_PT[(selectedMonth - 1) as number]} de ${selectedYear}`,
      })
      setIsFeriadoOpen(true)
    },
    [isAdmin, selectedMonth, selectedYear],
  )

  // Persiste marcar/desmarcar feriado após a dupla confirmação (ação auditada)
  const handleConfirmFeriado = useCallback(
    async (justificativa: string) => {
      const target = feriadoTarget
      if (!target) return
      const dateStr = target.dateStr
      const dataLabel = dateStr.split('-').reverse().join('/')
      const adminLabel = (user && (user.email || user.name)) || 'admin'

      return new Promise<void>((resolve) => {
        setDoubleConfirmAction({
          title: target.isFeriado
            ? `Confirmar DESMARCAR o feriado de ${dataLabel}?`
            : `Confirmar MARCAR ${dataLabel} como feriado?`,
          description: target.isFeriado
            ? 'O dia voltará a contar como dia útil e volta a gerar falta quando não houver batidas, para todos os colaboradores.'
            : 'O dia deixará de contar como falta e sairá da carga esperada do mês (dias úteis) de todos os colaboradores.',
          details: [
            { label: 'Data', value: dataLabel },
            {
              label: 'Ação',
              value: target.isFeriado ? 'Desmarcar feriado' : 'Marcar como feriado',
            },
            { label: 'Justificativa', value: justificativa },
            { label: 'Administrador Responsável', value: adminLabel },
          ],
          confirmText: 'Confirmar e Gravar na Auditoria',
          variant: target.isFeriado ? 'danger' : 'primary',
          onConfirm: async () => {
            if (target.isFeriado) {
              const rec = feriadosByDate.get(dateStr)
              if (rec) await deleteFeriado(rec.id)
            } else {
              await saveFeriado({
                dateStr,
                justificativa,
                registradoPor: adminLabel,
              })
            }
            const records = await fetchFeriadosByMonth(selectedYear, selectedMonth)
            const map = new Map<string, FeriadoRecord>()
            for (const r of records) map.set(r.data, r)
            setFeriadosByDate(map)
            setFeedbackMessage({
              type: 'success',
              text: target.isFeriado
                ? `Feriado de ${dataLabel} desmarcado. O dia voltou a contar normalmente (falta/dia útil/carga esperada).`
                : `Dia ${dataLabel} marcado como feriado. Ele deixou de contar falta e reduziu a carga esperada do mês.`,
            })
            resolve()
          },
        })
        setIsDoubleConfirmOpen(true)
      })
    },
    [feriadoTarget, feriadosByDate, selectedYear, selectedMonth, user],
  )

  const handleCloseFeriadoModal = () => {
    if (feriadoErro) setFeriadoErro(null)
    setIsFeriadoOpen(false)
    setFeriadoTarget(null)
    setFeriadoRow(null)
  }

  // Toggle selection for a single employee in batch
  const toggleBatchEmployee = (id: string) => {
    setSelectedBatchIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  // Select all / deselect all
  const selectAllBatchEmployees = () => {
    setSelectedBatchIds(new Set(funcionarios.map((f) => f.id)))
  }

  const selectOnlyActiveBatchEmployees = () => {
    setSelectedBatchIds(new Set(activeFuncionarios.map((f) => f.id)))
  }

  const clearBatchSelection = () => {
    setSelectedBatchIds(new Set())
  }

  const handleNonAdminBlocked = () => {
    setFeedbackMessage({
      type: 'warning',
      text: 'Apenas administradores podem editar a folha de ponto e lançar batidas.',
    })
  }

  // Open inline edit modal for a slot
  const handleOpenInlineEdit = (
    row: DayRowData,
    tipo: PontoTipo,
    tipoLabel: string,
    existingEntry: { time: string; manual: boolean; justif?: string; log?: PontoLog } | null,
  ) => {
    if (!isAdmin) {
      handleNonAdminBlocked()
      return
    }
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
      entradaLogId: row.entrada?.log?.id || null,
      pausaInicioLogId: row.pausaInicio?.log?.id || null,
      pausaFimLogId: row.pausaFim?.log?.id || null,
      saidaLogId: row.saida?.log?.id || null,
    }
    setEditingTarget(target)
    setIsEditModalOpen(true)
  }

  // Save inline edit (create or update) WITH DOUBLE CONFIRMATION FOR ADMIN.
  // Ordem cronológica: grava a batida com o tipoFinal definido pela posição
  // real do horário no ciclo do dia (ajuste aprovado pelo usuário).
  const executeSaveInlineEdit = async (params: {
    tipo: PontoTipo
    dateStr: string
    newTime: string
    justificativa: string
    existingLogId?: string
    tipoFinal?: PontoTipo
    /** Reclassificações de batidas existentes (mantém justificativa, Manual (*) e registrado_por). */
    relabels?: { logId?: string; hora: string; tipoAnterior?: PontoTipo; tipoNovo: PontoTipo }[]
  }) => {
    if (!selectedFuncionarioId) return
    const adminEmail = (user && (user.email || (user as any).username)) || 'admin'
    const utcDateTime = localToUTCISO(params.dateStr, params.newTime)
    const tipoGravado = params.tipoFinal || params.tipo

    // Reclassificação cronológica: batidas já gravadas que mudaram de rótulo
    // recebem UPDATE preservando justificativa, tipo_entrada Manual, marca
    // (*) e registrado_por — nada é apagado nem recriado.
    if (params.relabels?.length) {
      for (const relabel of params.relabels) {
        if (!relabel.logId) continue
        const updated = await pb.collection('ponto_logs').update<PontoLog>(relabel.logId, {
          tipo: relabel.tipoNovo,
          tipo_entrada: 'Manual',
          origem_registro: 'manual',
          registrado_por: adminEmail,
        })
        setLogs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)))
      }
    }

    if (params.existingLogId) {
      const updated = await pb.collection('ponto_logs').update<PontoLog>(params.existingLogId, {
        data_hora_servidor: utcDateTime,
        data_hora_cliente: utcDateTime,
        tipo_entrada: 'Manual',
        tipo: tipoGravado,
        origem_registro: 'manual',
        justificativa: params.justificativa,
        registrado_por: adminEmail,
      })

      setLogs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)))
    } else {
      const localId = `manual-inline-${selectedFuncionarioId}-${params.dateStr}-${tipoGravado}-${Date.now()}`
      const created = await pb.collection('ponto_logs').create<PontoLog>({
        funcionario_id: selectedFuncionarioId,
        data_hora_servidor: utcDateTime,
        data_hora_cliente: utcDateTime,
        tipo_entrada: 'Manual',
        tipo: tipoGravado,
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

    const meta = getTipoMeta(tipoGravado)
    const reclassificadas = params.relabels?.filter((r) => r.logId) || []
    setFeedbackMessage({
      type: 'success',
      text:
        `Horário de ${meta.label} (${params.newTime}) atualizado com sucesso no dia ${params.dateStr.split('-').reverse().join('/')}.` +
        (reclassificadas.length
          ? ` ${reclassificadas.length} batida(s) existente(s) reclassificada(s) pela ordem cronológica: ${reclassificadas
              .map((r) => `${r.hora} → ${getLabelTipo(r.tipoNovo)}`)
              .join(', ')}. Registrado na auditoria.`
          : ' Registrado na auditoria.'),
    })

    fetchMonthLogs()
  }

  const handleRequestSaveInlineEdit = (params: {
    tipo: PontoTipo
    dateStr: string
    newTime: string
    justificativa: string
    existingLogId?: string
    tipoFinal?: PontoTipo
    sequenciaFinal?: SlotReordenado[]
    resumoSequencia?: string
    relabels?: { logId?: string; hora: string; tipoAnterior?: PontoTipo; tipoNovo: PontoTipo }[]
  }): Promise<void> => {
    return new Promise((resolve, reject) => {
      const meta = getTipoMeta(params.tipoFinal || params.tipo)
      const actionName = params.existingLogId ? 'Alteração de Horário' : 'Novo Lançamento na Folha'
      const reclassificadas = (params.relabels || []).filter((r) => r.logId)
      const details: { label: string; value: string }[] = [
        { label: 'Colaborador', value: selectedFuncionario?.nome || '—' },
        { label: 'Data', value: params.dateStr.split('-').reverse().join('/') },
        { label: 'Tipo de Batida', value: meta.label },
        { label: 'Novo Horário', value: params.newTime },
      ]
      if (params.resumoSequencia) {
        details.push({ label: 'Ordem Cronológica do Dia', value: params.resumoSequencia })
      }
      if (reclassificadas.length) {
        details.push({
          label: 'Reclassificação (nada é apagado)',
          value: reclassificadas
            .map((r) => `${r.hora}: ${getLabelTipo(r.tipoAnterior)} → ${getLabelTipo(r.tipoNovo)}`)
            .join(' · '),
        })
      }
      details.push(
        { label: 'Justificativa', value: params.justificativa },
        {
          label: 'Administrador Responsável',
          value: (user && (user.email || user.name)) || 'admin',
        },
      )
      setDoubleConfirmAction({
        title: `Confirmar ${actionName}?`,
        description: `Você está alterando o ponto de ${selectedFuncionario?.nome || 'colaborador'}.`,
        details,
        confirmText: 'Confirmar e Gravar na Auditoria',
        variant: 'primary',
        onConfirm: async () => {
          await executeSaveInlineEdit(params)
          resolve()
        },
        // Correção do bug "Salvando...": se o admin cancelar a dupla confirmação,
        // a Promise é rejeitada de forma controlada para destravar o botão do modal.
        onCancel: () => reject(new Error('CANCELADO_PELO_USUARIO')),
      })
      setIsDoubleConfirmOpen(true)
    })
  }

  // Lançar intervalo de 1h (colaborador não bateu o intervalo): grava o par
  // pausa_inicio + pausa_fim com a mesma auditoria dos lançamentos manuais.
  const executeSaveIntervalo = async (params: {
    dateStr: string
    pausaInicio: string
    pausaFim: string
    justificativa: string
  }) => {
    if (!selectedFuncionarioId) return
    const adminEmail = (user && (user.email || (user as any).username)) || 'admin'

    const created: PontoLog[] = []
    for (const tipo of ['pausa_inicio', 'pausa_fim'] as const) {
      const newTime = tipo === 'pausa_inicio' ? params.pausaInicio : params.pausaFim
      const utcDateTime = localToUTCISO(params.dateStr, newTime)
      const localId = `manual-inline-intervalo-${selectedFuncionarioId}-${params.dateStr}-${tipo}-${Date.now()}`
      const log = await pb.collection('ponto_logs').create<PontoLog>({
        funcionario_id: selectedFuncionarioId,
        data_hora_servidor: utcDateTime,
        data_hora_cliente: utcDateTime,
        tipo_entrada: 'Manual',
        tipo,
        dispositivo_origem: 'painel-admin-espelho-inline-intervalo',
        geolocalizacao: 'Lançamento Intervalo Espelho de Ponto',
        sincronizado: true,
        local_id: localId,
        origem_registro: 'manual',
        justificativa: params.justificativa,
        registrado_por: adminEmail,
      })
      created.push(log)
      setLogs((prev) => [...prev, log])
    }

    setFeedbackMessage({
      type: 'success',
      text: `Intervalo de ${params.pausaInicio} a ${params.pausaFim} lançado no dia ${params.dateStr.split('-').reverse().join('/')} (Saída e Retorno do Intervalo). Justificativa aplicada às duas batidas e registrada na auditoria.`,
    })

    fetchMonthLogs()
    return created
  }

  const handleRequestSaveIntervalo = (params: {
    dateStr: string
    pausaInicio: string
    pausaFim: string
    justificativa: string
  }): Promise<void> => {
    return new Promise((resolve, reject) => {
      setDoubleConfirmAction({
        title: 'Confirmar lançamento do intervalo?',
        description: `Serão gravadas duas batidas para ${selectedFuncionario?.nome || 'colaborador'}: Saída do Intervalo e Retorno do Intervalo.`,
        details: [
          { label: 'Colaborador', value: selectedFuncionario?.nome || '—' },
          { label: 'Data', value: params.dateStr.split('-').reverse().join('/') },
          { label: 'Saída do Intervalo', value: params.pausaInicio },
          { label: 'Retorno do Intervalo', value: params.pausaFim },
          { label: 'Justificativa', value: params.justificativa },
          {
            label: 'Administrador Responsável',
            value: (user && (user.email || user.name)) || 'admin',
          },
        ],
        confirmText: 'Confirmar e Gravar Intervalo',
        variant: 'primary',
        onConfirm: async () => {
          await executeSaveIntervalo(params)
          resolve()
        },
        onCancel: () => reject(new Error('CANCELADO_PELO_USUARIO')),
      })
      setIsDoubleConfirmOpen(true)
    })
  }

  // Delete inline edit WITH DOUBLE CONFIRMATION FOR ADMIN
  const executeDeleteInlineEdit = async (existingLogId: string) => {
    await pb.collection('ponto_logs').delete(existingLogId)
    setLogs((prev) => prev.filter((l) => l.id !== existingLogId))
    setFeedbackMessage({
      type: 'success',
      text: 'Batida de ponto removida com sucesso. Célula retornou para em branco (—).',
    })
    fetchMonthLogs()
  }

  const handleRequestDeleteInlineEdit = (
    existingLogId: string,
    justificativa: string,
  ): Promise<void> => {
    return new Promise((resolve, reject) => {
      setDoubleConfirmAction({
        title: 'Remover batida de ponto da folha?',
        description: 'A batida será excluída e o horário voltará a ficar em branco.',
        variant: 'danger',
        requireTypedWord: 'EXCLUIR',
        details: [
          { label: 'Colaborador', value: selectedFuncionario?.nome || '—' },
          { label: 'Motivo da Exclusão', value: justificativa },
          {
            label: 'Administrador Responsável',
            value: (user && (user.email || user.name)) || 'admin',
          },
        ],
        confirmText: 'Excluir Definitivamente',
        onConfirm: async () => {
          await executeDeleteInlineEdit(existingLogId)
          resolve()
        },
        onCancel: () => reject(new Error('CANCELADO_PELO_USUARIO')),
      })
      setIsDoubleConfirmOpen(true)
    })
  }

  return (
    <div className="space-y-6">
      {/* Feedback Alert if any */}
      {feedbackMessage && (
        <div
          className={`no-print p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
            feedbackMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedbackMessage.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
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

      {/* Non-admin read-only banner */}
      {!isAdmin && (
        <div className="no-print p-3.5 bg-slate-100 border border-slate-300 text-slate-800 rounded-2xl flex items-center gap-3 text-xs">
          <div className="w-8 h-8 rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center flex-shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold block">Modo Somente Leitura</span>
            <span className="text-slate-600">
              Apenas administradores podem realizar edições na folha de ponto e lançamentos manuais.
              Você pode visualizar os dados e imprimir/gerar PDF normalmente.
            </span>
          </div>
        </div>
      )}

      {/* Non-printable Control Toolbar */}
      <div className="no-print bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap gap-4 items-center justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Mode Switch: Individual vs Lote */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setViewMode('individual')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                viewMode === 'individual'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <User className="w-3.5 h-3.5 text-teal-600" />
              <span>Folha Individual</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('lote')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                viewMode === 'lote'
                  ? 'bg-teal-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Espelho em Lote (Todos)</span>
            </button>
          </div>

          {/* Employee selector (visible only in Individual mode) */}
          {viewMode === 'individual' && (
            <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
              <User className="w-4 h-4 text-teal-600" />
              <select
                value={selectedFuncionarioId}
                onChange={(e) => setSelectedFuncionarioId(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
              >
                {funcionarios.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome} ({f.matricula}) {f.setor ? `— ${f.setor}` : ''}
                    {!f.ativo ? ' [Inativo]' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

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
            <span>
              {viewMode === 'lote'
                ? `Imprimir Lote (${batchEmployeesToRender.length} Folhas em PDF)`
                : 'Imprimir / Salvar PDF'}
            </span>
          </button>
        </div>
      </div>

      {/* LOTE MODE: Selection Panel (Non-printable) */}
      {viewMode === 'lote' && (
        <div className="no-print bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-teal-100 text-teal-800">
                <FileCheck2 className="w-4 h-4 text-teal-700" />
              </span>
              <div>
                <h4 className="text-xs font-bold text-slate-900">
                  Seleção de Colaboradores para Arquivamento Mensal em Lote
                </h4>
                <p className="text-[11px] text-slate-500">
                  {batchEmployeesToRender.length} de {funcionarios.length} selecionado(s). Cada
                  folha sairá em uma página A4 independente ao imprimir / salvar PDF.
                </p>
              </div>
            </div>

            {/* Quick selectors */}
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={selectOnlyActiveBatchEmployees}
                className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold rounded-lg transition-colors text-[11px]"
              >
                Apenas Ativos ({activeFuncionarios.length})
              </button>
              <button
                type="button"
                onClick={selectAllBatchEmployees}
                className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold rounded-lg transition-colors text-[11px]"
              >
                Todos ({funcionarios.length})
              </button>
              <button
                type="button"
                onClick={clearBatchSelection}
                className="px-2.5 py-1 text-slate-500 hover:text-slate-800 text-[11px]"
              >
                Desmarcar Todos
              </button>
            </div>
          </div>

          {/* Grid of employee checkboxes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 pt-1 max-h-56 overflow-y-auto">
            {funcionarios.map((f) => {
              const checked = selectedBatchIds.has(f.id)
              return (
                <label
                  key={f.id}
                  onClick={() => toggleBatchEmployee(f.id)}
                  className={`flex items-center gap-2.5 p-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'bg-teal-50/70 border-teal-300 text-slate-900'
                      : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-100/60'
                  }`}
                >
                  <span className="flex-shrink-0">
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-teal-600" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="font-bold block truncate text-[11px]">{f.nome}</span>
                    <span className="text-[10px] text-slate-400 font-mono block">
                      Matrícula: {f.matricula}
                      {!f.ativo ? ' • Inativo' : ''}
                    </span>
                  </div>
                </label>
              )
            })}
          </div>
        </div>
      )}

      {/* Non-printable inline edit instructions hint (Screen Only) */}
      <div className="no-print p-3 bg-teal-50/70 border border-teal-200 rounded-xl flex items-center justify-between text-xs text-teal-900">
        <div className="flex items-center gap-2">
          <span className="p-1 rounded-md bg-teal-600 text-white">
            <Edit2 className="w-3.5 h-3.5" />
          </span>
          <span>
            {isAdmin ? (
              <>
                <strong>Edição rápida na folha (Administrador):</strong> Clique em qualquer horário
                para alterar ou adicionar batida. Todas as edições passam por dupla confirmação
                auditada.
              </>
            ) : (
              <>
                <strong>Visualização de Folha (Somente Leitura):</strong> Apenas administradores
                podem alterar ou adicionar batidas de ponto.
              </>
            )}
          </span>
        </div>
        <span className="text-[11px] text-teal-700 font-medium hidden sm:inline">
          {viewMode === 'lote' ? 'Modo Arquivamento em Lote' : 'Recálculo automático imediato'}
        </span>
      </div>

      {/* ======================================================== */}
      {/* RENDER SHEETS: INDIVIDUAL vs BATCH */}
      {/* ======================================================== */}
      {viewMode === 'individual' ? (
        selectedFuncionario ? (
          <FolhaFuncionarioSingle
            funcionario={selectedFuncionario}
            year={selectedYear}
            month={selectedMonth}
            daysData={singleEmployeeDaysData}
            allowInlineEdit={true}
            isAdmin={isAdmin}
            isPageBreak={false}
            onOpenInlineEdit={handleOpenInlineEdit}
            onNonAdminBlocked={handleNonAdminBlocked}
            horasExtrasAntigasMinutos={
              saldosAntigos.get(selectedFuncionario.id)?.saldo_minutos ?? null
            }
            temRegistroAntigo={saldosAntigos.has(selectedFuncionario.id)}
            onOpenHorasExtras={
              isAdmin ? () => handleOpenHorasExtras(selectedFuncionario) : undefined
            }
            cargaHorariaSemanalHoras={selectedFuncionario.carga_horaria_semanal ?? null}
            onOpenCargaHoraria={
              isAdmin ? () => handleOpenCargaHoraria(selectedFuncionario) : undefined
            }
            feriadosByDate={feriadosByDate}
            onToggleFeriado={isAdmin ? handleToggleFeriado : undefined}
          />
        ) : (
          <div className="bg-white p-12 text-center text-slate-400 rounded-2xl border border-slate-200 text-xs">
            Nenhum colaborador selecionado.
          </div>
        )
      ) : (
        /* BATCH MODE: render each selected employee's sheet sequentially */
        <div className="space-y-8 print:space-y-0">
          {batchEmployeesToRender.length === 0 ? (
            <div className="bg-white p-12 text-center text-slate-500 rounded-2xl border border-slate-200 text-xs">
              Nenhum colaborador selecionado para o lote. Marque os funcionários desejados acima
              para gerar as folhas.
            </div>
          ) : (
            batchEmployeesToRender.map((emp, index) => {
              const empLogs = logsByEmployeeId.get(emp.id) || []
              const empDaysData = buildDaysDataForEmployee(
                selectedYear,
                selectedMonth,
                empLogs,
                totemNameMap,
                feriadosByDate,
              )
              return (
                <FolhaFuncionarioSingle
                  key={emp.id}
                  funcionario={emp}
                  year={selectedYear}
                  month={selectedMonth}
                  daysData={empDaysData}
                  allowInlineEdit={true}
                  isAdmin={isAdmin}
                  isPageBreak={index > 0}
                  indexInBatch={index}
                  totalInBatch={batchEmployeesToRender.length}
                  onOpenInlineEdit={(row, tipo, tipoLabel, existing) => {
                    setSelectedFuncionarioId(emp.id)
                    handleOpenInlineEdit(row, tipo, tipoLabel, existing)
                  }}
                  onNonAdminBlocked={handleNonAdminBlocked}
                  horasExtrasAntigasMinutos={saldosAntigos.get(emp.id)?.saldo_minutos ?? null}
                  temRegistroAntigo={saldosAntigos.has(emp.id)}
                  onOpenHorasExtras={isAdmin ? () => handleOpenHorasExtras(emp) : undefined}
                  cargaHorariaSemanalHoras={emp.carga_horaria_semanal ?? null}
                  onOpenCargaHoraria={isAdmin ? () => handleOpenCargaHoraria(emp) : undefined}
                  feriadosByDate={feriadosByDate}
                  onToggleFeriado={isAdmin ? handleToggleFeriado : undefined}
                />
              )
            })
          )}
        </div>
      )}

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
        onSave={handleRequestSaveInlineEdit}
        onDelete={handleRequestDeleteInlineEdit}
        onSaveIntervalo={isAdmin ? handleRequestSaveIntervalo : undefined}
      />

      {/* Modal: Horas Extras Antigas (saldo do equipamento anterior) */}
      <HorasExtrasAntigasModal
        open={isHorasExtrasOpen}
        target={horasExtrasTarget}
        onClose={() => {
          setIsHorasExtrasOpen(false)
          setHorasExtrasTarget(null)
          setHorasExtrasFuncionarioId(null)
        }}
        onSave={handleSaveHorasExtras}
      />

      {/* Modal: Carga Horária Semanal (jornada contratual, persistida no cadastro) */}
      <CargaHorariaSemanalModal
        open={isCargaHorariaOpen}
        target={cargaHorariaTarget}
        onClose={() => {
          setIsCargaHorariaOpen(false)
          setCargaHorariaTarget(null)
          setCargaHorariaFuncionarioId(null)
        }}
        onSave={handleSaveCargaHoraria}
      />

      {/* Modal: Justificativa de Feriado (marcar/desmarcar, com dupla confirmação na sequência) */}
      <FeriadoJustificativaModal
        open={isFeriadoOpen}
        target={feriadoTarget}
        onClose={handleCloseFeriadoModal}
        onConfirm={handleConfirmFeriado}
      />

      {/* Double confirmation modal for admin actions */}
      <DoubleConfirmModal
        open={isDoubleConfirmOpen}
        action={doubleConfirmAction}
        onClose={() => {
          setIsDoubleConfirmOpen(false)
          setDoubleConfirmAction(null)
        }}
      />
    </div>
  )
}

export default EspelhoPontoAssinavel
