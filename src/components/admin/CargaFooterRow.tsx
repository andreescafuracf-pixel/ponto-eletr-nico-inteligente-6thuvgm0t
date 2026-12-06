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
import { CalendarClock, Clock, Edit2, PiggyBank } from 'lucide-react'

/**
 * Linhas de rodapé da folha mensal com o FECHAMENTO do banco de horas:
 * - "Carga Horária Semanal": jornada contratual fixa do colaborador (editável
 *   pelo administrador na tela, estático na versão impressa);
 * - "Carga Esperada do Mês": (carga semanal ÷ 5) × dias úteis do mês (seg–sex);
 * - "Saldo Banco de Horas" + frase de fechamento:
 *     Saldo = Horas Atuais + Horas Extras Antigas − Carga Esperada do Mês.
 *
 * Positivo: colaborador estourou → empresa deve horas (crédito no banco).
 * Negativo: colaborador deve horas à empresa (exibido em vermelho, -HH:MM).
 *
 * As novas linhas cobrem a largura total da tabela (colSpan=8), como as
 * existentes, para não interferir nas colunas/legenda.
 */

interface CargaFooterRowProps {
  summary: MonthlySummary
  /** Carga semanal em horas decimais (null = usa padrão 44h) */
  cargaHorariaSemanalHoras: number | null
  /** Saldo de horas extras antigas em minutos (0 quando não informado) */
  horasExtrasAntigasMinutos: number
  year: number
  month: number
  /** Abre o modal de edição da carga semanal (apenas administradores) */
  onOpenCargaHoraria?: () => void
}

export function CargaFooterRow({
  summary,
  cargaHorariaSemanalHoras,
  horasExtrasAntigasMinutos,
  year,
  month,
  onOpenCargaHoraria,
}: CargaFooterRowProps) {
  const cargaEfetivaHoras =
    typeof cargaHorariaSemanalHoras === 'number' && cargaHorariaSemanalHoras > 0
      ? cargaHorariaSemanalHoras
      : CARGA_SEMANAL_PADRAO_HORAS
  const cargaEsperadaMinutos = calcularCargaEsperadaMesMinutos(
    cargaHorariaSemanalHoras,
    year,
    month,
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
            <span className="print:hidden">Carga Horária Semanal:</span>
            <span className="hidden print:inline">Carga Horária Semanal:</span>
          </span>
        </td>
        <td colSpan={3} className="py-2 px-3 text-left">
          {podeEditar ? (
            <button
              type="button"
              onClick={onOpenCargaHoraria}
              className="no-print inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-dashed border-slate-300 bg-white hover:border-teal-500 hover:bg-teal-50/50 transition-colors text-slate-700 group"
              title="Lançar ou alterar a carga horária semanal do colaborador (administrador)"
            >
              <span className="font-mono font-bold text-sm tabular-nums text-slate-800">
                {formatarCargaSemanalHoras(cargaHorariaSemanalHoras)}
              </span>
              <Edit2 className="w-3 h-3 text-slate-400 group-hover:text-teal-600" />
            </button>
          ) : (
            <span className="font-mono font-bold text-sm tabular-nums text-slate-800">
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
            <span className="print:hidden">Carga Esperada do Mês (dias úteis × jornada):</span>
            <span className="hidden print:inline">
              Carga Esperada do Mês (dias úteis × jornada):
            </span>
          </span>
        </td>
        <td colSpan={3} className="py-2 px-3 text-left">
          <span className="font-mono font-bold text-sm tabular-nums text-slate-800">
            {formatarHHMMComSinal(cargaEsperadaMinutos)}
          </span>
          <span className="ml-2 text-[10px] text-slate-500 font-semibold print:hidden">
            base: {cargaEfetivaHoras}h/sem ÷ 5 × {calcularDiasUteisNoMes(year, month)} dias úteis
          </span>
        </td>
      </tr>

      {/* Linha 5: Saldo Banco de Horas + frase de fechamento */}
      <tr className="bg-slate-100/80 border-t-2 border-slate-300 text-xs font-bold print:bg-transparent">
        <td colSpan={5} className="py-2.5 px-3 border-r border-slate-200 text-right text-slate-800">
          <span className="inline-flex items-center gap-1.5">
            <PiggyBank className="w-3.5 h-3.5 text-slate-500 no-print" />
            <span className="print:hidden">Saldo Banco de Horas:</span>
            <span className="hidden print:inline">Saldo Banco de Horas:</span>
          </span>
        </td>
        <td colSpan={3} className="py-2.5 px-3 text-left">
          <span className="inline-flex items-center gap-3 flex-wrap">
            <span className={`font-mono font-black text-sm tabular-nums ${corSaldo}`}>
              {formatSignedMinutes(saldoBancoMinutos)}
            </span>
            <span className={`text-[11px] font-semibold ${corSaldo}`}>{frase}</span>
          </span>
        </td>
      </tr>
    </>
  )
}
