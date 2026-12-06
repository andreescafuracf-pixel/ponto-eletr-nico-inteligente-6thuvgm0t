import pb from '@/lib/pocketbase/client'
import type { Funcionario } from '@/types/ponto'

/**
 * Persiste a Carga Horária Semanal (jornada contratual fixa) do colaborador.
 * É um dado do CADASTRO — vive na coleção `funcionarios`, não muda por período
 * (diferente das Horas Extras Antigas, que são por funcionário + AAAA-MM).
 *
 * A gravação direta no registro exige papel master/admin (regras da coleção);
 * não-admins nunca chegam aqui (o rodapé nem oferece o botão de edição).
 */
export async function saveCargaHorariaSemanal(
  funcionario: Funcionario,
  cargaHoras: number,
  registradoPor: string,
): Promise<Funcionario> {
  const safe = Math.round(cargaHoras * 100) / 100
  if (!Number.isFinite(safe) || safe <= 0 || safe > 80) {
    throw new Error('Carga horária semanal inválida (use de 1 a 80 horas).')
  }

  const updated = await pb.collection('funcionarios').update<Funcionario>(funcionario.id, {
    carga_horaria_semanal: safe,
  })

  console.info(
    `[auditoria] Carga Horária Semanal de ${funcionario.nome} (${funcionario.matricula}) ` +
      `alterada para ${safe}h por ${registradoPor}`,
  )

  return updated
}
