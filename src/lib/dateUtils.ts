/**
 * Timezone utilities for PontoIntel
 * Default timezone: America/Sao_Paulo (Brasília, UTC-3)
 */

export const APP_TIMEZONE = 'America/Sao_Paulo'

/**
 * Normalizes any PocketBase / DB timestamp into a reliable ISO-8601 UTC string.
 * Examples:
 *   "2026-10-06 15:34:43.000Z" -> "2026-10-06T15:34:43.000Z"
 *   "2026-10-06 15:34:43"      -> "2026-10-06T15:34:43Z"
 *   "2026-10-06T15:34:43.325Z" -> "2026-10-06T15:34:43.325Z"
 *
 * If the input is already a full ISO string with timezone or Z, it preserves it.
 * If the input is in format "YYYY-MM-DD HH:mm:ss" without offset, PocketBase stores dates in UTC,
 * so we append 'Z'.
 */
export function normalizeDateToISO(dateStr?: string | null): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null
  const trimmed = dateStr.trim()
  if (!trimmed) return null

  // If already ends with Z or has offset like +03:00 / -03:00
  if (/[zZ]$/.test(trimmed) || /[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    return trimmed.replace(' ', 'T')
  }

  // Format "YYYY-MM-DD HH:mm:ss" or "YYYY-MM-DDTHH:mm:ss" -> assume UTC as PocketBase standard
  if (trimmed.includes(' ')) {
    return trimmed.replace(' ', 'T') + 'Z'
  }
  if (trimmed.includes('T')) {
    return trimmed + 'Z'
  }

  // Fallback: e.g. "YYYY-MM-DD" -> append T00:00:00Z
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00Z`
  }

  return trimmed
}

/**
 * Parses date string into a Date object representing the exact point in time (UTC instant).
 */
export function parseToDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null
  const iso = normalizeDateToISO(dateStr)
  if (!iso) return null
  const d = new Date(iso)
  return isNaN(d.getTime()) ? null : d
}

/**
 * Parses date string into timestamp ms (epoch time)
 */
export function parseDateMs(dateStr?: string | null): number {
  const d = parseToDate(dateStr)
  return d ? d.getTime() : 0
}

/**
 * Extracts "HH:MM" string formatted in the given timezone (default: America/Sao_Paulo)
 */
export function extractTimeHHMM(
  dateStr?: string | null,
  timeZone: string = APP_TIMEZONE,
): string | null {
  const d = parseToDate(dateStr)
  if (!d) return null
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d)
  } catch {
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false })
  }
}

/**
 * Extracts "YYYY-MM-DD" date key formatted in the given timezone (default: America/Sao_Paulo).
 * CRITICAL for grouping: a punch at 2026-10-06 01:00 UTC is 2026-10-05 22:00 in America/Sao_Paulo!
 */
export function extractDateYMD(
  dateStr?: string | null,
  timeZone: string = APP_TIMEZONE,
): string | null {
  const d = parseToDate(dateStr)
  if (!d) return null
  try {
    // formatToParts gives us exact year, month, day in target timezone
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d)

    const year = parts.find((p) => p.type === 'year')?.value
    const month = parts.find((p) => p.type === 'month')?.value
    const day = parts.find((p) => p.type === 'day')?.value

    if (year && month && day) {
      return `${year}-${month}-${day}`
    }
  } catch {
    // fallback
  }

  // Fallback using pt-BR split or UTC
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dayStr = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dayStr}`
}

/**
 * Formats a timestamp into full date and time string in America/Sao_Paulo.
 * e.g. "06/10/2026 12:34" or "06/10/2026 12:34:56"
 */
export function formatDateTime(
  dateStr?: string | null,
  includeSeconds: boolean = false,
  timeZone: string = APP_TIMEZONE,
): string {
  const d = parseToDate(dateStr)
  if (!d) return '—'
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      ...(includeSeconds ? { second: '2-digit' } : {}),
      hour12: false,
    }).format(d)
  } catch {
    return d.toLocaleString('pt-BR')
  }
}

/**
 * Formats a timestamp into date only "DD/MM/YYYY" in America/Sao_Paulo.
 */
export function formatDate(dateStr?: string | null, timeZone: string = APP_TIMEZONE): string {
  const d = parseToDate(dateStr)
  if (!d) return '—'
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d)
  } catch {
    return d.toLocaleDateString('pt-BR')
  }
}

/**
 * Returns today's YYYY-MM-DD in the local timezone (America/Sao_Paulo).
 */
export function getTodayYMD(timeZone: string = APP_TIMEZONE): string {
  return extractDateYMD(new Date().toISOString(), timeZone) || new Date().toISOString().slice(0, 10)
}

/**
 * Converts a local wall-clock date and time string ("YYYY-MM-DD", "HH:MM")
 * in America/Sao_Paulo into an ISO UTC string suitable for storage in PocketBase.
 *
 * Example:
 *   localToUTCISO("2026-10-06", "12:34")
 *   In America/Sao_Paulo (UTC-3), 12:34 corresponds to 15:34:00 UTC.
 *   Returns "2026-10-06 15:34:00.000Z" (or ISO string format).
 */
export function localToUTCISO(
  dateYMD: string,
  timeHHMM: string,
  timeZone: string = APP_TIMEZONE,
): string {
  const [yearStr, monthStr, dayStr] = dateYMD.split('-')
  const [hourStr, minStr, secStr] = timeHHMM.split(':')

  const targetYear = parseInt(yearStr, 10)
  const targetMonth = parseInt(monthStr, 10)
  const targetDay = parseInt(dayStr, 10)
  const targetHour = parseInt(hourStr, 10) || 0
  const targetMinute = parseInt(minStr, 10) || 0
  const targetSecond = parseInt(secStr || '0', 10) || 0

  // We find the UTC timestamp whose representation in `timeZone` matches these target values.
  // Initial guess: UTC time with identical numbers
  let utcGuess = Date.UTC(
    targetYear,
    targetMonth - 1,
    targetDay,
    targetHour,
    targetMinute,
    targetSecond,
  )

  // Iteratively adjust (converges in 1-2 steps)
  for (let i = 0; i < 3; i++) {
    const d = new Date(utcGuess)
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hour12: false,
    })

    const parts = formatter.formatToParts(d)
    const getVal = (type: string) => {
      const v = parts.find((p) => p.type === type)?.value
      return v ? parseInt(v, 10) : 0
    }

    const curYear = getVal('year')
    const curMonth = getVal('month')
    const curDay = getVal('day')
    let curHour = getVal('hour')
    if (curHour === 24) curHour = 0
    const curMin = getVal('minute')
    const curSec = getVal('second')

    const diffMs =
      Date.UTC(targetYear, targetMonth - 1, targetDay, targetHour, targetMinute, targetSecond) -
      Date.UTC(curYear, curMonth - 1, curDay, curHour, curMin, curSec)

    if (diffMs === 0) break
    utcGuess += diffMs
  }

  const finalDate = new Date(utcGuess)
  // PocketBase date format is "YYYY-MM-DD HH:mm:ss.sssZ" or ISO string
  return finalDate.toISOString().replace('T', ' ')
}

/**
 * Returns UTC range string for a given local day YYYY-MM-DD in America/Sao_Paulo.
 * Useful for PB filter queries like `data_hora_servidor >= "${start}" && data_hora_servidor <= "${end}"`.
 */
export function getLocalDayUTCRange(
  dateYMD: string,
  timeZone: string = APP_TIMEZONE,
): { start: string; end: string } {
  const start = localToUTCISO(dateYMD, '00:00:00', timeZone)
  const end = localToUTCISO(dateYMD, '23:59:59', timeZone)
  return { start, end }
}

/**
 * Returns UTC range string for an entire local month in America/Sao_Paulo.
 */
export function getLocalMonthUTCRange(
  year: number,
  month: number,
  timeZone: string = APP_TIMEZONE,
): { start: string; end: string } {
  const startDayStr = `${year}-${String(month).padStart(2, '0')}-01`
  const lastDay = new Date(year, month, 0).getDate()
  const endDayStr = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`

  const start = localToUTCISO(startDayStr, '00:00:00', timeZone)
  const end = localToUTCISO(endDayStr, '23:59:59', timeZone)
  return { start, end }
}
