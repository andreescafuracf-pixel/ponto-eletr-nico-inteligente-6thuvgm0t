/**
 * Reordenação cronológica de batidas manuais do ciclo de ponto.
 *
 * Problema resolvido: o ciclo rígido (entrada → saída do intervalo →
 * retorno → saída) rejeitava batidas fora de ordem, obrigando o admin a
 * apagar batidas corretas para relançar tudo. Agora o sistema posiciona
 * cada horário pela ORDEM CRONOLÓGICA REAL do dia.
 *
 * Ex.: lançar Entrada 11:42 com Saída Intervalo 13:03 já existente →
 * reordena para Entrada 11:42 · Saída Intervalo 13:03.
 *
 * Validação mantida (sentido lógico do ciclo):
 *   entrada < saída do intervalo < retorno do intervalo < saída final
 * Se o horário não couber em nenhuma posição válida, devolve erro claro
 * em português e NADA é gravado.
 */

import type { PontoTipo } from '@/types/ponto'

export interface BatidaSlot {
  tipo: PontoTipo
  /** HH:MM (vazio/em branco = slot sem batida) */
  hora: string
}

export interface SlotReordenado extends BatidaSlot {
  /**
   * 'existente' — veio do dia, não muda de lugar; 'nova' — foi posicionada
   * pela ordem cronológica; 'reposicionada' — existente cujo tipo mudou de
   * posição porque outra batida entrou antes dela.
   */
  situacao: 'existente' | 'nova' | 'reposicionada'
}

export interface ResultadoReordenacao {
  ok: boolean
  /** Mensagem de erro clara quando ok === false (não gravar nada). */
  erro?: string
  /** Sequência final em ordem cronológica (todos os slots preenchidos, existentes e novos). */
  sequencia?: SlotReordenado[]
  /** Horários da sequência formatados para exibição: "Entrada 11:42 · Saída 13:03". */
  resumo?: string
}

const CICLO_ORDEM: PontoTipo[] = ['entrada', 'pausa_inicio', 'pausa_fim', 'saida']

const LABELS: Record<PontoTipo, string> = {
  entrada: 'Entrada',
  pausa_inicio: 'Saída do Intervalo',
  pausa_fim: 'Retorno do Intervalo',
  saida: 'Saída (Encerramento)',
}

/** Metadados de cor/etiqueta por tipo — usados nos painéis de confirmação. */
export const CORES_TIPO: Record<PontoTipo, string> = {
  entrada: 'text-emerald-700',
  pausa_inicio: 'text-amber-700',
  pausa_fim: 'text-blue-700',
  saida: 'text-rose-700',
}

export function getLabelTipo(tipo: PontoTipo): string {
  return LABELS[tipo]
}

function toMinutos(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((v) => parseInt(v, 10))
  return (h || 0) * 60 + (m || 0)
}

function isValidHHMM(hhmm: string): boolean {
  return /^\d{2}:\d{2}$/.test(hhmm.trim())
}

/**
 * Ponto central do ajuste aprovado: dado o estado atual do dia (batidas
 * existentes, que NUNCA mudam de tipo nem de horário) e a batida nova que
 * o admin quer lançar (um único horário + tipo sugerido pela célula
 * clicada), decide:
 *
 *   1. qual tipo a batida nova DEVE ter para caber na posição cronológica
 *      correta do dia;
 *   2. se cabe (respeitando o sentido lógico do ciclo) — se não couber,
 *      devolve erro claro e sequencia === undefined.
 *
 * O tipo do slot na UI é apenas uma SUGESTÃO: quem manda é o horário.
 */
export function posicionarBatidaNoDia(params: {
  /** Estado real do dia (células preenchidas ou em branco). */
  slotsDoDia: BatidaSlot[]
  /** Tipo sugerido pela célula clicada — pode ser ajustado pela ordem cronológica. */
  tipoSugerido: PontoTipo
  /** Horário digitado pelo admin (HH:MM). */
  horaNova: string
  /** Quando true, permite sobrescrever o horário do tipoSugerido (edição de célula existente). */
  editandoSlotExistente?: boolean
}): ResultadoReordenacao {
  const { slotsDoDia, tipoSugerido, horaNova, editandoSlotExistente } = params

  if (!isValidHHMM(horaNova)) {
    return { ok: false, erro: 'Formato de horário inválido. Utilize HH:MM.' }
  }

  const horaMin = toMinutos(horaNova)

  // Slots realmente preenchidos do dia (exclui o slot em edição quando for o caso)
  const preenchidos = slotsDoDia.filter(
    (s) =>
      s.hora &&
      isValidHHMM(s.hora) &&
      CICLO_ORDEM.includes(s.tipo) &&
      !(editandoSlotExistente && s.tipo === tipoSugerido),
  )

  // ===== 1) Descobrir onde o horário novo CABE =====
  // A batida nova precisa respeitar o sentido lógico do ciclo: tudo que
  // vier ANTES dela no ciclo deve ter horário menor; tudo que vier DEPOIS,
  // horário maior.
  let tipoFinal: PontoTipo | null = null

  for (const candidato of CICLO_ORDEM) {
    // Se o slot candidato já está ocupado por uma batida existente, a nova
    // não pode tomar o lugar dele (o admin deve editar/remover aquela batida).
    if (preenchidos.some((s) => s.tipo === candidato)) continue

    const caberia = preenchidos.every((s) => {
      const idxSlot = CICLO_ORDEM.indexOf(s.tipo)
      const idxCand = CICLO_ORDEM.indexOf(candidato)
      const minSlot = toMinutos(s.hora)
      if (idxSlot < idxCand) return minSlot < horaMin
      if (idxSlot > idxCand) return minSlot > horaMin
      return true // não acontece: slot ocupado já foi filtrado acima
    })

    if (caberia) {
      tipoFinal = candidato
      break
    }
  }

  if (!tipoFinal) {
    const ocupados = preenchidos.map((s) => `${LABELS[s.tipo]} ${s.hora}`).join(', ')
    return {
      ok: false,
      erro:
        `O horário ${horaNova} não cabe em nenhuma posição válida do ciclo do dia ` +
        `(Entrada → Saída do Intervalo → Retorno do Intervalo → Saída). ` +
        `Batidas já registradas: ${ocupados || 'nenhuma'}. ` +
        `Verifique o horário digitado ou remova/edite uma das batidas existentes — nada foi gravado.`,
    }
  }

  // ===== 2) Montar a sequência final ordenada =====
  const sequencia: SlotReordenado[] = preenchidos.map((s) => ({
    tipo: s.tipo,
    hora: s.hora,
    situacao: 'existente' as const,
  }))
  sequencia.push({
    tipo: tipoFinal,
    hora: horaNova,
    situacao: tipoFinal === tipoSugerido && !editandoSlotExistente ? 'nova' : 'reposicionada',
  })
  sequencia.sort((a, b) => CICLO_ORDEM.indexOf(a.tipo) - CICLO_ORDEM.indexOf(b.tipo))

  const resumo = sequencia.map((s) => `${LABELS[s.tipo]} ${s.hora}`).join(' · ')

  return { ok: true, sequencia, resumo }
}

/**
 * Reordena o conjunto de horários digitado num formulário de dia completo
 * (Entrada / Saída Int. / Retorno Int. / Saída), atribuindo a cada horário
 * o tipo da posição cronológica em que ele cabe — mantendo o sentido lógico
 * do ciclo.
 *
 * Ex.: admin digitou Entrada 11:42 e Saída 13:03 (invertido) → o sistema
 * lança Entrada 11:42 e Saída do Intervalo 13:03, e avisa a reordenação.
 */
export function reordenarDiaCompleto(params: {
  entrada?: string
  pausaInicio?: string
  pausaFim?: string
  saida?: string
}): ResultadoReordenacao {
  const { entrada, pausaInicio, pausaFim, saida } = params

  const digitados = [
    { tipo: 'entrada' as PontoTipo, hora: entrada?.trim() || '' },
    { tipo: 'pausa_inicio' as PontoTipo, hora: pausaInicio?.trim() || '' },
    { tipo: 'pausa_fim' as PontoTipo, hora: pausaFim?.trim() || '' },
    { tipo: 'saida' as PontoTipo, hora: saida?.trim() || '' },
  ].filter((d) => d.hora !== '')

  if (digitados.length === 0) {
    return { ok: false, erro: 'Preencha pelo menos um horário para lançar o ponto.' }
  }

  for (const d of digitados) {
    if (!isValidHHMM(d.hora)) {
      return { ok: false, erro: `Formato de horário inválido: "${d.hora}". Utilize HH:MM.` }
    }
  }

  // Ordena pelos minutos reais e reatribui os tipos na ordem do ciclo
  const ordenados = [...digitados].sort((a, b) => toMinutos(a.hora) - toMinutos(b.hora))
  const sequencia: SlotReordenado[] = ordenados.map((d, i) => ({
    tipo: CICLO_ORDEM[i],
    hora: d.hora,
    situacao: CICLO_ORDEM[i] === d.tipo ? 'existente' : 'reposicionada',
  }))

  // Sentido lógico: horários devem ser estritamente crescentes
  for (let i = 0; i < sequencia.length - 1; i++) {
    if (toMinutos(sequencia[i].hora) >= toMinutos(sequencia[i + 1].hora)) {
      return {
        ok: false,
        erro:
          `Incoerência cronológica: não é possível lançar dois horários iguais ` +
          `(${sequencia[i].hora}) no mesmo dia. Ajuste os horários — nada foi gravado.`,
      }
    }
  }

  // Regra especial: pausa_fim sem pausa_inicio não faz sentido
  const temPausaFim = sequencia.some((s) => s.tipo === 'pausa_fim')
  const temPausaInicio = sequencia.some((s) => s.tipo === 'pausa_inicio')
  if (temPausaFim && !temPausaInicio) {
    return {
      ok: false,
      erro:
        'Você informou o Retorno do Intervalo sem informar a Saída para o Intervalo. ' +
        'Preencha os dois horários do intervalo ou remova o retorno — nada foi gravado.',
    }
  }

  // Regra especial: saída final antes do retorno do intervalo (dia incompleto)
  if (temPausaInicio && !temPausaFim) {
    const idxPausa = sequencia.findIndex((s) => s.tipo === 'pausa_inicio')
    if (idxPausa === sequencia.length - 1) {
      // pausa_inicio é a última batida do dia: válido (intervalo em aberto),
      // mantém como está.
    }
  }

  const resumo = sequencia.map((s) => `${LABELS[s.tipo]} ${s.hora}`).join(' · ')
  return { ok: true, sequencia, resumo }
}

/** Formatador de par de intervalo 1h (usado no painel rápido). */
export function formatarParIntervalo(pausaInicio: string, pausaFim: string): string {
  return `Saída do Intervalo ${pausaInicio} · Retorno do Intervalo ${pausaFim}`
}

export function tipoParaLabel(tipo: PontoTipo): string {
  return LABELS[tipo]
}

export function formatarSequenciaCompleta(sequencia: { tipo: PontoTipo; hora: string }[]): string {
  return sequencia.map((s) => `${LABELS[s.tipo]} ${s.hora}`).join(' · ')
}

/**
 * Erro lançado quando a sequência digitada num formulário de dia completo
 * não fecha no sentido lógico do ciclo. A mensagem já está em português e
 * pronta para exibição.
 */
export class OrdenacaoInvalidaError extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'OrdenacaoInvalidaError'
  }
}

/**
 * Formulário de dia completo: reordena os horários digitados pela ordem
 * cronológica real, reatribuindo o tipo de cada posição do ciclo
 * (Entrada → Saída do Intervalo → Retorno do Intervalo → Saída).
 * Lança OrdenacaoInvalidaError quando a sequência não fecha
 * (horários iguais, retorno sem saída do intervalo, etc.).
 */
export function ordenarCicloCronologicamente(
  itens: BatidaSlot[],
): { tipo: PontoTipo; hora: string }[] {
  const resultado = reordenarDiaCompleto({
    entrada: itens.find((i) => i.tipo === 'entrada')?.hora,
    pausaInicio: itens.find((i) => i.tipo === 'pausa_inicio')?.hora,
    pausaFim: itens.find((i) => i.tipo === 'pausa_fim')?.hora,
    saida: itens.find((i) => i.tipo === 'saida')?.hora,
  })

  if (!resultado.ok || !resultado.sequencia) {
    throw new OrdenacaoInvalidaError(
      resultado.erro || 'Incoerência cronológica na sequência informada — nada foi gravado.',
    )
  }

  return resultado.sequencia.map((s) => ({ tipo: s.tipo, hora: s.hora }))
}
