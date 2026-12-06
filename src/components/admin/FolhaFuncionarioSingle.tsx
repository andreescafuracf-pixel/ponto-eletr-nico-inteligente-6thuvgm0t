import React from 'react'
import type { Funcionario, PontoLog, PontoTipo } from '@/types/ponto'
import {
  calculateDailyWorkHours,
  formatMinutes,
  extractTimeHHMM,
  parseDateMs,
  extractDateYMD,
  getTodayYMD,
} from '@/lib/pontoCalculo'
import { AlertCircle, Edit2, Lock, PartyPopper } from 'lucide-react'
import { formatSignedMinutes } from '@/lib/saldoHoras'
import { HorasExtrasFooterRow } from '@/components/admin/HorasExtrasFooterRow'
import { CargaFooterRow } from '@/components/admin/CargaFooterRow'
import type { FeriadoRecord } from '@/services/feriadosService'

export interface DayRowData {
  day: number
  dateStr: string
  dayOfWeekName: string
  isWeekend: boolean
  isToday: boolean
  isPast: boolean
  /** Dia marcado como FERIADO pelo admin (não conta falta nem dia útil) */
  isFeriado: boolean
  /** Registro do feriado marcado (null quando o dia não é feriado) */
  feriadoInfo: FeriadoRecord | null
  entrada: { time: string; manual: boolean; totem?: string; justif?: string; log?: PontoLog } | null
  pausaInicio: {
    time: string
    manual: boolean
    totem?: string
    justif?: string
    log?: PontoLog
  } | null
  pausaFim: {
    time: string
    manual: boolean
    totem?: string
    justif?: string
    log?: PontoLog
  } | null
  saida: { time: string; manual: boolean; totem?: string; justif?: string; log?: PontoLog } | null
  totalWorkedFormatted: string
  totalPauseFormatted: string
  totalWorkedMinutes: number
  totalPauseMinutes: number
  isFalta: boolean
  logs: PontoLog[]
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

const DAYS_OF_WEEK_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export function buildDaysDataForEmployee(
  year: number,
  month: number,
  employeeLogs: PontoLog[],
  totemNameMap: Map<string, string>,
  feriadosByDate?: Map<string, FeriadoRecord>,
): DayRowData[] {
  const totalDays = new Date(year, month, 0).getDate()
  const todayYMD = getTodayYMD()

  const logsByDay = new Map<string, PontoLog[]>()
  for (const log of employeeLogs) {
    const dateKey = extractDateYMD(log.data_hora_servidor) || ''
    if (dateKey) {
      const arr = logsByDay.get(dateKey) || []
      arr.push(log)
      logsByDay.set(dateKey, arr)
    }
  }

  const rows: DayRowData[] = []

  for (let day = 1; day <= totalDays; day++) {
    const d = new Date(year, month - 1, day)
    const dayOfWeek = d.getDay()
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const isToday = dateStr === todayYMD
    const isPast = dateStr < todayYMD

    const dayLogs = logsByDay.get(dateStr) || []
    const sorted = [...dayLogs].sort(
      (a, b) => parseDateMs(a.data_hora_servidor) - parseDateMs(b.data_hora_servidor),
    )

    let entradaLog: PontoLog | null = null
    let pausaInicioLog: PontoLog | null = null
    let pausaFimLog: PontoLog | null = null
    let saidaLog: PontoLog | null = null

    for (const item of sorted) {
      const tipo = item.tipo || 'entrada'
      if (tipo === 'entrada' && !entradaLog) {
        entradaLog = item
      } else if (tipo === 'pausa_inicio' && !pausaInicioLog) {
        pausaInicioLog = item
      } else if (tipo === 'pausa_fim' && !pausaFimLog) {
        pausaFimLog = item
      } else if (tipo === 'saida') {
        saidaLog = item
      }
    }

    const summary = calculateDailyWorkHours(sorted)
    const feriadoInfo = feriadosByDate?.get(dateStr) || null
    const isFeriado = !!feriadoInfo
    // Feriado NÃO conta como falta, mesmo sem batidas.
    const isFalta = !isWeekend && isPast && sorted.length === 0 && !isFeriado

    const formatEntry = (log: PontoLog | null) => {
      if (!log) return null
      const time = extractTimeHHMM(log.data_hora_servidor) || '--:--'
      const isManual = log.origem_registro === 'manual' || log.tipo_entrada === 'Manual'
      const totem = totemNameMap.get(log.dispositivo_origem) || log.dispositivo_origem || 'Totem'
      return {
        time,
        manual: isManual,
        totem,
        justif: log.justificativa,
        log,
      }
    }

    rows.push({
      day,
      dateStr,
      dayOfWeekName: DAYS_OF_WEEK_SHORT[dayOfWeek],
      isWeekend,
      isToday,
      isPast,
      isFeriado,
      feriadoInfo,
      entrada: formatEntry(entradaLog),
      pausaInicio: formatEntry(pausaInicioLog),
      pausaFim: formatEntry(pausaFimLog),
      saida: formatEntry(saidaLog),
      totalWorkedFormatted: sorted.length > 0 ? summary.totalWorkedFormatted : '00:00',
      totalPauseFormatted: sorted.length > 0 ? summary.totalPauseFormatted : '00:00',
      totalWorkedMinutes: summary.totalWorkedMinutes,
      totalPauseMinutes: summary.totalPauseMinutes,
      isFalta,
      logs: sorted,
    })
  }

  return rows
}

export function computeMonthlySummary(daysData: DayRowData[]) {
  let workedMinutesTotal = 0
  let pauseMinutesTotal = 0
  let workedDaysCount = 0
  let faltasCount = 0
  let manualBatidasCount = 0
  let feriadosCount = 0

  for (const r of daysData) {
    if (r.logs.length > 0) {
      workedDaysCount++
      workedMinutesTotal += r.totalWorkedMinutes
      pauseMinutesTotal += r.totalPauseMinutes
    } else if (r.isFalta) {
      faltasCount++
    }

    if (r.isFeriado) feriadosCount++

    for (const l of r.logs) {
      if (l.origem_registro === 'manual' || l.tipo_entrada === 'Manual') {
        manualBatidasCount++
      }
    }
  }

  return {
    workedDaysCount,
    faltasCount,
    manualBatidasCount,
    feriadosCount,
    workedMinutesTotal,
    pauseMinutesTotal,
    totalHoursFormatted: formatMinutes(workedMinutesTotal),
    totalPauseFormatted: formatMinutes(pauseMinutesTotal),
  }
}

export interface MonthlySummary {
  workedDaysCount: number
  faltasCount: number
  manualBatidasCount: number
  /** Quantidade de dias do mês marcados como feriado */
  feriadosCount?: number
  workedMinutesTotal: number
  pauseMinutesTotal: number
  totalHoursFormatted: string
  totalPauseFormatted: string
}

interface FolhaFuncionarioProps {
  funcionario: Funcionario
  year: number
  month: number
  daysData: DayRowData[]
  allowInlineEdit?: boolean
  isAdmin?: boolean
  isPageBreak?: boolean
  indexInBatch?: number
  totalInBatch?: number
  onOpenInlineEdit?: (
    row: DayRowData,
    tipo: PontoTipo,
    tipoLabel: string,
    existingEntry: { time: string; manual: boolean; justif?: string; log?: PontoLog } | null,
  ) => void
  onNonAdminBlocked?: () => void
  /** Saldo de horas extras antigas (equipamento anterior), em minutos (negativo permitido) */
  horasExtrasAntigasMinutos?: number | null
  /** true quando existe registro salvo no banco para este colaborador + período */
  temRegistroAntigo?: boolean
  /** Abre o lançamento/edição do saldo antigo (apenas administradores) */
  onOpenHorasExtras?: () => void
  /** Carga horária semanal do colaborador em horas decimais (null = usa padrão 44h) */
  cargaHorariaSemanalHoras?: number | null
  /** Abre o modal de edição da carga horária semanal (apenas administradores) */
  onOpenCargaHoraria?: () => void
  /** Feriados marcados no período, indexados por "YYYY-MM-DD" */
  feriadosByDate?: Map<string, FeriadoRecord>
  /** Marca/desmarca o dia como feriado (apenas administradores; abre dupla confirmação) */
  onToggleFeriado?: (row: DayRowData, feriado: FeriadoRecord | null) => void
}

export const FolhaFuncionarioSingle = React.memo(function FolhaFuncionarioSingle({
  funcionario,
  year,
  month,
  daysData,
  allowInlineEdit = true,
  isAdmin = false,
  isPageBreak = false,
  indexInBatch,
  totalInBatch,
  onOpenInlineEdit,
  onNonAdminBlocked,
  horasExtrasAntigasMinutos = null,
  temRegistroAntigo = false,
  onOpenHorasExtras,
  cargaHorariaSemanalHoras = null,
  onOpenCargaHoraria,
  feriadosByDate,
  onToggleFeriado,
}: FolhaFuncionarioProps) {
  const summary = computeMonthlySummary(daysData)
  const feriadosYMD = Array.from(feriadosByDate?.keys() || [])
  const now = new Date()

  const handleCellClick = (
    row: DayRowData,
    tipo: PontoTipo,
    tipoLabel: string,
    entry: { time: string; manual: boolean; justif?: string; log?: PontoLog } | null,
  ) => {
    if (!allowInlineEdit) return
    if (!isAdmin) {
      if (onNonAdminBlocked) onNonAdminBlocked()
      return
    }
    if (onOpenInlineEdit) {
      onOpenInlineEdit(row, tipo, tipoLabel, entry)
    }
  }

  return (
    <div
      className={`bg-white rounded-2xl border border-slate-200 shadow-sm p-6 md:p-8 print:p-0 print:border-none print:shadow-none text-slate-900 ${
        isPageBreak ? 'print-page-break' : ''
      }`}
    >
      {/* Batch Header Indicator (Screen Only) */}
      {typeof indexInBatch === 'number' && typeof totalInBatch === 'number' && (
        <div className="no-print mb-4 pb-3 border-b border-slate-100 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white font-mono font-bold text-[11px]">
              Folha {indexInBatch + 1} de {totalInBatch}
            </span>
            <span className="font-bold text-slate-800 text-sm">{funcionario.nome}</span>
            <span className="text-slate-400 font-mono text-xs">({funcionario.matricula})</span>
          </div>
          <span className="text-[11px] text-slate-500">
            {funcionario.setor ? `${funcionario.setor} • ` : ''}
            {funcionario.cargo || 'Geral'}
          </span>
        </div>
      )}

      {/* Folha Header */}
      <div className="border-b-2 border-slate-900 pb-4 mb-5 print-avoid-break-inside">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl md:text-2xl font-black tracking-tight uppercase text-slate-900">
                ESPELHO DE PONTO ELETRÔNICO
              </span>
              <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-300 font-mono font-bold no-print">
                REP-P
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              PontoIntel • Sistema Eletrônico de Ponto & Biometria Inteligente
            </p>
          </div>

          <div className="text-left sm:text-right">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
              Período de Apuração
            </span>
            <span className="text-base font-extrabold text-teal-700 block">
              {MONTH_NAMES[month - 1]} de {year}
            </span>
            <span className="text-[10px] text-slate-400">
              Emitido em {now.toLocaleDateString('pt-BR')} às {now.toLocaleTimeString('pt-BR')}
            </span>
          </div>
        </div>

        {/* Dados do Empregado */}
        <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50/70 p-3 rounded-xl border print:bg-transparent print:border-slate-300">
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-500 block">
              Colaborador
            </span>
            <span className="font-extrabold text-slate-900 text-sm">{funcionario.nome || '—'}</span>
          </div>
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-500 block">Matrícula</span>
            <span className="font-mono font-bold text-slate-800">
              {funcionario.matricula || '—'}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-500 block">
              Cargo / Função
            </span>
            <span className="font-medium text-slate-800">
              {funcionario.cargo || 'Não especificado'}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-500 block">
              Setor / Lotação
            </span>
            <span className="font-medium text-slate-800">{funcionario.setor || 'Geral'}</span>
          </div>
        </div>
      </div>

      {/* Tabela Clássica de Folha de Ponto */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border border-slate-300">
          <thead>
            <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300 text-[11px] print:bg-slate-200">
              <th className="py-2 px-2.5 border-r border-slate-300 w-12 text-center">Dia</th>
              <th className="py-2 px-2.5 border-r border-slate-300 w-14 text-center">Semana</th>
              <th className="py-2 px-2.5 border-r border-slate-300 text-center">Entrada</th>
              <th className="py-2 px-2.5 border-r border-slate-300 text-center">Saída Interv.</th>
              <th className="py-2 px-2.5 border-r border-slate-300 text-center">Ret. Interv.</th>
              <th className="py-2 px-2.5 border-r border-slate-300 text-center">Saída</th>
              <th className="py-2 px-2.5 border-r border-slate-300 text-center w-20">Total Dia</th>
              <th className="py-2 px-2.5 border-r border-slate-300 text-center w-20">Pausas</th>
              <th className="py-2 px-2.5 border-r border-slate-300 text-center w-24 no-print">
                Feriado
              </th>
              <th className="py-2 px-2.5 text-center w-28 print:w-36">Visto / Assinatura</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {daysData.map((row) => {
              const isWeekend = row.isWeekend
              const isFalta = row.isFalta
              const isFeriado = row.isFeriado

              const rowBg = isFeriado
                ? 'bg-amber-100/70 text-amber-950 print:bg-amber-50'
                : isWeekend
                  ? 'bg-slate-50/80 text-slate-400 print:bg-slate-100'
                  : isFalta
                    ? 'bg-rose-50/40 text-slate-900 print:bg-transparent'
                    : 'hover:bg-slate-50/60 transition-colors'

              const cellCursorClass = allowInlineEdit
                ? isAdmin
                  ? 'cursor-pointer hover:bg-teal-50/80 group print:cursor-default print:hover:bg-transparent'
                  : 'cursor-not-allowed group'
                : 'print:cursor-default'

              return (
                <tr key={row.day} className={`text-xs ${rowBg}`}>
                  {/* Dia numérico + marcador de feriado */}
                  <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-bold font-mono">
                    <span className="inline-flex items-center gap-1 justify-center flex-wrap">
                      {String(row.day).padStart(2, '0')}
                      {isFeriado &&
                        (isAdmin && allowInlineEdit && onToggleFeriado ? (
                          <button
                            type="button"
                            aria-label={`Desmarcar feriado do dia ${row.day}`}
                            title={`Desmarcar feriado${
                              row.feriadoInfo?.justificativa
                                ? ` (${row.feriadoInfo.justificativa})`
                                : ''
                            }`}
                            onClick={(e) => {
                              e.stopPropagation()
                              onToggleFeriado(row, row.feriadoInfo)
                            }}
                            className="no-print inline-flex items-center gap-0.5 px-1 rounded bg-amber-500 text-white text-[9px] font-black uppercase hover:bg-amber-600 transition-colors cursor-pointer"
                          >
                            <PartyPopper className="w-2.5 h-2.5" />
                            Feriado
                          </button>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-0.5 px-1 rounded bg-amber-500 text-white text-[9px] font-black uppercase cursor-help ${
                              allowInlineEdit ? 'no-print' : ''
                            }`}
                            title={`Feriado${
                              row.feriadoInfo?.justificativa
                                ? `: ${row.feriadoInfo.justificativa}`
                                : ''
                            }`}
                          >
                            <PartyPopper className="w-2.5 h-2.5" />
                            Feriado
                          </span>
                        ))}
                    </span>
                  </td>

                  {/* Dia da semana */}
                  <td
                    className={`py-1.5 px-2.5 border-r border-slate-300 text-center font-semibold text-[11px] ${
                      isFeriado ? 'text-amber-800' : isWeekend ? 'text-slate-400' : 'text-slate-700'
                    }`}
                  >
                    {row.dayOfWeekName}
                  </td>

                  {/* Entrada */}
                  <td
                    onClick={() => handleCellClick(row, 'entrada', 'Entrada', row.entrada)}
                    className={`py-1.5 px-2.5 border-r border-slate-300 text-center font-mono tabular-nums transition-colors relative ${cellCursorClass}`}
                    title={
                      !isAdmin
                        ? 'Apenas administradores podem editar a folha'
                        : row.entrada
                          ? `Clique para editar Entrada (${row.entrada.time})${row.entrada.justif ? ` • Justificativa: ${row.entrada.justif}` : ''}`
                          : 'Clique para lançar Entrada deste dia'
                    }
                  >
                    {row.entrada ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="font-semibold text-slate-900 group-hover:text-teal-700">
                          {row.entrada.time}
                        </span>
                        {row.entrada.manual && (
                          <span
                            className="text-[10px] font-black text-amber-600 print:text-black cursor-help"
                            title={`Lançamento manual (${row.entrada.justif || 'sem justificativa'})`}
                          >
                            *
                          </span>
                        )}
                      </span>
                    ) : isWeekend ? (
                      <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                        —
                      </span>
                    ) : isFalta ? (
                      <span className="text-rose-600 font-bold text-[10px] print:text-black uppercase group-hover:text-rose-700">
                        FALTA
                      </span>
                    ) : (
                      <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                        —
                      </span>
                    )}
                    {allowInlineEdit && isAdmin && (
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-teal-600 opacity-60">
                        <Edit2 className="w-2.5 h-2.5" />
                      </span>
                    )}
                    {allowInlineEdit && !isAdmin && (
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 opacity-60">
                        <Lock className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </td>

                  {/* Saída Intervalo (Pausa Início) */}
                  <td
                    onClick={() =>
                      handleCellClick(row, 'pausa_inicio', 'Saída Intervalo', row.pausaInicio)
                    }
                    className={`py-1.5 px-2.5 border-r border-slate-300 text-center font-mono tabular-nums transition-colors relative ${cellCursorClass}`}
                    title={
                      !isAdmin
                        ? 'Apenas administradores podem editar a folha'
                        : row.pausaInicio
                          ? `Clique para editar Saída Intervalo (${row.pausaInicio.time})${row.pausaInicio.justif ? ` • Justificativa: ${row.pausaInicio.justif}` : ''}`
                          : 'Clique para lançar Saída Intervalo deste dia'
                    }
                  >
                    {row.pausaInicio ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="font-semibold text-slate-900 group-hover:text-teal-700">
                          {row.pausaInicio.time}
                        </span>
                        {row.pausaInicio.manual && (
                          <span
                            className="text-[10px] font-black text-amber-600 print:text-black cursor-help"
                            title={`Lançamento manual (${row.pausaInicio.justif || 'sem justificativa'})`}
                          >
                            *
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                        —
                      </span>
                    )}
                    {allowInlineEdit && isAdmin && (
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-teal-600 opacity-60">
                        <Edit2 className="w-2.5 h-2.5" />
                      </span>
                    )}
                    {allowInlineEdit && !isAdmin && (
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 opacity-60">
                        <Lock className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </td>

                  {/* Retorno Intervalo (Pausa Fim) */}
                  <td
                    onClick={() =>
                      handleCellClick(row, 'pausa_fim', 'Retorno Intervalo', row.pausaFim)
                    }
                    className={`py-1.5 px-2.5 border-r border-slate-300 text-center font-mono tabular-nums transition-colors relative ${cellCursorClass}`}
                    title={
                      !isAdmin
                        ? 'Apenas administradores podem editar a folha'
                        : row.pausaFim
                          ? `Clique para editar Retorno Intervalo (${row.pausaFim.time})${row.pausaFim.justif ? ` • Justificativa: ${row.pausaFim.justif}` : ''}`
                          : 'Clique para lançar Retorno Intervalo deste dia'
                    }
                  >
                    {row.pausaFim ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="font-semibold text-slate-900 group-hover:text-teal-700">
                          {row.pausaFim.time}
                        </span>
                        {row.pausaFim.manual && (
                          <span
                            className="text-[10px] font-black text-amber-600 print:text-black cursor-help"
                            title={`Lançamento manual (${row.pausaFim.justif || 'sem justificativa'})`}
                          >
                            *
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                        —
                      </span>
                    )}
                    {allowInlineEdit && isAdmin && (
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-teal-600 opacity-60">
                        <Edit2 className="w-2.5 h-2.5" />
                      </span>
                    )}
                    {allowInlineEdit && !isAdmin && (
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 opacity-60">
                        <Lock className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </td>

                  {/* Saída */}
                  <td
                    onClick={() => handleCellClick(row, 'saida', 'Saída', row.saida)}
                    className={`py-1.5 px-2.5 border-r border-slate-300 text-center font-mono tabular-nums transition-colors relative ${cellCursorClass}`}
                    title={
                      !isAdmin
                        ? 'Apenas administradores podem editar a folha'
                        : row.saida
                          ? `Clique para editar Saída (${row.saida.time})${row.saida.justif ? ` • Justificativa: ${row.saida.justif}` : ''}`
                          : 'Clique para lançar Saída deste dia'
                    }
                  >
                    {row.saida ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="font-semibold text-slate-900 group-hover:text-teal-700">
                          {row.saida.time}
                        </span>
                        {row.saida.manual && (
                          <span
                            className="text-[10px] font-black text-amber-600 print:text-black cursor-help"
                            title={`Lançamento manual (${row.saida.justif || 'sem justificativa'})`}
                          >
                            *
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-slate-300 font-sans text-[10px] group-hover:text-teal-600 group-hover:font-bold">
                        —
                      </span>
                    )}
                    {allowInlineEdit && isAdmin && (
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-teal-600 opacity-60">
                        <Edit2 className="w-2.5 h-2.5" />
                      </span>
                    )}
                    {allowInlineEdit && !isAdmin && (
                      <span className="no-print hidden group-hover:inline-block absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 opacity-60">
                        <Lock className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </td>

                  {/* Total do Dia */}
                  <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono font-bold text-slate-900 tabular-nums">
                    {row.logs.length > 0 ? (
                      row.totalWorkedFormatted
                    ) : isWeekend ? (
                      <span className="text-slate-400 font-sans font-normal text-[10px]">
                        Repouso
                      </span>
                    ) : (
                      <span className="text-slate-300 font-sans font-normal text-[10px]">
                        00:00
                      </span>
                    )}
                  </td>

                  {/* Total de Pausas */}
                  <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono text-slate-600 tabular-nums">
                    {row.logs.length > 0 && row.totalPauseMinutes > 0
                      ? row.totalPauseFormatted
                      : '—'}
                  </td>

                  {/* Ação: marcar/desmarcar FERIADO (admin) / leitura (não-admin) */}
                  <td className="py-1.5 px-2 border-r border-slate-300 text-center no-print">
                    {allowInlineEdit && isAdmin && onToggleFeriado ? (
                      isFeriado ? (
                        <button
                          type="button"
                          aria-label={`Desmarcar feriado do dia ${row.day}`}
                          title={`Desmarcar feriado do dia ${row.day}${
                            row.feriadoInfo?.justificativa
                              ? ` (${row.feriadoInfo.justificativa})`
                              : ''
                          }`}
                          onClick={() => onToggleFeriado(row, row.feriadoInfo)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-amber-400 bg-amber-100 text-amber-900 text-[10px] font-bold hover:bg-amber-200 transition-colors cursor-pointer"
                        >
                          <PartyPopper className="w-3 h-3" />
                          Feriado
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Marcar dia ${row.day} como feriado`}
                          title={`Marcar dia ${row.day} como feriado (admin)`}
                          onClick={() => onToggleFeriado(row, null)}
                          className="inline-flex items-center px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-slate-400 text-[10px] font-semibold hover:border-amber-400 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                        >
                          <PartyPopper className="w-3 h-3" />
                        </button>
                      )
                    ) : isFeriado ? (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-amber-400 bg-amber-100 text-amber-900 text-[10px] font-bold cursor-help"
                        title={`Feriado${
                          row.feriadoInfo?.justificativa ? `: ${row.feriadoInfo.justificativa}` : ''
                        }`}
                      >
                        <PartyPopper className="w-3 h-3" />
                        Feriado
                      </span>
                    ) : (
                      <span className="text-slate-300 text-[10px]">—</span>
                    )}
                  </td>

                  {/* Assinatura diária em branco */}
                  <td className="py-1.5 px-2.5 text-center text-slate-300 font-sans text-[10px]">
                    &nbsp;
                  </td>
                </tr>
              )
            })}
          </tbody>
          {/* Totais do Rodapé da Tabela */}
          <tfoot>
            <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-xs print:bg-slate-200">
              <td
                colSpan={2}
                className="py-2.5 px-3 border-r border-slate-300 text-right uppercase"
              >
                Totais do Mês:
              </td>
              <td colSpan={4} className="py-2.5 px-3 border-r border-slate-300">
                <div className="flex items-center justify-around text-slate-800">
                  <span>
                    Dias Trabalhados: <strong>{summary.workedDaysCount}</strong>
                  </span>
                  <span>
                    Faltas: <strong className="text-rose-700">{summary.faltasCount}</strong>
                  </span>
                  {summary.manualBatidasCount > 0 && (
                    <span className="text-amber-800">
                      Batidas Manuais (*): <strong>{summary.manualBatidasCount}</strong>
                    </span>
                  )}
                </div>
              </td>
              <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-mono text-sm text-teal-800 font-black">
                {summary.totalHoursFormatted}
              </td>
              <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-mono text-slate-700">
                {summary.totalPauseFormatted}
              </td>
              <td className="py-2.5 px-2 border-r border-slate-300 no-print" />
              <td className="py-2.5 px-2 text-center text-[10px] text-slate-400 font-normal">
                Folha Mensal
              </td>
            </tr>
            {/* Saldo de horas: antigas (equipamento anterior) + atuais + saldo final */}
            <HorasExtrasFooterRow
              summary={summary}
              horasExtrasAntigasMinutos={horasExtrasAntigasMinutos}
              temRegistroAntigo={temRegistroAntigo}
              onOpenHorasExtras={onOpenHorasExtras}
            />
            <CargaFooterRow
              summary={summary}
              cargaHorariaSemanalHoras={cargaHorariaSemanalHoras}
              horasExtrasAntigasMinutos={
                typeof horasExtrasAntigasMinutos === 'number' ? horasExtrasAntigasMinutos : 0
              }
              year={year}
              month={month}
              feriadosYMD={feriadosYMD}
              onOpenCargaHoraria={onOpenCargaHoraria}
            />
          </tfoot>
        </table>
      </div>

      {/* Rodapé: Notas legais, legenda de batidas manuais e blocos de assinatura oficial */}
      <div className="mt-5 space-y-6 print:break-inside-avoid print-avoid-break-inside">
        {/* Legenda */}
        <div className="text-[11px] text-slate-600 space-y-1 bg-slate-50 p-3 rounded-xl border border-slate-200 print:bg-transparent print:border-none print:p-0">
          <p className="font-semibold text-slate-800 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-teal-600" />
            <span>Observações e Legenda do Espelho de Ponto:</span>
          </p>
          <p className="leading-relaxed">
            <strong>(*) Batida Manual:</strong> O asterisco indica lançamentos ou correções manuais
            realizadas pela administração com justificativa registrada em sistema, conforme
            legislação trabalhista e portarias do Ministério do Trabalho e Emprego (REP-P).
          </p>
          <p className="text-[10px] text-slate-500">
            Registros eletrônicos capturados por reconhecimento facial e crachá QR Code possuem
            marca temporal e geolocalização auditáveis no banco de dados.
          </p>
        </div>

        {/* Declaração e Assinaturas Oficiais */}
        <div className="pt-4 border-t border-slate-200">
          <p className="text-[11px] text-slate-700 text-justify mb-8 leading-relaxed">
            Reconheço a exatidão das anotações constantes neste espelho de ponto eletrônico, nada
            havendo a reclamar quanto aos horários de entrada, saída, descansos e horas trabalhadas
            no período apurado acima.
          </p>

          <div className="grid grid-cols-2 gap-12 pt-6">
            {/* Assinatura Colaborador */}
            <div className="text-center space-y-1">
              <div className="border-t border-slate-900 w-3/4 mx-auto pt-2" />
              <span className="font-bold text-xs text-slate-900 block">
                {funcionario.nome || 'Assinatura do Empregado'}
              </span>
              <span className="text-[10px] text-slate-500 font-mono block">
                CPF/Matrícula: {funcionario.matricula || '—'}
              </span>
              <span className="text-[10px] text-slate-400 block">Data: _____/_____/_________</span>
            </div>

            {/* Assinatura Responsável / RH */}
            <div className="text-center space-y-1">
              <div className="border-t border-slate-900 w-3/4 mx-auto pt-2" />
              <span className="font-bold text-xs text-slate-900 block">
                Responsável / Recursos Humanos
              </span>
              <span className="text-[10px] text-slate-500 block">PontoIntel • Administração</span>
              <span className="text-[10px] text-slate-400 block">Data: _____/_____/_________</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
})
