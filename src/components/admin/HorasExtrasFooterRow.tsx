import type { MonthlySummary } from '@/components/admin/FolhaFuncionarioSingle'
import { formatSignedMinutes } from '@/lib/saldoHoras'
import { Clock, Edit2 } from 'lucide-react'

/**
 * Linhas de rodapé da folha mensal com o consolidado de saldo de horas:
 * - "Horas Extras Antigas": saldo vindo do equipamento anterior (editável
 *   pelo administrador na tela, estático na versão impressa);
 * - "Horas Atuais": total calculado do mês;
 * - "Saldo Final": Horas Atuais + Horas Extras Antigas (subtrai quando negativo).
 *
 * As duas linhas cobrem a largura total da tabela (colSpan=8) para não
 * interferir nas colunas/legenda existentes.
 */

interface HorasExtrasFooterRowProps {
  summary: MonthlySummary
  horasExtrasAntigasMinutos: number | null
  temRegistroAntigo: boolean
  onOpenHorasExtras?: () => void
}

export function HorasExtrasFooterRow({
  summary,
  horasExtrasAntigasMinutos,
  temRegistroAntigo,
  onOpenHorasExtras,
}: HorasExtrasFooterRowProps) {
  const antigasMinutos =
    typeof horasExtrasAntigasMinutos === 'number' ? horasExtrasAntigasMinutos : 0
  const temAntigas = temRegistroAntigo && typeof horasExtrasAntigasMinutos === 'number'
  const saldoFinalMinutos = summary.workedMinutesTotal + antigasMinutos
  const saldoNegativo = saldoFinalMinutos < 0

  const podeEditar = typeof onOpenHorasExtras === 'function'

  return (
    <>
      {/* Linha 1: Horas Extras Antigas (equipamento anterior) */}
      <tr className="bg-slate-50/80 border-t border-slate-200 text-xs print:bg-transparent">
        <td colSpan={5} className="py-2 px-3 border-r border-slate-200 text-right text-slate-700">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Clock className="w-3.5 h-3.5 text-slate-500 no-print" />
            <span className="print:hidden">Horas Extras Antigas (equipamento anterior):</span>
            <span className="hidden print:inline">
              Horas Extras Antigas (equipamento anterior):
            </span>
          </span>
        </td>
        <td colSpan={3} className="py-2 px-3 text-left">
          {podeEditar ? (
            <button
              type="button"
              onClick={onOpenHorasExtras}
              className="no-print inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-dashed border-slate-300 bg-white hover:border-teal-500 hover:bg-teal-50/50 transition-colors text-slate-700 group"
              title="Lançar ou alterar o saldo de horas extras antigas (administrador)"
            >
              <span
                className={`font-mono font-bold text-sm tabular-nums ${
                  antigasMinutos < 0 ? 'text-rose-700' : 'text-slate-800'
                }`}
              >
                {temAntigas ? formatSignedMinutes(antigasMinutos) : '— : —'}
              </span>
              <Edit2 className="w-3 h-3 text-slate-400 group-hover:text-teal-600" />
            </button>
          ) : (
            <span
              className={`font-mono font-bold text-sm tabular-nums ${
                antigasMinutos < 0 ? 'text-rose-700' : 'text-slate-800'
              }`}
            >
              {temAntigas ? formatSignedMinutes(antigasMinutos) : '— : —'}
            </span>
          )}
          {temAntigas && antigasMinutos < 0 && (
            <span className="ml-2 text-[10px] text-rose-600 font-semibold">
              (saldo devedor — será subtraído)
            </span>
          )}
        </td>
      </tr>

      {/* Linha 2: Horas Atuais + Saldo Final consolidado */}
      <tr className="bg-slate-100/80 border-t border-slate-200 text-xs font-bold print:bg-transparent">
        <td colSpan={5} className="py-2 px-3 border-r border-slate-200 text-right text-slate-800">
          Horas Atuais (mês calculado):
        </td>
        <td colSpan={3} className="py-2 px-3 text-left">
          <span className="inline-flex items-center gap-3 flex-wrap">
            <span className="font-mono font-black text-sm text-teal-800 tabular-nums">
              {formatSignedMinutes(summary.workedMinutesTotal)}
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-600">Saldo Final:</span>
            <span
              className={`font-mono font-black text-sm tabular-nums ${
                saldoNegativo ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {formatSignedMinutes(saldoFinalMinutos)}
            </span>
          </span>
        </td>
      </tr>
    </>
  )
}
