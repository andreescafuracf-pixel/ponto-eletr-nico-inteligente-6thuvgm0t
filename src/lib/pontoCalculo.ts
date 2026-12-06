import type { PontoLog, PontoTipo } from '@/types/ponto'
import { extractTimeHHMM, extractDateYMD, parseDateMs, getTodayYMD } from './dateUtils'

export { extractTimeHHMM, extractDateYMD, parseDateMs, getTodayYMD }

export interface DailySummary {
  date: string // YYYY-MM-DD (local)
  funcionarioId: string
  firstEntry: string | null // HH:MM (local)
  lastExit: string | null // HH:MM (local)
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
 *   - Ruído pareado: uma "entrada" recebida com pausa em aberto é ignorada
 *     (o totem pode registrar o retorno do intervalo como "entrada"), para que
 *     o par pausa_inicio + pausa_fim sempre compute a pausa do dia. Uma
 *     "pausa_inicio" duplicada não reinicia a pausa (mantém a primeira) e um
 *     "pausa_fim" sem pausa aberta não descarta o bloco de trabalho corrente.
 *   - Batches with same timestamp (zero interval) add 0 worked/pause ms.
 *   - If still open and the day is today, only add elapsed time if nowMs > start and within reasonable bounds (e.g. <= 16h).
 *   - Never compute negative durations or unbounded intervals.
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

  // Sort ascending chronologically by UTC timestamp
  const sorted = [...logs].sort(
    (a, b) => parseDateMs(a.data_hora_servidor) - parseDateMs(b.data_hora_servidor),
  )

  const firstLog = sorted[0]
  // Extract local date key YYYY-MM-DD
  const dateStr = extractDateYMD(firstLog.data_hora_servidor) || ''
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
      // Ruído: entrada com pausa em aberto (retorno do intervalo batido no totem
      // como "entrada") não pode descartar a pausa nem reabrir bloco de trabalho.
      if (pauseStartTime !== null) {
        continue
      }
      // If we were already in work without an exit, add the segment up to this new entry
      if (workStartTime !== null) {
        workedMs += Math.max(0, logTimeMs - workStartTime)
      }
      workStartTime = logTimeMs
    } else if (tipo === 'pausa_inicio') {
      // Pausa já em aberto: mantém a primeira (ignora batida duplicada).
      if (pauseStartTime !== null) {
        continue
      }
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
      // Só abre novo bloco de trabalho se não houver um já aberto
      // (pausa_fim órfão não pode descartar o trecho trabalhado corrente).
      if (workStartTime === null) {
        workStartTime = logTimeMs
      }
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

  // Check if this date is today in the local timezone (America/Sao_Paulo)
  const todayLocal = getTodayYMD()
  const isToday = dateStr === todayLocal

  // If still open and the date is TODAY, we can calculate active duration up to nowMs.
  // Note: if the date is in the past, an unclosed punch shouldn't run forever;
  // it simply stops at the last recorded punch so we don't get astronomical numbers.
  if (isOpen && isToday) {
    if (workStartTime !== null && nowMs >= workStartTime) {
      const elapsed = nowMs - workStartTime
      // Cap at 16 hours to protect against abnormal system clocks
      if (elapsed > 0 && elapsed < 16 * 3600 * 1000) {
        workedMs += elapsed
      }
    }
    if (pauseStartTime !== null && nowMs >= pauseStartTime) {
      const elapsed = nowMs - pauseStartTime
      if (elapsed > 0 && elapsed < 16 * 3600 * 1000) {
        pauseMs += elapsed
      }
    }
  }

  const totalWorkedMinutes = Math.max(0, workedMs / (1000 * 60))
  const totalPauseMinutes = Math.max(0, pauseMs / (1000 * 60))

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
 * Group an array of logs by funcionario and by day using LOCAL date (America/Sao_Paulo)
 */
export function groupLogsByDayAndFuncionario(logs: PontoLog[]): Map<string, DailySummary> {
  const map = new Map<string, PontoLog[]>()

  for (const log of logs) {
    const localDate = extractDateYMD(log.data_hora_servidor) || 'sem-data'
    const key = `${localDate}___${log.funcionario_id}`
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
