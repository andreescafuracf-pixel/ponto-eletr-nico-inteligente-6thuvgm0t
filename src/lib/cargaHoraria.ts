import { formatSignedMinutes } from '@/lib/saldoHoras'

/**
 * Carga Horária Semanal e fechamento do banco de horas do colaborador.
 *
 * Consome os totais já calculados pelo motor da folha
 * (computeMonthlySummary) — não altera o motor de cálculo.
 *
 * Fórmula de fechamento:
 *   Carga Esperada do Mês = (carga semanal ÷ 5) × dias úteis do mês (seg–sex)
 *   Saldo Banco de Horas  = Horas Atuais + Horas Extras Antigas − Carga Esperada
 *
 * Positivo  = colaborador estourou a jornada → empresa deve horas (crédito no banco).
 * Negativo  = colaborador deve horas à empresa.
 * Zero      = jornada exatamente cumprida.
 */

/** Carga semanal padrão (CLT) em horas decimais, usada quando o campo está vazio. */
export const CARGA_SEMANAL_PADRAO_HORAS = 44

/**
 * Aceita "44", "44:00", "44,5", "44.5", "36h", "20h30" e devolve horas decimais
 * (ex.: 44.5). Retorna null quando inválido, vazio ou negativo. Limita a 80h.
 */
export function parseCargaSemanalHoras(raw: string): number | null {
  if (!raw) return null
  const text = String(raw).trim().replace(/\s+/g, '').replace(',', '.')
  if (!text) return null

  let negative = false
  let body = text
  if (body.startsWith('-')) {
    negative = true
    body = body.slice(1)
  } else if (body.endsWith('-')) {
    negative = true
    body = body.slice(0, -1)
  }
  if (negative) return null

  // Formato HH:MM ou HHhMM
  const hhmm = /^(\d{1,2})(?::|h)([0-5]\d)$/.exec(body)
  if (hhmm) {
    const horas = parseInt(hhmm[1], 10) + parseInt(hhmm[2], 10) / 60
    return validarCarga(horas)
  }

  // HHh ou HH: (horas inteiras com sufixo)
  const horasSolta = /^(\d{1,2})(?:h|:)?$/.exec(body)
  if (horasSolta) {
    return validarCarga(parseInt(horasSolta[1], 10))
  }

  // Decimal com ponto ("44.5") — já normalizado da vírgula acima
  const decimal = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(body)
  if (decimal) {
    return validarCarga(parseFloat(`${decimal[1]}.${decimal[2] || '0'}`))
  }

  return null
}

function validarCarga(horas: number): number | null {
  if (!Number.isFinite(horas) || horas <= 0 || horas > 80) return null
  // Arredonda para 2 casas para evitar ruído de ponto flutuante
  return Math.round(horas * 100) / 100
}

/**
 * Converte carga semanal em horas decimais para minutos semanais.
 * Aceita null/undefined/0 e devolve o padrão (44h).
 */
export function cargaSemanalParaMinutos(cargaHoras: number | null | undefined): number {
  const horas = cargaHoras && cargaHoras > 0 ? cargaHoras : CARGA_SEMANAL_PADRAO_HORAS
  return Math.round(horas * 60)
}

/**
 * Dias úteis (segunda a sexta) de um mês/ano, descontando feriados marcados
 * (datas "YYYY-MM-DD" informadas em `feriadosYMD`). O dia 1 é considerado o
 * mês corrente do espelho.
 */
export function contarDiasUteis(
  year: number,
  month: number,
  feriadosYMD?: Iterable<string> | null,
): number {
  const feriados = feriadosYMD ? new Set(feriadosYMD) : null
  const totalDias = new Date(year, month, 0).getDate()
  let diasUteis = 0
  for (let day = 1; day <= totalDias; day++) {
    const dow = new Date(year, month - 1, day).getDay()
    if (dow === 0 || dow === 6) continue
    if (feriados) {
      const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      if (feriados.has(ymd)) continue
    }
    diasUteis++
  }
  return diasUteis
}

/** Alias semântico usado pelo rodapé da folha (mesmo cálculo de contarDiasUteis). */
export function calcularDiasUteisNoMes(
  year: number,
  month: number,
  feriadosYMD?: Iterable<string> | null,
): number {
  return contarDiasUteis(year, month, feriadosYMD)
}

/**
 * Carga esperada do mês em minutos: (carga semanal ÷ 5) × dias úteis.
 * Divisão por 5 = semana comercial padrão (seg–sex).
 */
export function calcularCargaEsperadaMesMinutos(
  cargaHoras: number | null | undefined,
  year: number,
  month: number,
  feriadosYMD?: Iterable<string> | null,
): number {
  const minutosSemanais = cargaSemanalParaMinutos(cargaHoras)
  const diasUteis = contarDiasUteis(year, month, feriadosYMD)
  return Math.round((minutosSemanais / 5) * diasUteis)
}

/** Saldo Banco de Horas em minutos: Atuais + Extras Antigas − Carga Esperada. */
export function calcularSaldoBancoHorasMinutos(
  workedMinutesTotal: number,
  horasExtrasAntigasMinutos: number | null | undefined,
  cargaEsperadaMinutos: number,
): number {
  return Math.round(workedMinutesTotal + (horasExtrasAntigasMinutos || 0) - cargaEsperadaMinutos)
}

/**
 * Resultado do fechamento do banco de horas de um colaborador no período.
 */
export interface FechamentoBancoHoras {
  /** Carga horária semanal em minutos (já com padrão aplicado) */
  cargaSemanalMinutos: number
  /** Carga semanal usada, em horas decimais (44 quando não informada) */
  cargaSemanalHoras: number
  /** true quando a carga veio do padrão (campo vazio no cadastro) */
  cargaUsouPadrao: boolean
  /** Dias úteis (seg–sex) do mês */
  diasUteisMes: number
  /** Carga esperada do mês em minutos */
  cargaEsperadaMinutos: number
  /** Horas Atuais (calculadas do mês) em minutos */
  horasAtuaisMinutos: number
  /** Horas Extras Antigas em minutos (0 quando não informadas) */
  horasExtrasAntigasMinutos: number
  /** Saldo Banco de Horas = Atuais + Antigas − Esperada (negativo = deve) */
  saldoBancoMinutos: number
  /** true quando o colaborador está com crédito (saldo positivo) */
  ehCredito: boolean
  /** true quando o saldo é exatamente zero */
  ehZerado: boolean
  /** Saldo formatado em HH:MM com sinal */
  saldoFormatado: string
  /** Frase clara de fechamento, ex.: "Banco de horas: crédito de 12:30 para o colaborador" */
  fraseFechamento: string
}

/**
 * Calcula o fechamento completo do banco de horas. Somente consome os totais
 * existentes — o motor de cálculo da folha não é alterado.
 */
export function calcularFechamentoBancoHoras(params: {
  workedMinutesTotal: number
  horasExtrasAntigasMinutos?: number | null
  cargaHoras?: number | null
  year: number
  month: number
}): FechamentoBancoHoras {
  const cargaUsouPadrao = !(params.cargaHoras && params.cargaHoras > 0)
  const cargaSemanalHoras = cargaUsouPadrao
    ? CARGA_SEMANAL_PADRAO_HORAS
    : (params.cargaHoras as number)
  const cargaSemanalMinutos = cargaSemanalParaMinutos(cargaSemanalHoras)
  const diasUteisMes = contarDiasUteis(params.year, params.month)
  const cargaEsperadaMinutos = Math.round((cargaSemanalMinutos / 5) * diasUteisMes)

  const antigas = params.horasExtrasAntigasMinutos || 0
  const saldoBancoMinutos = params.workedMinutesTotal + antigas - cargaEsperadaMinutos

  const saldoFormatado = formatarHHMMComSinal(saldoBancoMinutos)
  const ehZerado = saldoBancoMinutos === 0
  const ehCredito = saldoBancoMinutos > 0

  let fraseFechamento: string
  if (ehZerado) {
    fraseFechamento = 'Banco de horas: jornada do mês integralmente cumprida (saldo zerado).'
  } else if (ehCredito) {
    fraseFechamento = `Banco de horas: crédito de ${formatarHHMMComSinal(
      saldoBancoMinutos,
    )} para o colaborador`
  } else {
    fraseFechamento = `Banco de horas: colaborador deve ${formatarHHMMComSinal(
      saldoBancoMinutos,
    )} à empresa`
  }

  return {
    cargaSemanalMinutos,
    cargaSemanalHoras,
    cargaUsouPadrao,
    diasUteisMes,
    cargaEsperadaMinutos,
    horasAtuaisMinutos: params.workedMinutesTotal,
    horasExtrasAntigasMinutos: antigas,
    saldoBancoMinutos,
    ehCredito,
    ehZerado,
    saldoFormatado,
    fraseFechamento,
  }
}

/** Minutos negativos → "-HH:MM"; positivos → "HH:MM" (sem "+"). Reusa o formatador do projeto. */
export function formatarHHMMComSinal(totalMinutes: number): string {
  return formatSignedMinutes(Math.round(totalMinutes || 0))
}

/** Carga semanal (horas decimais) em texto legível: 44 → "44:00h", 44.5 → "44:30h". */
export function formatarCargaSemanalHoras(cargaHoras: number | null | undefined): string {
  const horas = cargaHoras && cargaHoras > 0 ? cargaHoras : CARGA_SEMANAL_PADRAO_HORAS
  const h = Math.floor(horas)
  const min = Math.round((horas - h) * 60)
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}h`
}

/** Classificação do fechamento do banco de horas. */
export enum TipoFechamento {
  CREDITO = 'credito',
  DEVEDOR = 'devedor',
  ZERADO = 'zerado',
}

/** Frase de fechamento: crédito para o colaborador / deve à empresa / zerado. */
export function gerarFraseFechamento(saldoMinutos: number): string {
  const saldo = Math.round(saldoMinutos || 0)
  if (saldo === 0) {
    return 'Banco de horas: jornada do mês integralmente cumprida (saldo zerado).'
  }
  if (saldo > 0) {
    return `Banco de horas: crédito de ${formatarHHMMComSinal(saldo)} para o colaborador`
  }
  return `Banco de horas: colaborador deve ${formatarHHMMComSinal(saldo)} à empresa`
}

/** Tipo do fechamento a partir do saldo (para cores e ícones). */
export function tipoFechamento(saldoMinutos: number): TipoFechamento {
  const saldo = Math.round(saldoMinutos || 0)
  if (saldo === 0) return TipoFechamento.ZERADO
  return saldo > 0 ? TipoFechamento.CREDITO : TipoFechamento.DEVEDOR
}
