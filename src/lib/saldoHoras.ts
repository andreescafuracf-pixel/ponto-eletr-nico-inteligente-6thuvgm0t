/**
 * Utilitários para saldo de horas em formato HH:MM, aceitando valores
 * negativos (ex.: "-05:45"). O motor de cálculo da folha não é alterado —
 * estas funções apenas consomem os totais existentes (minutos).
 */

/**
 * Converte minutos (podendo ser negativos) em HH:MM com sinal.
 * Ex.: 750 -> "12:30"; -345 -> "-05:45"; 0 -> "00:00"
 */
export function formatSignedMinutes(totalMinutes: number): string {
  const safe = Math.round(totalMinutes || 0)
  const sign = safe < 0 ? '-' : ''
  const abs = Math.abs(safe)
  const hours = Math.floor(abs / 60)
  const minutes = abs % 60
  return `${sign}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/**
 * Converte texto digitado ("12:30", "-05:45", "5:45", "12h30", "750") em minutos.
 * Retorna null quando o valor é inválido. Aceita sinal de menos no início
 * (e também no fim, ex.: "05:45-"). Aceita horas acima de 99.
 */
export function parseSignedHHMM(raw: string): number | null {
  if (!raw) return null
  let text = String(raw).trim().replace(/\s+/g, '')
  if (!text) return null

  // Sinal negativo no início ou no fim
  let negative = false
  if (text.startsWith('-')) {
    negative = true
    text = text.slice(1)
  } else if (text.endsWith('-')) {
    negative = true
    text = text.slice(0, -1)
  }

  // Formato HH:MM ou H:MM
  const hhmm = /^(\d{1,4}):([0-5]\d)$/.exec(text)
  if (hhmm) {
    const minutes = parseInt(hhmm[1], 10) * 60 + parseInt(hhmm[2], 10)
    return negative ? -minutes : minutes
  }

  // Formato HHhMM ou HHh (ex.: 12h30, 8h)
  const hhmmH = /^(\d{1,4})h([0-5]\d)?$/.exec(text)
  if (hhmmH) {
    const minutes = parseInt(hhmmH[1], 10) * 60 + (hhmmH[2] ? parseInt(hhmmH[2], 10) : 0)
    return negative ? -minutes : minutes
  }

  // Somente números: interpreta como horas inteiras (ex.: "12" -> 12:00)
  const onlyDigits = /^(\d{1,4})$/.exec(text)
  if (onlyDigits) {
    const minutes = parseInt(onlyDigits[1], 10) * 60
    return negative ? -minutes : minutes
  }

  return null
}

/**
 * Resultado consolidado das horas do rodapé da folha.
 */
export interface SaldoConsolidado {
  /** Horas Extras Antigas em minutos (0 quando não informado) */
  horasExtrasAntigasMinutos: number
  /** Horas Atuais (calculadas do mês) em minutos */
  horasAtuaisMinutos: number
  /** Saldo Final = Horas Atuais + Horas Extras Antigas (subtrai quando negativo) */
  saldoFinalMinutos: number
  /** true quando há valor antigo informado (registro existe no banco) */
  temValorAntigo: boolean
}
