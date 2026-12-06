import { useState, useEffect, useMemo, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import type { Funcionario, PontoLog, PontoTipo, SystemUser, TotemDevice } from '@/types/ponto'
import { calculateDailyWorkHours, formatMinutes, getTipoMeta } from '@/lib/pontoCalculo'
import {
  extractTimeHHMM,
  extractDateYMD,
  formatDateTime,
  localToUTCISO,
  getLocalMonthUTCRange,
  getLocalDayUTCRange,
  getTodayYMD,
} from '@/lib/dateUtils'
import { fetchFeriadosByMonth, type FeriadoRecord } from '@/services/feriadosService'
import { contarDiasUteis } from '@/lib/cargaHoraria'
import {
  ShieldAlert,
  ShieldCheck,
  BarChart3,
  Users2,
  CalendarDays,
  FileSpreadsheet,
  Download,
  Plus,
  Trash2,
  Edit3,
  Search,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  UserCheck,
  UserX,
  Clock,
  Sparkles,
  Lock,
  RefreshCw,
  Sliders,
  Filter,
  Layers,
  CheckSquare,
  Monitor,
  Copy,
  Check,
  Link as LinkIcon,
} from 'lucide-react'
import { ManualFullDayTab } from '@/components/admin/ManualFullDayTab'
import { ManualFillMissingTab } from '@/components/admin/ManualFillMissingTab'
import { EspelhoPontoAssinavel } from '@/components/admin/EspelhoPontoAssinavel'
import { fetchTotems } from '@/services/pontoService'
import { DoubleConfirmModal } from '@/components/admin/DoubleConfirmModal'

export default function Admin() {
  const { user, isAdmin } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()

  // Active Tab: 'relatorios' | 'espelho' | 'lancamentos' | 'usuarios' | 'totems'
  const initialTab = searchParams.get('tab') || 'relatorios'
  const [activeTab, setActiveTab] = useState<
    'relatorios' | 'espelho' | 'lancamentos' | 'usuarios' | 'totems'
  >(
    initialTab === 'usuarios' ||
      initialTab === 'lancamentos' ||
      initialTab === 'espelho' ||
      initialTab === 'totems'
      ? (initialTab as any)
      : 'relatorios',
  )

  // Keep query param updated
  const handleTabChange = (
    tab: 'relatorios' | 'espelho' | 'lancamentos' | 'usuarios' | 'totems' | 'permissoes',
  ) => {
    setActiveTab(tab as any)
    setSearchParams((prev) => {
      prev.set('tab', tab)
      return prev
    })
  }

  // Common data
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [totemsList, setTotemsList] = useState<TotemDevice[]>([])
  const [loadingCommon, setLoadingCommon] = useState(true)

  // Quick link target for Espelho de Ponto
  const [espelhoTargetFuncionario, setEspelhoTargetFuncionario] = useState<string>(
    searchParams.get('funcionario') || '',
  )

  // Totem Device Management Modal/Form
  const [totemModalOpen, setTotemModalOpen] = useState(false)
  const [newTotemNome, setNewTotemNome] = useState('')
  const [newTotemIdentificador, setNewTotemIdentificador] = useState('')
  const [newTotemLocalizacao, setNewTotemLocalizacao] = useState('')

  const loadCommonData = useCallback(async () => {
    try {
      const [funcs, totems] = await Promise.all([
        pb.collection('funcionarios').getFullList<Funcionario>({ sort: 'nome' }),
        fetchTotems(),
      ])
      setFuncionarios(funcs)
      setTotemsList(totems)
    } catch (err) {
      console.warn('Erro ao carregar dados comuns de admin:', err)
    } finally {
      setLoadingCommon(false)
    }
  }, [])

  useEffect(() => {
    loadCommonData()
  }, [loadCommonData])

  // -------------------------------------------------------------
  // TAB 1: RELATÓRIOS MENSAIS
  // -------------------------------------------------------------
  const now = new Date()
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear())
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1) // 1-12
  const [expectedStartHour, setExpectedStartHour] = useState<string>('08:00')
  const [reportSearch, setReportSearch] = useState('')
  const [reportLogs, setReportLogs] = useState<PontoLog[]>([])
  const [loadingReport, setLoadingReport] = useState(false)

  const monthNames = [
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

  // Feriados do mês selecionado (coleção `feriados`, por data YMD) — impactam
  // dias úteis, dias sem registro e a exportação CSV do Relatório Mensal
  const [feriadosYMD, setFeriadosYMD] = useState<Set<string>>(new Set())

  useEffect(() => {
    let cancelled = false
    fetchFeriadosByMonth(selectedYear, selectedMonth)
      .then((records: FeriadoRecord[]) => {
        if (cancelled) return
        setFeriadosYMD(new Set(records.map((r) => r.data)))
      })
      .catch((err) => {
        console.warn('Erro ao carregar feriados para o relatório mensal:', err)
        if (!cancelled) setFeriadosYMD(new Set())
      })
    return () => {
      cancelled = true
    }
  }, [selectedYear, selectedMonth])

  // Working days (segunda a sexta) no mês, descontando os feriados marcados
  const totalWorkingDaysInMonth = useMemo(
    () => contarDiasUteis(selectedYear, selectedMonth, Array.from(feriadosYMD)),
    [selectedYear, selectedMonth, feriadosYMD],
  )

  // Fetch all logs for the chosen month
  const fetchReportLogs = useCallback(async () => {
    setLoadingReport(true)
    try {
      const { start, end } = getLocalMonthUTCRange(selectedYear, selectedMonth)

      const records = await pb.collection('ponto_logs').getFullList<PontoLog>({
        filter: `data_hora_servidor >= "${start}" && data_hora_servidor <= "${end}"`,
        sort: 'data_hora_servidor',
      })
      setReportLogs(records)
    } catch (err) {
      console.warn('Erro ao carregar batidas para relatório mensal:', err)
      setReportLogs([])
    } finally {
      setLoadingReport(false)
    }
  }, [selectedYear, selectedMonth])

  useEffect(() => {
    if (activeTab === 'relatorios') {
      fetchReportLogs()
    }
  }, [activeTab, fetchReportLogs])

  // Aggregate monthly stats by employee
  const monthlyEmployeeStats = useMemo(() => {
    // Parse configured expected start time to minutes
    const [expH, expM] = expectedStartHour.split(':').map((v) => parseInt(v, 10) || 0)
    const expectedMinutesLimit = expH * 60 + expM

    // Group logs by employee
    const logsByEmp = new Map<string, PontoLog[]>()
    for (const log of reportLogs) {
      const existing = logsByEmp.get(log.funcionario_id) || []
      existing.push(log)
      logsByEmp.set(log.funcionario_id, existing)
    }

    return funcionarios.map((func) => {
      const empLogs = logsByEmp.get(func.id) || []

      // Group by day for this employee
      const daysMap = new Map<string, PontoLog[]>()
      for (const log of empLogs) {
        const dateKey = extractDateYMD(log.data_hora_servidor) || ''
        if (dateKey) {
          const list = daysMap.get(dateKey) || []
          list.push(log)
          daysMap.set(dateKey, list)
        }
      }

      // Batidas em dia de FERIADO não contam como "dia com ponto" normal nem
      // como dia sem registro — o feriado não é dia esperado de trabalho
      const diasComBatidaUteis = new Set<string>()
      daysMap.forEach((_dayLogs, dateKey) => {
        if (!feriadosYMD.has(dateKey)) diasComBatidaUteis.add(dateKey)
      })
      const daysWithClockIn = diasComBatidaUteis.size
      let totalWorkedMinutesMonth = 0
      let totalPauseMinutesMonth = 0
      let atrasosCount = 0
      const firstEntryMinutesList: number[] = []

      daysMap.forEach((dayLogs) => {
        const summary = calculateDailyWorkHours(dayLogs)
        totalWorkedMinutesMonth += summary.totalWorkedMinutes
        totalPauseMinutesMonth += summary.totalPauseMinutes

        if (summary.firstEntry) {
          const [h, m] = summary.firstEntry.split(':').map((v) => parseInt(v, 10) || 0)
          const entryMinutes = h * 60 + m
          firstEntryMinutesList.push(entryMinutes)
          if (entryMinutes > expectedMinutesLimit) {
            atrasosCount++
          }
        }
      })

      // Calculate average entry time
      let avgEntry = '—'
      if (firstEntryMinutesList.length > 0) {
        const avgMin = Math.round(
          firstEntryMinutesList.reduce((a, b) => a + b, 0) / firstEntryMinutesList.length,
        )
        const hh = String(Math.floor(avgMin / 60)).padStart(2, '0')
        const mm = String(avgMin % 60).padStart(2, '0')
        avgEntry = `${hh}:${mm}`
      }

      // Days without registration (against working days)
      const diasSemRegistro = Math.max(0, totalWorkingDaysInMonth - daysWithClockIn)

      return {
        funcionario: func,
        diasComBatida: daysWithClockIn,
        totalWorkedMinutes: totalWorkedMinutesMonth,
        totalWorkedFormatted: formatMinutes(totalWorkedMinutesMonth),
        totalPauseMinutes: totalPauseMinutesMonth,
        totalPauseFormatted: formatMinutes(totalPauseMinutesMonth),
        avgEntry,
        atrasosCount,
        diasSemRegistro,
        semRegistrosTotal: daysWithClockIn === 0,
      }
    })
  }, [funcionarios, reportLogs, totalWorkingDaysInMonth, expectedStartHour, feriadosYMD])

  // Filtered list by search
  const filteredReportStats = useMemo(() => {
    if (!reportSearch.trim()) return monthlyEmployeeStats
    const q = reportSearch.toLowerCase().trim()
    return monthlyEmployeeStats.filter(
      (s) =>
        s.funcionario.nome.toLowerCase().includes(q) ||
        s.funcionario.matricula.toLowerCase().includes(q) ||
        (s.funcionario.setor && s.funcionario.setor.toLowerCase().includes(q)),
    )
  }, [monthlyEmployeeStats, reportSearch])

  // Summary header metrics
  const monthlyHeaderSummary = useMemo(() => {
    const totalAtivos = funcionarios.filter((f) => f.ativo).length
    const totalWorkedMinutesAll = monthlyEmployeeStats.reduce(
      (acc, s) => acc + s.totalWorkedMinutes,
      0,
    )
    const semRegistroCount = monthlyEmployeeStats.filter((s) => s.diasComBatida === 0).length

    return {
      totalAtivos,
      totalHorasTrabalhadas: formatMinutes(totalWorkedMinutesAll),
      semRegistroCount,
    }
  }, [funcionarios, monthlyEmployeeStats])

  // CSV Export for monthly report
  const handleExportMonthlyCSV = () => {
    const headers = [
      'Funcionário',
      'Matrícula',
      'Setor',
      'Cargo',
      'Dias com Batida',
      'Dias Úteis no Mês',
      'Dias sem Registro',
      'Horas Trabalhadas no Mês',
      'Total de Pausas',
      'Média Entrada',
      `Atrasos (> ${expectedStartHour})`,
      'Status Colaborador',
    ]

    const rows = filteredReportStats.map((s) => [
      `"${s.funcionario.nome}"`,
      `"${s.funcionario.matricula}"`,
      `"${s.funcionario.setor || '—'}"`,
      `"${s.funcionario.cargo || '—'}"`,
      s.diasComBatida,
      totalWorkingDaysInMonth,
      s.diasSemRegistro,
      `"${s.totalWorkedFormatted}"`,
      `"${s.totalPauseFormatted}"`,
      `"${s.avgEntry}"`,
      s.atrasosCount,
      s.funcionario.ativo ? '"Ativo"' : '"Inativo"',
    ])

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.setAttribute('href', url)
    link.setAttribute(
      'download',
      `relatorio-mensal-pontointel-${selectedYear}-${String(selectedMonth).padStart(2, '0')}.csv`,
    )
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  // -------------------------------------------------------------
  // TAB 2: GESTÃO DE USUÁRIOS
  // -------------------------------------------------------------
  const [usersList, setUsersList] = useState<SystemUser[]>([])
  const [loadingUsers, setLoadingUsers] = useState(false)
  const [userModalOpen, setUserModalOpen] = useState(false)
  const [newUserName, setNewUserName] = useState('')
  const [newUserEmail, setNewUserEmail] = useState('')
  const [newUserPassword, setNewUserPassword] = useState('')
  const [newUserRole, setNewUserRole] = useState<'master' | 'intermediario' | 'basico' | 'totem'>(
    'basico',
  )
  const [newUserFuncionarioId, setNewUserFuncionarioId] = useState<string>('')
  const [userActionMessage, setUserActionMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  // Reset password modal state
  const [resetModalOpen, setResetModalOpen] = useState(false)
  const [selectedUserForReset, setSelectedUserForReset] = useState<SystemUser | null>(null)
  const [newPasswordValue, setNewPasswordValue] = useState('')

  // Double confirmation modal for admin actions in history / single record
  const [adminDoubleConfirmAction, setAdminDoubleConfirmAction] = useState<any>(null)
  const [isAdminDoubleConfirmOpen, setIsAdminDoubleConfirmOpen] = useState(false)

  const fetchUsers = useCallback(async () => {
    setLoadingUsers(true)
    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({ action: 'list' }),
      })

      if (res.ok) {
        const data = await res.json()
        setUsersList(data.items || [])
      } else {
        // Fallback: query users collection directly via client SDK if token permits
        const fallback = await pb.collection('users').getFullList<SystemUser>({ sort: '-created' })
        setUsersList(fallback)
      }
    } catch (err) {
      console.warn('Erro ao carregar usuários:', err)
      try {
        const fallback = await pb.collection('users').getFullList<SystemUser>({ sort: '-created' })
        setUsersList(fallback)
      } catch {
        setUsersList([])
      }
    } finally {
      setLoadingUsers(false)
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'usuarios' || (activeTab as any) === 'permissoes') {
      fetchUsers()
    }
  }, [activeTab, fetchUsers])

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    setUserActionMessage(null)
    if (!newUserEmail || !newUserPassword) {
      setUserActionMessage({ type: 'error', text: 'Preencha o e-mail e a senha.' })
      return
    }

    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          action: 'create',
          email: newUserEmail,
          password: newUserPassword,
          name: newUserName,
          role: newUserRole,
          funcionario_id: newUserFuncionarioId || undefined,
          verified: true,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        setUserActionMessage({ type: 'error', text: data.message || 'Falha ao criar usuário.' })
        return
      }

      setUserActionMessage({ type: 'success', text: 'Novo usuário criado com sucesso!' })
      setNewUserEmail('')
      setNewUserPassword('')
      setNewUserName('')
      setNewUserRole('basico')
      setNewUserFuncionarioId('')
      setUserModalOpen(false)
      fetchUsers()
    } catch (err: any) {
      setUserActionMessage({
        type: 'error',
        text: err.message || 'Erro inesperado ao criar usuário.',
      })
    }
  }

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedUserForReset || !newPasswordValue) return

    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          action: 'reset_password',
          user_id: selectedUserForReset.id,
          new_password: newPasswordValue,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        alert(data.message || 'Falha ao alterar senha.')
        return
      }

      alert('Senha redefinida com sucesso!')
      setResetModalOpen(false)
      setSelectedUserForReset(null)
      setNewPasswordValue('')
    } catch (err: any) {
      alert('Erro ao redefinir senha: ' + err.message)
    }
  }

  const handleToggleUserVerified = async (u: SystemUser) => {
    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          action: 'toggle_verified',
          user_id: u.id,
        }),
      })
      if (res.ok) {
        fetchUsers()
      }
    } catch (err) {
      console.warn('Erro ao alternar status do usuário:', err)
    }
  }

  const handleUpdateUserRole = async (
    targetUser: SystemUser,
    newRole: 'master' | 'intermediario' | 'basico' | 'totem',
  ) => {
    if (targetUser.email.toLowerCase() === 'andre_scafuracf@hotmail.com' && newRole !== 'master') {
      alert('O usuário mestre permanente andre_scafuracf@hotmail.com não pode ser rebaixado.')
      return
    }

    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          action: 'update_role',
          user_id: targetUser.id,
          role: newRole,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        alert(data.message || 'Falha ao atualizar nível de permissão.')
        return
      }

      fetchUsers()
    } catch (err: any) {
      alert('Erro ao atualizar permissão: ' + err.message)
    }
  }

  const handleLinkFuncionario = async (targetUser: SystemUser, funcionarioId: string) => {
    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          action: 'link_funcionario',
          user_id: targetUser.id,
          funcionario_id: funcionarioId,
        }),
      })

      if (res.ok) {
        fetchUsers()
      }
    } catch (err) {
      console.warn('Erro ao vincular colaborador:', err)
    }
  }

  const [copiedTokenUserId, setCopiedTokenUserId] = useState<string | null>(null)
  const [copiedTotemDeviceId, setCopiedTotemDeviceId] = useState<string | null>(null)

  const copyToClipboard = async (text: string, identifier: string, type: 'user' | 'totem') => {
    try {
      await navigator.clipboard.writeText(text)
      if (type === 'user') {
        setCopiedTokenUserId(identifier)
        setTimeout(() => setCopiedTokenUserId(null), 2500)
      } else {
        setCopiedTotemDeviceId(identifier)
        setTimeout(() => setCopiedTotemDeviceId(null), 2500)
      }
    } catch (_) {
      // Fallback manual se clipboard bloqueado
      prompt('Copie o link abaixo para o terminal:', text)
    }
  }

  const handleRegenerateUserTotemToken = async (targetUser: SystemUser) => {
    if (
      !confirm(
        `Deseja gerar um novo link de auto-login para "${targetUser.name || targetUser.email}"? O link anterior deixará de funcionar imediatamente.`,
      )
    ) {
      return
    }

    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          action: 'regenerate_totem_token',
          user_id: targetUser.id,
        }),
      })

      const data = await res.json()
      if (res.ok) {
        fetchUsers()
      } else {
        alert(data.message || 'Falha ao regenerar link do totem.')
      }
    } catch (err: any) {
      alert('Erro ao regenerar link: ' + err.message)
    }
  }

  const handleRevokeUserTotemToken = async (targetUser: SystemUser) => {
    if (
      !confirm(
        `Revogar o link de auto-login de "${targetUser.name || targetUser.email}"? O terminal não conseguirá mais entrar automaticamente.`,
      )
    ) {
      return
    }

    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          action: 'revoke_totem_token',
          user_id: targetUser.id,
        }),
      })

      const data = await res.json()
      if (res.ok) {
        fetchUsers()
      } else {
        alert(data.message || 'Falha ao revogar link do totem.')
      }
    } catch (err: any) {
      alert('Erro ao revogar link: ' + err.message)
    }
  }

  const handleManageTotemDeviceToken = async (
    totemId: string,
    action: 'regenerate' | 'revoke' | 'reactivate',
  ) => {
    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/totem/manage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          action,
          totem_id: totemId,
        }),
      })
      const data = await res.json()
      if (res.ok) {
        loadCommonData()
      } else {
        alert(data.message || 'Erro ao gerenciar terminal.')
      }
    } catch (err: any) {
      alert('Erro ao gerenciar terminal: ' + err.message)
    }
  }

  // -------------------------------------------------------------
  // TAB 3: LANÇAMENTOS MANUAIS & CORREÇÃO DE PONTO
  // -------------------------------------------------------------
  // Sub-tabs inside Lançamentos Manuais:
  // 'dia-completo' (Aba 1) | 'completar-branco' (Aba 2) | 'historico' (Auditoria & Edição existente)
  const [manualSubTab, setManualSubTab] = useState<
    'dia-completo' | 'completar-branco' | 'historico'
  >('dia-completo')
  const [manualLogs, setManualLogs] = useState<PontoLog[]>([])
  const [loadingManual, setLoadingManual] = useState(false)
  const [filterManualFuncionario, setFilterManualFuncionario] = useState<string>(
    searchParams.get('funcionario') || 'Todos',
  )
  const [filterManualDate, setFilterManualDate] = useState<string>(
    searchParams.get('data') || getTodayYMD(),
  )

  // Form state for creating / editing manual record
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingLogId, setEditingLogId] = useState<string | null>(null)
  const [formFuncionarioId, setFormFuncionarioId] = useState<string>(
    searchParams.get('funcionario') || '',
  )
  const [formData, setFormData] = useState<string>(searchParams.get('data') || getTodayYMD())
  const [formHora, setFormHora] = useState<string>('08:00')
  const [formTipo, setFormTipo] = useState<PontoTipo>('entrada')
  const [formJustificativa, setFormJustificativa] = useState<string>('')
  const [formSubmitting, setFormSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Update initial form state if query params present
  useEffect(() => {
    const qFunc = searchParams.get('funcionario')
    const qDate = searchParams.get('data')
    const qSubTab = searchParams.get('subtab')
    if (qFunc) {
      setFilterManualFuncionario(qFunc)
      setFormFuncionarioId(qFunc)
    }
    if (qDate) {
      setFilterManualDate(qDate)
      setFormData(qDate)
    }
    if (qSubTab === 'completar' || qSubTab === 'completar-branco') {
      setManualSubTab('completar-branco')
    } else if (qSubTab === 'historico') {
      setManualSubTab('historico')
    }
    if ((qFunc || qDate) && !qSubTab) {
      // Default to completing or editing
      setManualSubTab('completar-branco')
    }
  }, [searchParams])

  const fetchManualLogs = useCallback(async () => {
    setLoadingManual(true)
    try {
      const filterParts: string[] = []
      if (filterManualDate) {
        const { start, end } = getLocalDayUTCRange(filterManualDate)
        filterParts.push(`data_hora_servidor >= "${start}"`)
        filterParts.push(`data_hora_servidor <= "${end}"`)
      }
      if (filterManualFuncionario && filterManualFuncionario !== 'Todos') {
        filterParts.push(`funcionario_id = "${filterManualFuncionario}"`)
      }

      const query = filterParts.join(' && ')
      const res = await pb.collection('ponto_logs').getList<PontoLog>(1, 50, {
        filter: query,
        sort: '-data_hora_servidor',
        expand: 'funcionario_id',
      })
      setManualLogs(res.items)
    } catch (err) {
      console.warn('Erro ao carregar batidas para auditoria manual:', err)
      setManualLogs([])
    } finally {
      setLoadingManual(false)
    }
  }, [filterManualDate, filterManualFuncionario])

  useEffect(() => {
    if (activeTab === 'lancamentos') {
      fetchManualLogs()
    }
  }, [activeTab, fetchManualLogs])

  const openNewManualModal = () => {
    if (!isAdmin) {
      alert('Apenas administradores podem lançar batidas de ponto avulsas.')
      return
    }
    setEditingLogId(null)
    setFormFuncionarioId(funcionarios[0]?.id || '')
    setFormData(filterManualDate || getTodayYMD())
    setFormHora('08:00')
    setFormTipo('entrada')
    setFormJustificativa('')
    setFormError(null)
    setIsFormOpen(true)
  }

  const openEditManualModal = (log: PontoLog) => {
    if (!isAdmin) {
      alert('Apenas administradores podem editar batidas de ponto.')
      return
    }
    setEditingLogId(log.id)
    setFormFuncionarioId(log.funcionario_id)
    const dt = log.data_hora_servidor || ''
    setFormData(extractDateYMD(dt) || getTodayYMD())
    setFormHora(extractTimeHHMM(dt) || '08:00')
    setFormTipo(log.tipo || 'entrada')
    setFormJustificativa(log.justificativa || '')
    setFormError(null)
    setIsFormOpen(true)
  }

  const handleSaveManualRecord = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (!isAdmin) {
      setFormError('Apenas administradores podem realizar lançamentos manuais.')
      return
    }

    if (!formFuncionarioId) {
      setFormError('Selecione o funcionário.')
      return
    }
    if (!formData || !formHora) {
      setFormError('Informe a data e o horário.')
      return
    }
    if (!formJustificativa.trim()) {
      setFormError('A justificativa é obrigatória para lançamentos manuais e correções.')
      return
    }

    const targetFunc = funcionarios.find((f) => f.id === formFuncionarioId)
    const tipoMeta = getTipoMeta(formTipo)

    // Trigger Double Confirmation for Admin
    setAdminDoubleConfirmAction({
      title: editingLogId ? 'Confirmar alteração de batida?' : 'Confirmar novo lançamento avulso?',
      description: 'Esta ação ficará registrada na auditoria com identificação do administrador.',
      details: [
        { label: 'Colaborador', value: targetFunc?.nome || '—' },
        { label: 'Data', value: formData.split('-').reverse().join('/') },
        { label: 'Horário', value: formHora },
        { label: 'Tipo', value: tipoMeta.label },
        { label: 'Justificativa', value: formJustificativa.trim() },
        { label: 'Administrador Responsável', value: user?.email || user?.name || 'admin' },
      ],
      confirmText: 'Confirmar e Gravar na Auditoria',
      variant: 'primary',
      onConfirm: async () => {
        setFormSubmitting(true)
        const combinedDateTime = localToUTCISO(formData, formHora)
        const adminEmail = user?.email || user?.name || 'admin'

        try {
          if (editingLogId) {
            await pb.collection('ponto_logs').update(editingLogId, {
              funcionario_id: formFuncionarioId,
              data_hora_servidor: combinedDateTime,
              data_hora_cliente: combinedDateTime,
              tipo: formTipo,
              origem_registro: 'manual',
              justificativa: formJustificativa.trim(),
              registrado_por: adminEmail,
            })
          } else {
            await pb.collection('ponto_logs').create({
              funcionario_id: formFuncionarioId,
              data_hora_servidor: combinedDateTime,
              data_hora_cliente: combinedDateTime,
              tipo_entrada: 'Manual',
              tipo: formTipo,
              dispositivo_origem: 'painel-admin-manual',
              geolocalizacao: 'Lançamento Manual Admin',
              sincronizado: true,
              local_id: 'manual-' + Math.random().toString(36).substring(2, 10) + '-' + Date.now(),
              origem_registro: 'manual',
              justificativa: formJustificativa.trim(),
              registrado_por: adminEmail,
            })
          }

          setIsFormOpen(false)
          fetchManualLogs()
        } catch (err: any) {
          console.error('Erro ao salvar registro de ponto:', err)
          setFormError(err.message || 'Falha ao salvar lançamento manual.')
          throw err
        } finally {
          setFormSubmitting(false)
        }
      },
    })
    setIsAdminDoubleConfirmOpen(true)
  }

  const handleDeleteManualRecord = async (logId: string) => {
    if (!isAdmin) {
      alert('Apenas administradores podem excluir batidas de ponto.')
      return
    }

    const logToDel = manualLogs.find((l) => l.id === logId)
    const func = logToDel?.expand?.funcionario_id

    // Double confirmation for deletion: requires typing "EXCLUIR"
    setAdminDoubleConfirmAction({
      title: 'Excluir definitivamente esta batida de ponto?',
      description:
        'Esta batida será removida da base de dados e da folha do colaborador. Ação auditada.',
      variant: 'danger',
      requireTypedWord: 'EXCLUIR',
      details: [
        { label: 'Colaborador', value: func?.nome || '—' },
        {
          label: 'Data e Hora',
          value: logToDel?.data_hora_servidor
            ? formatDateTime(logToDel.data_hora_servidor, true)
            : '—',
        },
        { label: 'Tipo', value: getTipoMeta(logToDel?.tipo).label },
        { label: 'Administrador Responsável', value: user?.email || user?.name || 'admin' },
      ],
      confirmText: 'Excluir Definitivamente',
      onConfirm: async () => {
        try {
          await pb.collection('ponto_logs').delete(logId)
          fetchManualLogs()
        } catch (err: any) {
          alert('Erro ao excluir batida: ' + (err.message || 'Verifique suas permissões.'))
          throw err
        }
      },
    })
    setIsAdminDoubleConfirmOpen(true)
  }

  return (
    <div className="flex-1 p-4 md:p-8 max-w-7xl mx-auto w-full space-y-6">
      {/* HEADER SECTION */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <ShieldAlert className="w-6 h-6 text-teal-600" />
            <span>Área do Administrador</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Gestão avançada, relatórios mensais, controle de operadores e ajustes manuais de ponto
          </p>
        </div>

        {/* Tab switch pills */}
        <div className="flex items-center bg-white p-1 rounded-2xl border border-slate-200 shadow-sm overflow-x-auto max-w-full">
          <button
            onClick={() => handleTabChange('relatorios')}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              activeTab === 'relatorios'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <BarChart3 className="w-4 h-4 text-teal-400" />
            <span>Relatórios Mensais</span>
          </button>
          <button
            onClick={() => handleTabChange('espelho')}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              activeTab === 'espelho'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 text-teal-400" />
            <span>Espelho de Ponto (Folha)</span>
          </button>
          <button
            onClick={() => handleTabChange('lancamentos')}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              activeTab === 'lancamentos'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Edit3 className="w-4 h-4 text-teal-400" />
            <span>Lançamentos Manuais</span>
          </button>
          <button
            onClick={() => handleTabChange('totems')}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              activeTab === 'totems'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Monitor className="w-4 h-4 text-teal-400" />
            <span>Totems & Terminais</span>
          </button>
          <button
            onClick={() => handleTabChange('permissoes')}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              (activeTab as any) === 'permissoes' || activeTab === 'usuarios'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-teal-400" />
            <span>Permissões & Usuários</span>
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: RELATÓRIOS MENSAIS */}
      {/* ======================================================== */}
      {activeTab === 'relatorios' && (
        <div className="space-y-6">
          {/* Top Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Funcionários Ativos
                </span>
                <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
                  <UserCheck className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-black text-slate-900 mt-2 tabular-nums">
                {monthlyHeaderSummary.totalAtivos}
              </div>
              <span className="text-[11px] text-slate-400">Total cadastrado na empresa</span>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Horas Trabalhadas no Mês
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-black text-emerald-600 mt-2 tabular-nums">
                {monthlyHeaderSummary.totalHorasTrabalhadas}h
              </div>
              <span className="text-[11px] text-slate-400">Soma acumulada da equipe</span>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Sem Registros no Mês
                </span>
                <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                  <UserX className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-black text-rose-600 mt-2 tabular-nums">
                {monthlyHeaderSummary.semRegistroCount}
              </div>
              <span className="text-[11px] text-slate-400">Nenhuma batida no período</span>
            </div>
          </div>

          {/* Control Filter Toolbar */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-sm flex flex-wrap gap-4 items-center justify-between">
            <div className="flex flex-wrap items-center gap-3">
              {/* Month selector */}
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-slate-400" />
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(parseInt(e.target.value, 10))}
                  className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
                >
                  {monthNames.map((name, idx) => (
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

              {/* Expected Start Hour config */}
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
                <Clock className="w-4 h-4 text-slate-400" />
                <span className="text-xs text-slate-500 font-medium">Horário limite:</span>
                <input
                  type="time"
                  value={expectedStartHour}
                  onChange={(e) => setExpectedStartHour(e.target.value || '08:00')}
                  className="px-2 py-1 text-xs bg-slate-50 border border-slate-300 rounded-xl font-mono focus:bg-white focus:outline-none"
                  title="Horário a partir do qual a entrada é computada como atraso"
                />
              </div>

              {/* Search by name/mat */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Buscar colaborador..."
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl w-48 focus:w-60 transition-all focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {/* Actions: Export CSV & Refresh */}
            <div className="flex items-center gap-2">
              <button
                onClick={fetchReportLogs}
                disabled={loadingReport}
                className="p-2 text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition-colors"
                title="Recarregar dados"
              >
                <RefreshCw className={`w-4 h-4 ${loadingReport ? 'animate-spin' : ''}`} />
              </button>
              <button
                onClick={handleExportMonthlyCSV}
                className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-2 shadow-sm transition-transform active:scale-95"
              >
                <Download className="w-3.5 h-3.5 text-teal-400" />
                <span>Exportar CSV do Mês</span>
              </button>
            </div>
          </div>

          {/* Monthly Table */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50/60 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold">
                Relatório consolidado: {monthNames[selectedMonth - 1]} de {selectedYear} (
                {totalWorkingDaysInMonth} dias úteis estimados)
              </span>
              <span>{filteredReportStats.length} colaboradores listados</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3.5 px-4">Funcionário</th>
                    <th className="py-3.5 px-4">Setor / Cargo</th>
                    <th className="py-3.5 px-4 text-center">Dias com Ponto</th>
                    <th className="py-3.5 px-4">Horas Trabalhadas</th>
                    <th className="py-3.5 px-4">Total de Pausas</th>
                    <th className="py-3.5 px-4">Totems Utilizados</th>
                    <th className="py-3.5 px-4">Média Entrada</th>
                    <th className="py-3.5 px-4 text-center">Atrasos</th>
                    <th className="py-3.5 px-4 text-center">Dias sem Registro</th>
                    <th className="py-3.5 px-4 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingReport ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400">
                        Calculando relatórios mensais...
                      </td>
                    </tr>
                  ) : filteredReportStats.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400">
                        Nenhum colaborador encontrado para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    filteredReportStats.map((item) => (
                      <tr key={item.funcionario.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-teal-50 border border-teal-200 text-teal-700 font-bold flex items-center justify-center flex-shrink-0 text-xs">
                              {item.funcionario.nome.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <span className="font-bold text-slate-900 block">
                                {item.funcionario.nome}
                              </span>
                              <span className="text-[11px] text-slate-400 font-mono">
                                {item.funcionario.matricula}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-700">
                          <div>{item.funcionario.setor || '—'}</div>
                          <div className="text-[11px] text-slate-400">
                            {item.funcionario.cargo || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-center font-bold text-slate-800 tabular-nums">
                          {item.diasComBatida} / {totalWorkingDaysInMonth}
                        </td>
                        <td className="py-3.5 px-4 font-black text-slate-900 tabular-nums">
                          <span className="px-2 py-1 bg-emerald-50 text-emerald-800 rounded-lg border border-emerald-200">
                            {item.totalWorkedFormatted}h
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 font-medium tabular-nums">
                          {item.totalPauseFormatted}h
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800 tabular-nums">
                          {item.avgEntry}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {item.atrasosCount > 0 ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              {item.atrasosCount}
                            </span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {item.diasSemRegistro > 0 ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              {item.diasSemRegistro} dias
                            </span>
                          ) : (
                            <span className="text-emerald-600 font-semibold">Integral</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap gap-1 max-w-[140px]">
                            {(() => {
                              const empLogs = reportLogs.filter(
                                (l) => l.funcionario_id === item.funcionario.id,
                              )
                              const distinctDevices = Array.from(
                                new Set(empLogs.map((l) => l.dispositivo_origem).filter(Boolean)),
                              )
                              if (distinctDevices.length === 0) {
                                return <span className="text-[10px] text-slate-400">—</span>
                              }
                              return distinctDevices.map((dev) => {
                                const foundTotem = totemsList.find((t) => t.identificador === dev)
                                const label = foundTotem ? foundTotem.nome : dev
                                return (
                                  <span
                                    key={dev}
                                    className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-700 font-medium border border-slate-200 truncate max-w-[130px]"
                                    title={label}
                                  >
                                    {label}
                                  </span>
                                )
                              })
                            })()}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800 tabular-nums">
                          {item.avgEntry}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {item.atrasosCount > 0 ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              {item.atrasosCount}
                            </span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {item.diasSemRegistro > 0 ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              {item.diasSemRegistro} dias
                            </span>
                          ) : (
                            <span className="text-emerald-600 font-semibold">Integral</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => {
                                setEspelhoTargetFuncionario(item.funcionario.id)
                                handleTabChange('espelho')
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors border border-teal-200"
                              title="Visualizar espelho de ponto assinável"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              <span>Espelho</span>
                            </button>
                            <button
                              onClick={() => {
                                setFilterManualFuncionario(item.funcionario.id)
                                handleTabChange('lancamentos')
                              }}
                              className="text-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"
                            >
                              Batidas
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: ESPELHO DE PONTO ASSINÁVEL */}
      {/* ======================================================== */}
      {activeTab === 'espelho' && (
        <EspelhoPontoAssinavel
          initialFuncionarioId={
            espelhoTargetFuncionario || (funcionarios[0] ? funcionarios[0].id : '')
          }
          initialMonth={selectedMonth}
          initialYear={selectedYear}
        />
      )}

      {/* ======================================================== */}
      {/* TAB 4: CADASTRO E IDENTIFICAÇÃO DE TOTEMS */}
      {/* ======================================================== */}
      {activeTab === 'totems' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Monitor className="w-5 h-5 text-teal-600" />
                <span>Terminais e Totems de Ponto</span>
              </h2>
              <p className="text-xs text-slate-500">
                Cadastro dos totems físicos e quiosques biométricos instalados na empresa
              </p>
            </div>

            <button
              onClick={() => {
                setNewTotemNome('')
                setNewTotemIdentificador('')
                setNewTotemLocalizacao('')
                setTotemModalOpen(true)
              }}
              className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-2 shadow-sm transition-transform active:scale-95"
            >
              <Plus className="w-4 h-4 text-teal-400" />
              <span>Cadastrar Novo Totem</span>
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-4">Nome do Totem</th>
                  <th className="py-3.5 px-4">Identificador Único</th>
                  <th className="py-3.5 px-4">Localização / Setor</th>
                  <th className="py-3.5 px-4">Link Direto Autenticado</th>
                  <th className="py-3.5 px-4 text-center">Status</th>
                  <th className="py-3.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {totemsList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-400">
                      Nenhum totem cadastrado.
                    </td>
                  </tr>
                ) : (
                  totemsList.map((t) => {
                    const token = t.public_token || ''
                    const fullLink = token ? `${window.location.origin}/totem?token=${token}` : ''
                    const isCopied = copiedTotemDeviceId === t.id

                    return (
                      <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 font-bold flex items-center justify-center text-xs">
                              <Monitor className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="font-bold text-slate-900 block">{t.nome}</span>
                              <span className="text-[10px] text-slate-400">
                                Cadastrado em {new Date(t.created).toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-700 text-xs">
                          {t.identificador}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">
                          {t.localizacao || 'Não especificada'}
                        </td>
                        <td className="py-3.5 px-4">
                          {token && t.token_ativo !== false ? (
                            <div className="flex items-center gap-2 max-w-xs">
                              <div className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] font-mono text-slate-600 truncate select-all">
                                {fullLink}
                              </div>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(fullLink, t.id, 'totem')}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all flex-shrink-0 ${
                                  isCopied
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-teal-50 text-teal-700 border border-teal-200 hover:bg-teal-100'
                                }`}
                                title="Copiar link direto para o navegador do terminal"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    <span>Copiado!</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copiar</span>
                                  </>
                                )}
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-rose-500 font-semibold italic">
                              Link revogado ou inativo
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              t.ativo
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                t.ativo ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                            />
                            <span>{t.ativo ? 'Ativo' : 'Inativo'}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleManageTotemDeviceToken(t.id, 'regenerate')}
                              className="px-2 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors border border-teal-200"
                              title="Regenerar token e invalidar link anterior"
                            >
                              Regenerar Link
                            </button>
                            {t.token_ativo !== false ? (
                              <button
                                type="button"
                                onClick={() => handleManageTotemDeviceToken(t.id, 'revoke')}
                                className="px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors border border-rose-200"
                                title="Revogar acesso do terminal"
                              >
                                Revogar
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleManageTotemDeviceToken(t.id, 'reactivate')}
                                className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors border border-emerald-200"
                                title="Reativar link"
                              >
                                Reativar
                              </button>
                            )}
                            <button
                              onClick={async () => {
                                if (confirm(`Remover totem "${t.nome}"?`)) {
                                  try {
                                    await pb.collection('totems').delete(t.id)
                                    loadCommonData()
                                  } catch (err: any) {
                                    alert('Erro ao excluir totem: ' + err.message)
                                  }
                                }
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 transition-colors"
                              title="Excluir totem"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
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

      {/* Modal Criar Totem */}
      {totemModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden text-slate-800 animate-slide-up-success">
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-teal-600 flex items-center justify-center text-white">
                  <Monitor className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">Cadastrar Novo Totem</h3>
                  <p className="text-[11px] text-teal-300">Terminal biométrico ou tablet fixo</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTotemModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (!newTotemNome.trim() || !newTotemIdentificador.trim()) {
                  alert('Preencha o nome e o identificador do totem.')
                  return
                }
                try {
                  await pb.collection('totems').create({
                    nome: newTotemNome.trim(),
                    identificador: newTotemIdentificador.trim(),
                    localizacao: newTotemLocalizacao.trim(),
                    ativo: true,
                  })
                  setTotemModalOpen(false)
                  loadCommonData()
                } catch (err: any) {
                  alert('Erro ao salvar totem: ' + (err.message || 'Verifique o identificador.'))
                }
              }}
              className="p-6 space-y-4 text-xs"
            >
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nome do Totem *</label>
                <input
                  type="text"
                  required
                  value={newTotemNome}
                  onChange={(e) => {
                    setNewTotemNome(e.target.value)
                    if (!newTotemIdentificador) {
                      setNewTotemIdentificador(
                        'web-' +
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9]/g, '-')
                            .replace(/-+/g, '-'),
                      )
                    }
                  }}
                  placeholder="Ex: Totem Portaria Sul"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Identificador Único (ID) *
                </label>
                <input
                  type="text"
                  required
                  value={newTotemIdentificador}
                  onChange={(e) => setNewTotemIdentificador(e.target.value)}
                  placeholder="Ex: web-totem-sul"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Usado internamente nas batidas (ex: web-totem-01, web-tablet-refeitorio)
                </span>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Localização Física</label>
                <input
                  type="text"
                  value={newTotemLocalizacao}
                  onChange={(e) => setNewTotemLocalizacao(e.target.value)}
                  placeholder="Ex: Entrada Principal / Recepção"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTotemModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl shadow-sm"
                >
                  Salvar Totem
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB: PERMISSÕES & GESTÃO DE USUÁRIOS */}
      {/* ======================================================== */}
      {(activeTab === 'usuarios' || (activeTab as any) === 'permissoes') && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-teal-600" />
                <span>Painel de Permissões & Gestão de Usuários</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Gerencie os níveis de acesso (Master, Intermediário, Básico e Totem) de todos os
                usuários do PontoIntel.
              </p>
            </div>

            <button
              onClick={() => {
                setUserActionMessage(null)
                setUserModalOpen(true)
              }}
              className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-2 shadow-sm transition-transform active:scale-95"
            >
              <Plus className="w-4 h-4 text-teal-400" />
              <span>Criar Novo Usuário</span>
            </button>
          </div>

          {/* Cards explicativos dos 4 níveis de perfil */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 bg-purple-50/70 border border-purple-200/80 rounded-2xl space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-purple-900">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-600" />
                <span>Master (Acesso Total)</span>
              </div>
              <p className="text-purple-800/80 text-[11px] leading-relaxed">
                Acesso irrestrito a todo o sistema: relatórios, espelho de ponto, lançamentos
                manuais, edição/exclusão de batidas e este painel de permissões.
              </p>
            </div>

            <div className="p-3.5 bg-blue-50/70 border border-blue-200/80 rounded-2xl space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-blue-900">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                <span>Intermediário (RH / Gestor)</span>
              </div>
              <p className="text-blue-800/80 text-[11px] leading-relaxed">
                Pode visualizar o Histórico geral e cadastrar/gerenciar Funcionários (fotos,
                biometria e QR). Não acessa Administração nem edita batidas.
              </p>
            </div>

            <div className="p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-emerald-900">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                <span>Básico (Colaborador)</span>
              </div>
              <p className="text-emerald-800/80 text-[11px] leading-relaxed">
                Acessa apenas "Meu Ponto" em modo somente leitura (seu próprio espelho mensal e
                histórico pessoal). Não altera batidas nem vê outros colaboradores.
              </p>
            </div>

            <div className="p-3.5 bg-teal-50/70 border border-teal-200/80 rounded-2xl space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-teal-900">
                <span className="w-2.5 h-2.5 rounded-full bg-teal-600" />
                <span>Totem (Terminal Quiosque)</span>
              </div>
              <p className="text-teal-800/80 text-[11px] leading-relaxed">
                Acesso exclusivo para terminais físicos: vai direto ao Totem em modo quiosque sem
                barra de navegação/sidebar. Pode ser compartilhado por link.
              </p>
            </div>
          </div>

          {/* Tabela de Usuários */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-4">Nome do Usuário</th>
                  <th className="py-3.5 px-4">E-mail</th>
                  <th className="py-3.5 px-4">Perfil Atual</th>
                  <th className="py-3.5 px-4">Colaborador Vinculado</th>
                  <th className="py-3.5 px-4">Link Direto (Totem)</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Alterar Nível / Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingUsers ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      Carregando usuários do sistema...
                    </td>
                  </tr>
                ) : usersList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      Nenhum usuário cadastrado.
                    </td>
                  </tr>
                ) : (
                  usersList.map((u) => {
                    const isPermanentMaster =
                      u.email.toLowerCase() === 'andre_scafuracf@hotmail.com'
                    let currentRole = u.role || 'basico'
                    if (isPermanentMaster || currentRole === 'admin') currentRole = 'master'
                    if (currentRole === 'usuario') currentRole = 'basico'

                    const roleBadgeStyles: Record<
                      string,
                      { bg: string; text: string; border: string; label: string }
                    > = {
                      master: {
                        bg: 'bg-purple-100',
                        text: 'text-purple-800',
                        border: 'border-purple-300',
                        label: 'Master',
                      },
                      intermediario: {
                        bg: 'bg-blue-100',
                        text: 'text-blue-800',
                        border: 'border-blue-300',
                        label: 'Intermediário',
                      },
                      basico: {
                        bg: 'bg-emerald-100',
                        text: 'text-emerald-800',
                        border: 'border-emerald-300',
                        label: 'Básico',
                      },
                      totem: {
                        bg: 'bg-teal-100',
                        text: 'text-teal-800',
                        border: 'border-teal-300',
                        label: 'Totem',
                      },
                    }
                    const badge = roleBadgeStyles[currentRole] || roleBadgeStyles.basico

                    const isTotemUser = currentRole === 'totem'
                    const totemToken = u.totem_token || ''
                    const fullTotemUrl = totemToken
                      ? `${window.location.origin}/totem?token=${totemToken}`
                      : ''
                    const isCopied = copiedTokenUserId === u.id

                    return (
                      <tr key={u.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-slate-800 text-teal-400 font-bold flex items-center justify-center text-xs flex-shrink-0">
                              {(u.name || u.email).charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <span className="font-bold text-slate-900 block">
                                {u.name || 'Sem nome'}
                              </span>
                              {isPermanentMaster && (
                                <span className="text-[10px] text-amber-600 font-semibold">
                                  Master Permanente (Criador)
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 font-mono text-[11px]">
                          {u.email}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.bg} ${badge.text} ${badge.border}`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
                            <span>{badge.label}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          {isTotemUser ? (
                            <span className="text-[11px] text-slate-400 italic">
                              Terminal Compartilhado
                            </span>
                          ) : (
                            <select
                              value={u.funcionario_id || ''}
                              onChange={(e) => handleLinkFuncionario(u, e.target.value)}
                              className="px-2 py-1 text-[11px] bg-slate-50 border border-slate-300 rounded-lg max-w-[160px] truncate focus:bg-white focus:outline-none"
                              title="Vincule a um colaborador para que o perfil Básico veja seu espelho"
                            >
                              <option value="">Nenhum vinculado</option>
                              {funcionarios.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.nome} ({f.matricula})
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {isTotemUser ? (
                            totemToken ? (
                              <div className="flex items-center gap-2 max-w-xs">
                                <div className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-600 truncate select-all">
                                  {fullTotemUrl}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(fullTotemUrl, u.id, 'user')}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all flex-shrink-0 ${
                                    isCopied
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-teal-50 text-teal-700 border border-teal-200 hover:bg-teal-100'
                                  }`}
                                  title="Copiar link direto para atalho do navegador"
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3 h-3" />
                                      <span>Copiado!</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copiar</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleRegenerateUserTotemToken(u)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors border border-teal-200 flex items-center gap-1"
                              >
                                <LinkIcon className="w-3 h-3" />
                                <span>Gerar Link Direto</span>
                              </button>
                            )
                          ) : (
                            <span className="text-[11px] text-slate-300">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                              u.verified
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                u.verified ? 'bg-emerald-500' : 'bg-amber-500'
                              }`}
                            />
                            <span>{u.verified ? 'Ativo' : 'Pendente'}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-2 flex-wrap">
                            {/* Ações específicas para usuário Totem */}
                            {isTotemUser && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleRegenerateUserTotemToken(u)}
                                  className="px-2 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors border border-teal-200"
                                  title="Regenerar token e invalidar link antigo"
                                >
                                  Regenerar Link
                                </button>
                                {totemToken && (
                                  <button
                                    type="button"
                                    onClick={() => handleRevokeUserTotemToken(u)}
                                    className="px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors border border-rose-200"
                                    title="Revogar link de auto-login do totem"
                                  >
                                    Revogar Link
                                  </button>
                                )}
                              </>
                            )}

                            {/* Seletor rápido de Perfil */}
                            {isPermanentMaster ? (
                              <span className="text-[11px] text-slate-400 italic">Fixo Master</span>
                            ) : (
                              <select
                                value={currentRole}
                                onChange={(e) =>
                                  handleUpdateUserRole(
                                    u,
                                    e.target.value as
                                      | 'master'
                                      | 'intermediario'
                                      | 'basico'
                                      | 'totem',
                                  )
                                }
                                className="px-2 py-1 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg hover:border-slate-400 focus:outline-none"
                              >
                                <option value="master">Promover a Master</option>
                                <option value="intermediario">Intermediário (RH)</option>
                                <option value="basico">Básico (Colaborador)</option>
                                <option value="totem">Totem (Terminal)</option>
                              </select>
                            )}

                            <button
                              onClick={() => handleToggleUserVerified(u)}
                              disabled={isPermanentMaster}
                              className="px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-40"
                              title={u.verified ? 'Desativar usuário' : 'Ativar usuário'}
                            >
                              {u.verified ? 'Desativar' : 'Ativar'}
                            </button>
                            <button
                              onClick={() => {
                                setSelectedUserForReset(u)
                                setNewPasswordValue('')
                                setResetModalOpen(true)
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors border border-teal-200"
                              title="Redefinir senha de acesso"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Senha</span>
                            </button>
                          </div>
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

      {/* ======================================================== */}
      {/* TAB 3: LANÇAMENTOS MANUAIS & CORREÇÃO */}
      {/* ======================================================== */}
      {activeTab === 'lancamentos' && (
        <div className="space-y-6">
          {!isAdmin && (
            <div className="p-3.5 bg-slate-100 border border-slate-300 text-slate-800 rounded-2xl flex items-center gap-3 text-xs">
              <div className="w-8 h-8 rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center flex-shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold block">Acesso Restrito: Apenas Administradores</span>
                <span className="text-slate-600">
                  Lançamentos manuais, preenchimento de horários em branco e edição de batidas são
                  exclusivos para o perfil administrador com dupla confirmação e registro em
                  auditoria.
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-teal-600" />
                <span>Lançamentos Manuais & Correção de Batidas</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Escolha entre o lançamento de dia completo com 4 horários, completar batidas em
                branco ou auditar/editar o histórico.
              </p>
            </div>

            {isAdmin ? (
              <button
                onClick={openNewManualModal}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl flex items-center gap-2 transition-colors border border-slate-200"
                title="Lançar uma batida avulsa individual"
              >
                <Plus className="w-4 h-4 text-slate-500" />
                <span>Batida Avulsa</span>
              </button>
            ) : (
              <div className="px-3 py-1.5 bg-slate-100 text-slate-500 text-xs rounded-xl flex items-center gap-1.5 border border-slate-200">
                <ShieldAlert className="w-3.5 h-3.5 text-slate-400" />
                <span>Apenas Admin pode lançar</span>
              </div>
            )}
          </div>

          {/* Sub-tabs Bar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            <button
              type="button"
              onClick={() => setManualSubTab('dia-completo')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                manualSubTab === 'dia-completo'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <CalendarDays className="w-4 h-4" />
              <span>Aba 1 — Lançamento de Dia Completo</span>
            </button>

            <button
              type="button"
              onClick={() => setManualSubTab('completar-branco')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                manualSubTab === 'completar-branco'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              <span>Aba 2 — Completar Horários em Branco</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setManualSubTab('historico')
                fetchManualLogs()
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                manualSubTab === 'historico'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Histórico & Edição de Batidas</span>
            </button>
          </div>

          {/* Sub-tab 1: Dia Completo */}
          {manualSubTab === 'dia-completo' && (
            <ManualFullDayTab
              funcionarios={funcionarios}
              currentUserEmail={user?.email || user?.name || 'admin'}
              isAdmin={isAdmin}
              onSuccess={(savedDate, savedFuncId) => {
                setFilterManualDate(savedDate)
                setFilterManualFuncionario(savedFuncId)
                fetchManualLogs()
              }}
            />
          )}

          {/* Sub-tab 2: Completar Horários em Branco */}
          {manualSubTab === 'completar-branco' && (
            <ManualFillMissingTab
              funcionarios={funcionarios}
              currentUserEmail={user?.email || user?.name || 'admin'}
              isAdmin={isAdmin}
              initialFuncionarioId={
                filterManualFuncionario !== 'Todos' ? filterManualFuncionario : funcionarios[0]?.id
              }
              initialDate={filterManualDate}
              onSuccess={(savedDate, savedFuncId) => {
                setFilterManualDate(savedDate)
                setFilterManualFuncionario(savedFuncId)
                fetchManualLogs()
              }}
            />
          )}

          {/* Sub-tab 3: Histórico, Auditoria & Edição de Batidas Existentes */}
          {manualSubTab === 'historico' && (
            <div className="space-y-4">
              {/* Filters for Manual logs */}
              <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-sm flex flex-wrap gap-4 items-center justify-between">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-slate-400" />
                    <input
                      type="date"
                      value={filterManualDate}
                      onChange={(e) => setFilterManualDate(e.target.value)}
                      className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <Filter className="w-4 h-4 text-slate-400" />
                    <select
                      value={filterManualFuncionario}
                      onChange={(e) => setFilterManualFuncionario(e.target.value)}
                      className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none"
                    >
                      <option value="Todos">Todos os Colaboradores</option>
                      {funcionarios.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.nome} ({f.matricula})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={openNewManualModal}
                    className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nova Batida Avulsa</span>
                  </button>
                  <button
                    onClick={fetchManualLogs}
                    className="p-2 text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition-colors"
                    title="Atualizar batidas"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingManual ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Table of logs matching current manual filter */}
              <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="py-3.5 px-4">Colaborador</th>
                      <th className="py-3.5 px-4">Tipo</th>
                      <th className="py-3.5 px-4">Data e Hora</th>
                      <th className="py-3.5 px-4">Origem / Método</th>
                      <th className="py-3.5 px-4">Justificativa</th>
                      <th className="py-3.5 px-4">Registrado Por</th>
                      <th className="py-3.5 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingManual ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-400">
                          Carregando batidas para correção...
                        </td>
                      </tr>
                    ) : manualLogs.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-400">
                          Nenhuma batida encontrada nesta data/filtro.
                        </td>
                      </tr>
                    ) : (
                      manualLogs.map((log) => {
                        const func = log.expand?.funcionario_id
                        const tipoMeta = getTipoMeta(log.tipo)
                        const dStr = log.data_hora_servidor
                          ? formatDateTime(log.data_hora_servidor, true)
                          : '—'

                        return (
                          <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-slate-900">{func?.nome || '—'}</div>
                              <div className="text-[10px] text-slate-400 font-mono">
                                {func?.matricula}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${tipoMeta.bg} ${tipoMeta.text} ${tipoMeta.border}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${tipoMeta.dot}`} />
                                <span>{tipoMeta.label}</span>
                              </span>
                            </td>
                            <td className="py-3.5 px-4 font-semibold text-slate-800 tabular-nums">
                              {dStr}
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  log.origem_registro === 'manual'
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {log.origem_registro === 'manual'
                                  ? 'Manual'
                                  : `Auto (${log.tipo_entrada})`}
                              </span>
                            </td>
                            <td
                              className="py-3.5 px-4 text-slate-600 max-w-xs truncate"
                              title={log.justificativa}
                            >
                              {log.justificativa ? (
                                <span className="italic">{log.justificativa}</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-slate-500 font-mono text-[11px]">
                              {log.registrado_por ||
                                (log.origem_registro === 'manual' ? 'Admin' : 'Totem')}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                {isAdmin ? (
                                  <>
                                    <button
                                      onClick={() => openEditManualModal(log)}
                                      className="p-1.5 text-slate-500 hover:text-teal-600 hover:bg-teal-50 rounded-lg transition-colors"
                                      title="Editar batida (Requer dupla confirmação)"
                                    >
                                      <Edit3 className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={() => handleDeleteManualRecord(log.id)}
                                      className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                      title="Excluir batida (Requer dupla confirmação)"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </>
                                ) : (
                                  <span
                                    className="text-[11px] text-slate-400 italic px-2"
                                    title="Apenas administradores podem editar ou excluir"
                                  >
                                    Somente leitura
                                  </span>
                                )}
                              </div>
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
      )}

      {/* ======================================================== */}
      {/* MODAL: NOVO / EDITAR LANÇAMENTO MANUAL */}
      {/* ======================================================== */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl border border-slate-200 animate-slide-up-success">
            <h3 className="text-lg font-bold text-slate-900 mb-1">
              {editingLogId ? 'Corrigir Batida de Ponto' : 'Novo Lançamento Manual'}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              {editingLogId
                ? 'Atualize os dados e certifique-se de registrar a justificativa da alteração.'
                : 'Insira a batida de ponto manual com justificativa para fins de auditoria.'}
            </p>

            {formError && (
              <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveManualRecord} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Colaborador *
                </label>
                <select
                  value={formFuncionarioId}
                  onChange={(e) => setFormFuncionarioId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40 font-medium"
                  required
                >
                  <option value="">Selecione o colaborador...</option>
                  {funcionarios.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome} ({f.matricula}) {f.setor ? `— ${f.setor}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data *</label>
                  <input
                    type="date"
                    value={formData}
                    onChange={(e) => setFormData(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Horário (HH:MM) *
                  </label>
                  <input
                    type="time"
                    value={formHora}
                    onChange={(e) => setFormHora(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none font-mono"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tipo de Batida *
                </label>
                <select
                  value={formTipo}
                  onChange={(e) => setFormTipo(e.target.value as PontoTipo)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none font-medium"
                >
                  <option value="entrada">Entrada</option>
                  <option value="pausa_inicio">Início de Pausa</option>
                  <option value="pausa_fim">Retorno de Pausa (Fim)</option>
                  <option value="saida">Saída</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Justificativa Obrigatória *
                </label>
                <textarea
                  rows={3}
                  value={formJustificativa}
                  onChange={(e) => setFormJustificativa(e.target.value)}
                  placeholder="Ex: Esqueceu de bater ponto ao retornar do almoço; Atestado médico; Correção de biometria"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
                  required
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  disabled={formSubmitting}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-4 py-2 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-xl shadow-sm transition-transform active:scale-95 disabled:opacity-50"
                >
                  {formSubmitting
                    ? 'Salvando...'
                    : editingLogId
                      ? 'Salvar Alterações'
                      : 'Confirmar Lançamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: CRIAR NOVO USUÁRIO */}
      {/* ======================================================== */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900 mb-1">Criar Novo Usuário Operador</h3>
            <p className="text-xs text-slate-500 mb-4">
              Permite autenticar no painel de administração e terminais de ponto.
            </p>

            {userActionMessage && (
              <div
                className={`mb-4 p-3 text-xs rounded-xl border flex items-center gap-2 ${
                  userActionMessage.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                {userActionMessage.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                )}
                <span>{userActionMessage.text}</span>
              </div>
            )}

            <form onSubmit={handleCreateUser} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nome Completo
                </label>
                <input
                  type="text"
                  placeholder="Ex: Carlos Santos"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail *</label>
                <input
                  type="email"
                  placeholder="nome@empresa.com.br"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Senha Provisória (mínimo 8 caracteres) *
                </label>
                <input
                  type="password"
                  placeholder="••••••••"
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none"
                  minLength={8}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nível de Perfil *
                  </label>
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none font-medium"
                  >
                    <option value="master">Master (Total)</option>
                    <option value="intermediario">Intermediário (RH)</option>
                    <option value="basico">Básico (Colaborador)</option>
                    <option value="totem">Totem (Terminal Quiosque)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vincular a Colaborador
                  </label>
                  <select
                    value={newUserFuncionarioId}
                    onChange={(e) => setNewUserFuncionarioId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none"
                  >
                    <option value="">Nenhum (ou definir depois)</option>
                    {funcionarios.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-xl shadow-sm"
                >
                  Criar Usuário
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: REDEFINIR SENHA */}
      {/* ======================================================== */}
      {resetModalOpen && selectedUserForReset && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900 mb-1">Redefinir Senha</h3>
            <p className="text-xs text-slate-500 mb-4">
              Colaborador: <strong className="text-slate-800">{selectedUserForReset.email}</strong>
            </p>

            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nova Senha (mín. 8 caracteres) *
                </label>
                <input
                  type="password"
                  value={newPasswordValue}
                  onChange={(e) => setNewPasswordValue(e.target.value)}
                  placeholder="Nova senha segura"
                  minLength={8}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none"
                  required
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-xl shadow-sm"
                >
                  Confirmar Redefinição
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Double confirmation modal for admin operations */}
      <DoubleConfirmModal
        open={isAdminDoubleConfirmOpen}
        action={adminDoubleConfirmAction}
        onClose={() => {
          setIsAdminDoubleConfirmOpen(false)
          setAdminDoubleConfirmAction(null)
        }}
      />
    </div>
  )
}
