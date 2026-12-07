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

/** Re-export necessário para os consumidores (InlineEditPontoModal etc.). */
export type { PontoTipo }

export interface BatidaSlot {
  tipo: PontoTipo
  /** HH:MM (vazio/em branco = slot sem batida) */
  hora: string
  /** id do registro no banco, quando a batida já foi gravada (permite relabel via update). */
  logId?: string
}

export interface SlotReordenado extends BatidaSlot {
  /**
   * 'existente' — veio do dia, não muda de lugar; 'nova' — foi posicionada
   * pela ordem cronológica; 'reposicionada' — existente cujo tipo mudou de
   * posição porque outra batida entrou antes dela.
   */
  situacao: 'existente' | 'nova' | 'reposicionada'
  /** Tipo original do registro (antes da reclassificação) — para exibir "Entrada → Saída do Intervalo". */
  tipoAnterior?: PontoTipo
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

export const CICLO_ORDEM: PontoTipo[] = ['entrada', 'pausa_inicio', 'pausa_fim', 'saida']

/** Ordem do ciclo exportada para validação de ajustes manuais de rótulo. */
export function getCicloOrdem(): PontoTipo[] {
  return [...CICLO_ORDEM]
}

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
    logId: s.logId,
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

/**
 * Realocação com RELABEL COMPLETO do dia (v0.0.30): quando a batida nova
 * cai antes de batidas já existentes, o tipo delas é reatribuído pela ordem
 * cronológica (shift) em vez de rejeitar o lançamento.
 *
 * Caso real do piloto: dia com totem rotulado errado — "Entrada 11:32" e
 * "Saída do Intervalo 16:57" — e o admin quer lançar a Entrada 08:00
 * verdadeira. Com o relabel: 08:00 Entrada · 11:32 Saída do Intervalo ·
 * 16:57 Retorno do Intervalo. Nada é apagado: os registros existentes são
 * ATUALIZADOS (update) mantendo origem/auditoria.
 *
 * Regras:
 *  - Horários continuam estritamente crescentes (sentido lógico do ciclo);
 *    sequência impossível continua bloqueada com erro claro e nada gravado.
 *  - 'existentes' nunca mudam de horário — só de tipo (rótulo). A decisão
 *    final é do admin: o painel de prévia permite ajustar o tipo de
 *    qualquer batida antes de confirmar (ver tiposSugeridosOverride).
 */
export function realocarBatidaNoDia(params: {
  slotsDoDia: BatidaSlot[]
  tipoSugerido: PontoTipo
  horaNova: string
  editandoSlotExistente?: boolean
}): ResultadoReordenacao {
  const { slotsDoDia, tipoSugerido, horaNova, editandoSlotExistente } = params

  if (!isValidHHMM(horaNova)) {
    return { ok: false, erro: 'Formato de horário inválido. Utilize HH:MM.' }
  }

  const preenchidos = slotsDoDia.filter(
    (s) =>
      s.hora &&
      isValidHHMM(s.hora) &&
      CICLO_ORDEM.includes(s.tipo) &&
      !(editandoSlotExistente && s.tipo === tipoSugerido),
  )

  // Sequência cronológica: novas + existentes, ordenada pela hora real
  // (empate é impossível de gravar — dois registros no mesmo minuto).
  const todos = [
    ...preenchidos.map((s) => ({ tipo: s.tipo, hora: s.hora, existente: true })),
    { tipo: tipoSugerido, hora: horaNova, existente: false },
  ]
  todos.sort((a, b) => toMinutos(a.hora) - toMinutos(b.hora))

  if (todos.length > CICLO_ORDEM.length) {
    return {
      ok: false,
      erro:
        `O dia já tem ${preenchidos.length} batida(s) do ciclo registrada(s) ` +
        `(${preenchidos.map((s) => `${LABELS[s.tipo]} ${s.hora}`).join(', ')}) e suporta no ` +
        `máximo ${CICLO_ORDEM.length} — o horário ${horaNova} não cabe em nenhuma posição, ` +
        `mesmo reclassificando. Edite ou remova uma das batidas existentes — nada foi gravado.`,
    }
  }

  for (let i = 0; i < todos.length - 1; i++) {
    if (toMinutos(todos[i].hora) >= toMinutos(todos[i + 1].hora)) {
      return {
        ok: false,
        erro:
          `Incoerência cronológica: já existe uma batida registrada às ${todos[i + 1].hora} ` +
          `(não é possível lançar duas batidas no mesmo horário). Ajuste o horário digitado ` +
          `ou edite a batida existente — nada foi gravado.`,
      }
    }
  }

  // Relabel: cada posição cronológica recebe o tipo daquela posição do ciclo.
  // (Com até 4 batidas do ciclo, a ordem temporal define o rótulo — inclusive
  // o das batidas que já existiam, corrigindo rótulos errados do totem.)
  const sequencia: SlotReordenado[] = todos.map((d, i) => {
    const slotOrigem = d.existente ? preenchidos.find((s) => s.hora === d.hora) : undefined
    return {
      tipo: CICLO_ORDEM[i],
      hora: d.hora,
      logId: slotOrigem?.logId,
      situacao: d.existente ? (CICLO_ORDEM[i] === d.tipo ? 'existente' : 'reposicionada') : 'nova',
      tipoAnterior: d.existente && CICLO_ORDEM[i] !== d.tipo ? d.tipo : undefined,
    }
  })

  // Coerência de rótulos resultantes (ex.: Retorno do Intervalo sem Saída do
  // Intervalo não faz sentido no mundo real) — o admin pode corrigir na prévia.
  const erroCoerencia = validarCoerenciaRelabel(sequencia)
  if (erroCoerencia) return { ok: false, erro: erroCoerencia }

  const resumo = sequencia.map((s) => `${LABELS[s.tipo]} ${s.hora}`).join(' · ')
  return { ok: true, sequencia, resumo }
}

/**
 * Casos especiais que o relabel cronológico puro NÃO cobre — o admin decide
 * na prévia (o relabel assume que a ordem temporal define o rótulo):
 *
 *  - <4 batidas com "buraco" de tipo no meio (ex.: Entrada 08:00 + Saída
 *    17:00 → ok; mas Entrada 08:00 + Saída do Intervalo 09:00 deixaria o dia
 *    sem saída final — válido e mantido, intervalo em aberto);
 *  - Retorno do Intervalo sem Saída do Intervalo (impossível no mundo real);
 *  - mais batidas do que posições do ciclo (rejeitado — nada gravado).
 */
function validarCoerenciaRelabel(sequencia: SlotReordenado[]): string | null {
  const temPausaFim = sequencia.some((s) => s.tipo === 'pausa_fim')
  const temPausaInicio = sequencia.some((s) => s.tipo === 'pausa_inicio')
  if (temPausaFim && !temPausaInicio) {
    return (
      'A sequência resultante tem Retorno do Intervalo sem Saída do Intervalo. ' +
      'Ajuste o horário ou os rótulos na prévia — nada foi gravado.'
    )
  }
  return null
}

/**
 * Realocação de um LOTE de horários digitados de uma vez (aba Completar em
 * Branco — "Salvar Todos"): existentes + todos os digitados são ordenados
 * pela hora real e cada posição cronológica recebe o rótulo do ciclo.
 * Permite override manual de rótulo por horário (tiposOverride, chaveado
 * pela hora HH:MM) decidido na prévia do painel.
 */
export function realocarLoteNoDia(params: {
  slotsDoDia: BatidaSlot[]
  /** Horários digitados no formulário (o tipo do campo é só sugestão). */
  novos: { tipoSugerido: PontoTipo; hora: string }[]
  /** Override de rótulo por hora (da prévia editável), chaveado por HH:MM. */
  tiposOverride?: Record<string, PontoTipo>
}): ResultadoReordenacao {
  const { slotsDoDia, novos, tiposOverride } = params

  for (const n of novos) {
    if (!isValidHHMM(n.hora)) {
      return { ok: false, erro: `Formato de horário inválido: "${n.hora}". Utilize HH:MM.` }
    }
  }

  const preenchidos = slotsDoDia.filter(
    (s) => s.hora && isValidHHMM(s.hora) && CICLO_ORDEM.includes(s.tipo),
  )

  const todos = [
    ...preenchidos.map((s) => ({ tipo: s.tipo, hora: s.hora, existente: true })),
    ...novos.map((n) => ({ tipo: n.tipoSugerido, hora: n.hora.trim(), existente: false })),
  ]
  todos.sort((a, b) => toMinutos(a.hora) - toMinutos(b.hora))

  for (let i = 0; i < todos.length - 1; i++) {
    if (toMinutos(todos[i].hora) === toMinutos(todos[i + 1].hora)) {
      return {
        ok: false,
        erro:
          `Incoerência cronológica: há duas batidas no mesmo horário (${todos[i].hora}). ` +
          `Ajuste os horários digitados — nada foi gravado.`,
      }
    }
  }

  if (todos.length > CICLO_ORDEM.length) {
    return {
      ok: false,
      erro:
        `O dia suporta no máximo ${CICLO_ORDEM.length} batidas do ciclo ` +
        `(Entrada, Saída do Intervalo, Retorno do Intervalo e Saída). ` +
        `Remova um dos horários digitados — nada foi gravado.`,
    }
  }

  const sequencia: SlotReordenado[] = todos.map((d, i) => {
    const tipoRelabel = CICLO_ORDEM[i]
    const override = tiposOverride?.[d.hora]
    const tipoFinal = override || tipoRelabel
    const slotOrigem = d.existente ? preenchidos.find((s) => s.hora === d.hora) : undefined
    return {
      tipo: tipoFinal,
      hora: d.hora,
      logId: slotOrigem?.logId,
      situacao: d.existente ? (tipoFinal === d.tipo ? 'existente' : 'reposicionada') : 'nova',
      tipoAnterior: d.existente && tipoFinal !== d.tipo ? d.tipo : undefined,
    }
  })

  const erroCoerencia = validarCoerenciaRelabel(sequencia)
  if (erroCoerencia) return { ok: false, erro: erroCoerencia }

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
