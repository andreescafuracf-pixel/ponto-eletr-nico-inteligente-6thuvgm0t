import type { PontoLog, PontoTipo } from '@/types/ponto'

export interface DailySummary {
  date: string // YYYY-MM-DD
  funcionarioId: string
  firstEntry: string | null // HH:MM
  lastExit: string | null // HH:MM
  totalWorkedMinutes: number
  totalPauseMinutes: number
  totalWorkedFormatted: string // HH:MM
  totalPauseFormatted: string // HH:MM
  isOpen: boolean // true if currently clocked in without exit
  logs: PontoLog[]
}

/**
 * Helper to convert minutes to HH:MM format
 */
export function formatMinutes(totalMinutes: number): string {
  const safeMinutes = Math.max(0, Math.round(totalMinutes))
  const hours = Math.floor(safeMinutes / 60)
  const minutes = safeMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/**
 * Extracts "HH:MM" string from ISO or date string
 */
export function extractTimeHHMM(dateStr?: string | null): string | null {
  if (!dateStr) return null
  try {
    const d = new Date(dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z')
    if (isNaN(d.getTime())) {
      // try fallback parse
      const parts = dateStr.split(' ')
      if (parts[1]) return parts[1].slice(0, 5)
      return null
    }
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  } catch {
    return null
  }
}

/**
 * Parses date string into timestamp ms
 */
export function parseDateMs(dateStr?: string | null): number {
  if (!dateStr) return 0
  const normalized = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z'
  const ms = new Date(normalized).getTime()
  return isNaN(ms) ? 0 : ms
}

/**
 * Infer the next expected PontoTipo for an employee given the current day's logs.
 * Sequence:
 *   no logs today -> entrada
 *   last was entrada -> pausa_inicio
 *   last was pausa_inicio -> pausa_fim
 *   last was pausa_fim -> saida
 *   last was saida -> entrada (new cycle)
 */
export function inferNextTipo(todayLogs: PontoLog[]): PontoTipo {
  if (!todayLogs || todayLogs.length === 0) {
    return 'entrada'
  }

  // Sort ascending by time
  const sorted = [...todayLogs].sort((a, b) => {
    return parseDateMs(a.data_hora_servidor) - parseDateMs(b.data_hora_servidor)
  })

  const last = sorted[sorted.length - 1]
  const lastTipo: PontoTipo = last.tipo || 'entrada'

  switch (lastTipo) {
    case 'entrada':
      return 'pausa_inicio'
    case 'pausa_inicio':
      return 'pausa_fim'
    case 'pausa_fim':
      return 'saida'
    case 'saida':
      return 'entrada'
    default:
      return 'entrada'
  }
}

/**
 * Calculates worked and pause hours for a single day's logs of an employee.
 * Logic:
 *   Pairwise tracking:
 *   - entrada starts worked interval
 *   - pausa_inicio stops worked interval, starts pause interval
 *   - pausa_fim stops pause interval, resumes worked interval
 *   - saida stops worked interval
 *   - If still open (ended in entrada or pausa_fim) without saida, calculate up to now
 */
export function calculateDailyWorkHours(logs: PontoLog[], nowMs = Date.now()): DailySummary {
  if (!logs || logs.length === 0) {
    return {
      date: '',
      funcionarioId: '',
      firstEntry: null,
      lastExit: null,
      totalWorkedMinutes: 0,
      totalPauseMinutes: 0,
      totalWorkedFormatted: '00:00',
      totalPauseFormatted: '00:00',
      isOpen: false,
      logs: [],
    }
  }

  // Sort ascending chronologically
  const sorted = [...logs].sort(
    (a, b) => parseDateMs(a.data_hora_servidor) - parseDateMs(b.data_hora_servidor),
  )

  const firstLog = sorted[0]
  const dateStr = firstLog.data_hora_servidor ? firstLog.data_hora_servidor.split(' ')[0] : ''
  const funcionarioId = firstLog.funcionario_id

  let workedMs = 0
  let pauseMs = 0

  let workStartTime: number | null = null
  let pauseStartTime: number | null = null
  let firstEntryTime: string | null = null
  let lastExitTime: string | null = null

  for (const log of sorted) {
    const logTimeMs = parseDateMs(log.data_hora_servidor)
    const tipo: PontoTipo = log.tipo || 'entrada'

    if (tipo === 'entrada') {
      if (!firstEntryTime) {
        firstEntryTime = extractTimeHHMM(log.data_hora_servidor)
      }
      // If we were already in work without an exit, add the segment up to this new entry
      if (workStartTime !== null) {
        workedMs += Math.max(0, logTimeMs - workStartTime)
      }
      workStartTime = logTimeMs
      pauseStartTime = null
    } else if (tipo === 'pausa_inicio') {
      if (workStartTime !== null) {
        workedMs += Math.max(0, logTimeMs - workStartTime)
        workStartTime = null
      }
      pauseStartTime = logTimeMs
    } else if (tipo === 'pausa_fim') {
      if (pauseStartTime !== null) {
        pauseMs += Math.max(0, logTimeMs - pauseStartTime)
        pauseStartTime = null
      }
      workStartTime = logTimeMs
    } else if (tipo === 'saida') {
      if (workStartTime !== null) {
        workedMs += Math.max(0, logTimeMs - workStartTime)
        workStartTime = null
      }
      if (pauseStartTime !== null) {
        pauseMs += Math.max(0, logTimeMs - pauseStartTime)
        pauseStartTime = null
      }
      lastExitTime = extractTimeHHMM(log.data_hora_servidor)
    }
  }

  const isOpen = workStartTime !== null || pauseStartTime !== null

  // If still open and the date is today, add elapsed time up to nowMs
  const isToday =
    dateStr === new Date().toISOString().slice(0, 10) ||
    (firstLog.data_hora_servidor &&
      new Date(firstLog.data_hora_servidor).toDateString() === new Date().toDateString())

  if (isOpen && isToday) {
    if (workStartTime !== null) {
      workedMs += Math.max(0, nowMs - workStartTime)
    }
    if (pauseStartTime !== null) {
      pauseMs += Math.max(0, nowMs - pauseStartTime)
    }
  }

  const totalWorkedMinutes = workedMs / (1000 * 60)
  const totalPauseMinutes = pauseMs / (1000 * 60)

  return {
    date: dateStr,
    funcionarioId,
    firstEntry: firstEntryTime,
    lastExit: lastExitTime,
    totalWorkedMinutes,
    totalPauseMinutes,
    totalWorkedFormatted: formatMinutes(totalWorkedMinutes),
    totalPauseFormatted: formatMinutes(totalPauseMinutes),
    isOpen,
    logs: sorted,
  }
}

/**
 * Group an array of logs by funcionario and by day
 */
export function groupLogsByDayAndFuncionario(logs: PontoLog[]): Map<string, DailySummary> {
  const map = new Map<string, PontoLog[]>()

  for (const log of logs) {
    const date = log.data_hora_servidor ? log.data_hora_servidor.split(' ')[0] : 'sem-data'
    const key = `${date}___${log.funcionario_id}`
    const existing = map.get(key) || []
    existing.push(log)
    map.set(key, existing)
  }

  const summaryMap = new Map<string, DailySummary>()
  map.forEach((dayLogs, key) => {
    summaryMap.set(key, calculateDailyWorkHours(dayLogs))
  })

  return summaryMap
}

/**
 * Returns user-friendly metadata for PontoTipo (badge label, colors, icon name)
 */
export function getTipoMeta(tipo?: PontoTipo): {
  label: string
  bg: string
  text: string
  border: string
  dot: string
  actionName: string
} {
  switch (tipo) {
    case 'entrada':
      return {
        label: 'Entrada',
        actionName: 'ENTRADA',
        bg: 'bg-emerald-50 dark:bg-emerald-950/40',
        text: 'text-emerald-700 dark:text-emerald-300',
        border: 'border-emerald-200 dark:border-emerald-800',
        dot: 'bg-emerald-500',
      }
    case 'saida':
      return {
        label: 'Saída',
        actionName: 'SAÍDA',
        bg: 'bg-rose-50 dark:bg-rose-950/40',
        text: 'text-rose-700 dark:text-rose-300',
        border: 'border-rose-200 dark:border-rose-800',
        dot: 'bg-rose-500',
      }
    case 'pausa_inicio':
      return {
        label: 'Início Pausa',
        actionName: 'INÍCIO DE PAUSA',
        bg: 'bg-amber-50 dark:bg-amber-950/40',
        text: 'text-amber-700 dark:text-amber-300',
        border: 'border-amber-200 dark:border-amber-800',
        dot: 'bg-amber-500',
      }
    case 'pausa_fim':
      return {
        label: 'Fim Pausa',
        actionName: 'RETORNO DA PAUSA',
        bg: 'bg-blue-50 dark:bg-blue-950/40',
        text: 'text-blue-700 dark:text-blue-300',
        border: 'border-blue-200 dark:border-blue-800',
        dot: 'bg-blue-500',
      }
    default:
      return {
        label: 'Entrada',
        actionName: 'ENTRADA',
        bg: 'bg-slate-50',
        text: 'text-slate-700',
        border: 'border-slate-200',
        dot: 'bg-slate-400',
      }
  }
}
