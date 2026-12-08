/**
 * Helpers de domínio para funcionários.
 */
import type { Funcionario } from '@/types/ponto'

/** Um funcionário só registra ponto se estiver ativo no sistema. */
export function isFuncionarioAtivo(f: Funcionario | null | undefined): boolean {
  return !!f && f.ativo !== false
}
