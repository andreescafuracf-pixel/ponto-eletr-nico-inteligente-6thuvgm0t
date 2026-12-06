import type { MonthlySummary } from '@/components/admin/FolhaFuncionarioSingle'
import { formatSignedMinutes } from '@/lib/saldoHoras'
import {
  formatarHHMMComSinal,
  formatarCargaSemanalHoras,
  calcularCargaEsperadaMesMinutos,
  calcularDiasUteisNoMes,
  calcularSaldoBancoHorasMinutos,
  gerarFraseFechamento,
  tipoFechamento,
  TipoFechamento,
  CARGA_SEMANAL_PADRAO_HORAS,
} from '@/lib/cargaHoraria'
import { CalendarClock, Clock, Edit2, PartyPopper, PiggyBank } from 'lucide-react'

/**
 * Linhas de rodapé da folha mensal com o FECHAMENTO do banco de horas:
 * - "Carga Horária Semanal": jornada contratual fixa do colaborador (editável
 *   pelo administrador na tela, estático na versão impressa);
 * - "Carga Esperada do Mês": (carga semanal ÷ 5) × dias úteis do mês (seg–sex,
 *   descontando os feriados marcados);
 * - "Saldo Banco de Horas" + frase de fechamento:
 *     Saldo = Horas Atuais + Horas Extras Antigas − Carga Esperada do Mês.
 *
 * Positivo: colaborador estourou → empresa deve horas (crédito no banco).
 * Negativo: colaborador deve horas à empresa (exibido em vermelho, -HH:MM).
 */

interface CargaFooterRowProps {
  summary: MonthlySummary
  /** Carga semanal em horas decimais (null = usa padrão 44h) */
  cargaHorariaSemanalHoras: number | null
  /** Saldo de horas extras antigas em minutos (0 quando não informado) */
  horasExtrasAntigasMinutos: number
  year: number
  month: number
  /** Datas "YYYY-MM-DD" marcadas como feriado (reduzem os dias úteis) */
  feriadosYMD?: string[]
  /** Abre o modal de edição da carga semanal (apenas administradores) */
  onOpenCargaHoraria?: () => void
}

export function CargaFooterRow({
  summary,
  cargaHorariaSemanalHoras,
  horasExtrasAntigasMinutos,
  year,
  month,
  feriadosYMD,
  onOpenCargaHoraria,
}: CargaFooterRowProps) {
  const cargaEfetivaHoras =
    typeof cargaHorariaSemanalHoras === 'number' && cargaHorariaSemanalHoras > 0
      ? cargaHorariaSemanalHoras
      : CARGA_SEMANAL_PADRAO_HORAS
  const feriados = feriadosYMD || []
  const diasUteisMes = calcularDiasUteisNoMes(year, month, feriados)
  const diasFeriadosMes = feriados.length
  const cargaEsperadaMinutos = calcularCargaEsperadaMesMinutos(
    cargaHorariaSemanalHoras,
    year,
    month,
    feriados,
  )
  const saldoBancoMinutos = calcularSaldoBancoHorasMinutos(
    summary.workedMinutesTotal,
    horasExtrasAntigasMinutos,
    cargaEsperadaMinutos,
  )
  const frase = gerarFraseFechamento(saldoBancoMinutos)
  const tipo = tipoFechamento(saldoBancoMinutos)
  const podeEditar = typeof onOpenCargaHoraria === 'function'

  const corSaldo =
    tipo === TipoFechamento.DEVEDOR
      ? 'text-rose-700'
      : tipo === TipoFechamento.CREDITO
        ? 'text-emerald-700'
        : 'text-slate-700'

  return (
    <>
      {/* Linha 3: Carga Horária Semanal (jornada contratual) */}
      <tr className="bg-slate-50/80 border-t border-slate-200 text-xs print:bg-transparent">
        <td colSpan={5} className="py-2 px-3 border-r border-slate-200 text-right text-slate-700">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CalendarClock className="w-3.5 h-3.5 text-slate-500 no-print" />
            Carga Horária Semanal:
          </span>
        </td>
        <td colSpan={4} className="py-2 px-3 text-left">
          {podeEditar ? (
            <button
              type="button"
              onClick={onOpenCargaHoraria}
              className="no-print inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-dashed border-slate-300 bg-white hover:border-teal-500 hover:bg-teal-50/50 transition-colors text-slate-700 group cursor-pointer"
              title="Lançar ou alterar a carga horária semanal do colaborador (administrador)"
            >
              <span className="font-mono font-bold text-sm tabular-nums text-slate-800">
                {formatarCargaSemanalHoras(cargaHorariaSemanalHoras)}
              </span>
              <Edit2 className="w-3 h-3 text-slate-400 group-hover:text-teal-600" />
            </button>
          ) : (
            <span className="font-mono font-bold text-sm tabular-nums text-slate-800 print:inline">
              {formatarCargaSemanalHoras(cargaHorariaSemanalHoras)}
            </span>
          )}
          {cargaHorariaSemanalHoras == null && (
            <span className="ml-2 text-[10px] text-slate-500 font-semibold">
              (padrão CLT — informe a jornada real do colaborador)
            </span>
          )}
        </td>
      </tr>

      {/* Linha 4: Carga Esperada do Mês */}
      <tr className="bg-slate-50/80 border-t border-slate-200 text-xs print:bg-transparent">
        <td colSpan={5} className="py-2 px-3 border-r border-slate-200 text-right text-slate-700">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Clock className="w-3.5 h-3.5 text-slate-500 no-print" />
            Carga Esperada do Mês (dias úteis × jornada):
          </span>
        </td>
        <td colSpan={4} className="py-2 px-3 text-left">
          <span className="font-mono font-bold text-sm tabular-nums text-slate-800">
            {formatarHHMMComSinal(cargaEsperadaMinutos)}
          </span>
          <span className="ml-2 text-[10px] text-slate-500 font-semibold print:hidden">
            base: {cargaEfetivaHoras}h/sem ÷ 5 × {diasUteisMes} dias úteis
            {diasFeriadosMes > 0 ? ` (− ${diasFeriadosMes} feriado(s) marcado(s))` : ''}
          </span>
        </td>
      </tr>

      {/* Linha 5: Saldo Banco de Horas + frase de fechamento */}
      <tr className="bg-slate-100/80 border-t-2 border-slate-300 text-xs font-bold print:bg-transparent">
        <td colSpan={5} className="py-2.5 px-3 border-r border-slate-200 text-right text-slate-800">
          <span className="inline-flex items-center gap-1.5">
            <PiggyBank className="w-3.5 h-3.5 text-slate-500 no-print" />
            Saldo Banco de Horas:
          </span>
        </td>
        <td colSpan={4} className="py-2.5 px-3 text-left">
          <span className="inline-flex items-center gap-3 flex-wrap">
            <span className={`font-mono font-black text-sm tabular-nums ${corSaldo}`}>
              {formatSignedMinutes(saldoBancoMinutos)}
            </span>
            <span className={`text-[11px] font-semibold ${corSaldo}`}>{frase}</span>
          </span>
        </td>
      </tr>

      {/* Linha 6 (tela): atalho para marcar feriados no mês — some na impressão */}
      {podeEditar && diasFeriadosMes > 0 && (
        <tr className="no-print bg-amber-50/60 border-t border-amber-200 text-[11px] text-amber-900">
          <td colSpan={5} className="py-1.5 px-3 border-r border-amber-200 text-right">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <PartyPopper className="w-3 h-3" />
              Feriados marcados no mês:
            </span>
          </td>
          <td colSpan={4} className="py-1.5 px-3 text-left font-semibold">
            {diasFeriadosMes} dia(s) — não contam falta nem dia útil (clique no ícone 🎉 da linha do
            dia para marcar/desmarcar).
          </td>
        </tr>
      )}
    </>
  )
}
