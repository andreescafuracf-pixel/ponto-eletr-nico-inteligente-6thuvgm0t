import pb from '@/lib/pocketbase/client'
import type { Funcionario } from '@/types/ponto'

/**
 * Saldo de "Horas Extras Antigas" — saldo vindo do equipamento de ponto
 * anterior, por colaborador + período (AAAA-MM). Persistido na coleção
 * `horas_extras_antigas` (uma linha única por colaborador/período).
 */

export interface HorasExtrasAntigasRecord {
  id: string
  funcionario_id: string
  periodo: string
  saldo_minutos: number
  registrado_por?: string
  observacao?: string
  updated?: string
}

/** Chave de período AAAA-MM */
export function getPeriodoKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`
}

/**
 * Carrega todos os saldos antigos de um período, indexados por funcionário_id.
 * Erros de permissão (usuário sem acesso) retornam mapa vazio — o valor só
 * não aparece para quem não pode vê-lo.
 */
export async function fetchSaldosAntigosByPeriodo(
  year: number,
  month: number,
): Promise<Map<string, HorasExtrasAntigasRecord>> {
  const periodo = getPeriodoKey(year, month)
  const map = new Map<string, HorasExtrasAntigasRecord>()
  try {
    const records = await pb
      .collection('horas_extras_antigas')
      .getFullList<HorasExtrasAntigasRecord>({
        filter: `periodo = "${periodo}"`,
        requestKey: null,
      })
    for (const rec of records) {
      map.set(rec.funcionario_id, rec)
    }
  } catch (err) {
    console.warn('Erro ao carregar horas extras antigas:', err)
  }
  return map
}

/**
 * Salva (cria ou atualiza) o saldo antigo de um colaborador no período.
 * Retorna o registro salvo.
 */
export async function saveSaldoAntigo(params: {
  funcionario: Pick<Funcionario, 'id'>
  year: number
  month: number
  saldoMinutos: number
  registradoPor?: string
}): Promise<HorasExtrasAntigasRecord> {
  const periodo = getPeriodoKey(params.year, params.month)

  // Busca registro existente para este colaborador + período
  const existing = await pb
    .collection('horas_extras_antigas')
    .getList<HorasExtrasAntigasRecord>(1, 1, {
      filter: `funcionario_id = "${params.funcionario.id}" && periodo = "${periodo}"`,
      requestKey: null,
    })

  if (existing.items.length > 0) {
    return pb.collection('horas_extras_antigas').update<HorasExtrasAntigasRecord>(
      existing.items[0].id,
      {
        saldo_minutos: params.saldoMinutos,
        registrado_por: params.registradoPor || '',
      },
      { requestKey: null },
    )
  }

  return pb.collection('horas_extras_antigas').create<HorasExtrasAntigasRecord>(
    {
      funcionario_id: params.funcionario.id,
      periodo,
      saldo_minutos: params.saldoMinutos,
      registrado_por: params.registradoPor || '',
    },
    { requestKey: null },
  )
}

/**
 * Carrega o saldo antigo de um único colaborador no período (ou null se não
 * houver registro salvo). Usado na visão somente-leitura do colaborador.
 */
export async function fetchSaldoAntigo(
  funcionarioId: string,
  year: number,
  month: number,
): Promise<HorasExtrasAntigasRecord | null> {
  try {
    const existing = await pb
      .collection('horas_extras_antigas')
      .getList<HorasExtrasAntigasRecord>(1, 1, {
        filter: `funcionario_id = "${funcionarioId}" && periodo = "${getPeriodoKey(year, month)}"`,
        requestKey: null,
      })
    return existing.items[0] || null
  } catch (err) {
    console.warn('Erro ao carregar saldo de horas extras antigas:', err)
    return null
  }
}
