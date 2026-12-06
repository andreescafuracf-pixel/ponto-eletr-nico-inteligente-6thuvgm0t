import { pb } from '@/lib/pocketbase/client'

/**
 * Serviço da coleção `feriados`: dias marcados como FERIADO pelo admin
 * (migration 0011). Feriado é por DATA (dia inteiro, empresa inteira) —
 * não por colaborador.
 */

export interface FeriadoRecord {
  id: string
  data: string // "YYYY-MM-DD"
  justificativa: string
  registrado_por: string
  created: string
  updated: string
}

/** Busca todos os feriados marcados dentro de um mês (year 1–12, mês do espelho). */
export async function fetchFeriadosByMonth(year: number, month: number): Promise<FeriadoRecord[]> {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`
  return pb.collection('feriados').getFullList<FeriadoRecord>({
    filter: `data ~ "${prefix}"`,
    sort: 'data',
  })
}

/** Marca um dia como feriado (admin, com dupla confirmação na camada de UI). */
export async function saveFeriado(params: {
  dateStr: string // "YYYY-MM-DD"
  justificativa: string
  registradoPor: string
}): Promise<FeriadoRecord> {
  return pb.collection('feriados').create<FeriadoRecord>({
    data: params.dateStr,
    justificativa: params.justificativa,
    registrado_por: params.registradoPor,
  })
}

/** Desmarca um dia como feriado (admin). */
export async function deleteFeriado(id: string): Promise<void> {
  await pb.collection('feriados').delete(id)
}
