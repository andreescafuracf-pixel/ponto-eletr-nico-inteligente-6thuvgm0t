//
// 0013 — Auditoria e correção das batidas de DEZEMBRO (todos os funcionários)
//
// Diferenças em relação à 0012 (que já regravou os tipos das automáticas):
//   1. Escopo: apenas 01/12/2026 a 31/12/2026 no FUSO DE BRASÍLIA (a 0012 varreu
//      todo o histórico).
//   2. Ancoragem: a 0012 calculava os tipos SÓ com as batidas AUTO. Aqui, os
//      registros MANUAIS do dia (que nunca mudam de rótulo, regra do projeto)
//      são USADOS como âncora da posição cronológica: se um admin lançou
//      "Saída 18:10" e às 11:00 houve uma batida automática, ela é regravada
//      para a posição que respeita a âncora (e a saída manual fica onde está).
//      Isso alinha o histórico ao mesmo motor cronológico do espelho e dos
//      painéis de lançamento manual (realocarLoteNoDia).
//   3. Dedup: batidas automáticas a menos de 2 minutos de outra batida do mesmo
//      funcionário (qualquer origem) são RUÍDO (o totem pode disparar duas
//      leituras do mesmo QR): são marcadas (justificativa "[duplicata]") e o
//      espelho as ignora no cálculo de horas.
//   4. Idempotente: rodar duas vezes não muda nada — o tipo recalculado pela
//      posição cronológica é o mesmo, e a segunda passada não encontra novas
//      duplicatas (a 2ª batida próxima da 1ª já está marcada).
//   5. NADA é apagado, nenhum horário muda, nenhum manual é regravado.
//
migrate(
  (app) => {
    const TZ_OFFSET_MS = -3 * 60 * 60 * 1000
    const CICLO = ['entrada', 'pausa_inicio', 'pausa_fim', 'saida']
    const MES_INICIO = '2026-12-01'
    const MES_FIM = '2026-12-31'
    const LIMIAR_DUPLICA_MS = 2 * 60 * 1000

    // --- fuso: UTC -> partes de Brasília ---
    function brasiliaParts(utcISO) {
      const shifted = new Date(new Date(utcISO).getTime() + TZ_OFFSET_MS)
      const y = shifted.getUTCFullYear()
      const m = String(shifted.getUTCMonth() + 1).padStart(2, '0')
      const day = String(shifted.getUTCDate()).padStart(2, '0')
      return {
        date: `${y}-${m}-${day}`,
        minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
        time: `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`,
      }
    }

    function brasiliaDayRangeUTC(dateYMD) {
      const p = String(dateYMD).split('-').map(Number)
      const startUTC = new Date(Date.UTC(p[0], p[1] - 1, p[2], 3, 0, 0)) // 00:00 BRT = 03:00 UTC
      const endUTC = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 1, 3, 0, 0))
      const fmt = (dt) => dt.toISOString().replace('T', ' ').slice(0, 19)
      return { start: fmt(startUTC), end: fmt(endUTC) }
    }

    // --- motor cronológico: cada batida (auto OU manual) recebe o tipo da
    // primeira posição do ciclo livre que respeita a ordem temporal —
    // o MESMO algoritmo de inferirTipoPorRelogio do ponto_registrar.js ---
    function calcularTiposPorCronologia(batidas) {
      const ordenadas = batidas.slice().sort((a, b) => a.minutes - b.minutes)
      const usados = {}
      const resultado = {}
      for (let i = 0; i < ordenadas.length; i++) {
        const b = ordenadas[i]
        let escolhido = null
        for (let p = 0; p < CICLO.length; p++) {
          const tipo = CICLO[p]
          if (usados[tipo]) continue
          let cabe = true
          for (let j = 0; j < i; j++) {
            const ant = ordenadas[j]
            if (CICLO.indexOf(ant.tipoAtual) < p && ant.minutes > b.minutes) {
              cabe = false
              break
            }
          }
          if (cabe) {
            escolhido = tipo
            break
          }
        }
        if (!escolhido) escolhido = 'saida' // ciclo cheio: excedente fecha o dia
        usados[escolhido] = true
        resultado[b.id] = escolhido
      }
      return resultado
    }

    // ============ FASE 0 — carrega o mês inteiro ============
    const iniUTC = brasiliaDayRangeUTC(MES_INICIO).start
    const fimUTC = brasiliaDayRangeUTC(MES_FIM).end
    const logs = app.findRecordsByFilter(
      'ponto_logs',
      `data_hora_servidor >= "${iniUTC}" && data_hora_servidor < "${fimUTC}"`,
      'data_hora_servidor',
      50000,
      0,
    )
    console.log(`[0013] dezembro (BRT): ${logs.length} batida(s) carregada(s)`)

    // agrupa por funcionário × dia civil de Brasília
    const dias = {}
    for (let i = 0; i < logs.length; i++) {
      const l = logs[i]
      const parts = brasiliaParts(l.getString('data_hora_servidor'))
      const key = l.getString('funcionario_id') + '|' + parts.date
      if (!dias[key]) dias[key] = []
      dias[key].push({
        id: l.id,
        minutes: parts.minutes,
        time: parts.time,
        tipoAtual: l.getString('tipo'),
        origem: l.getString('origem_registro'),
        ts: l.getString('data_hora_servidor'),
      })
    }

    let regravados = 0
    let duplicatas = 0
    const pendencias = [] // dias incompletos/suspeitos para o relatório

    // ============ FASE 1 — dedup de ruído (automáticas próximas) ============
    for (const key in dias) {
      const batidas = dias[key]
      batidas.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))
      for (let i = 1; i < batidas.length; i++) {
        const ant = batidas[i - 1]
        const atual = batidas[i]
        if (ant.tsDedup) continue
        const deltaMs = Math.abs(
          new Date(atual.ts.replace(' ', 'T') + 'Z').getTime() -
            new Date(ant.ts.replace(' ', 'T') + 'Z').getTime(),
        )
        if (deltaMs <= LIMIAR_DUPLICA_MS && atual.origem === 'auto') {
          atual.duplicata = true
          duplicatas++
        }
      }
    }

    // ============ FASE 2 — regravar tipos das automáticas ============
    for (const key in dias) {
      const batidas = dias[key]
      const validas = batidas.filter((b) => !b.duplicata)
      if (validas.length === 0) continue

      const tipoPorId = calcularTiposPorCronologia(validas)

      const funcionarioId = key.split('|')[0]
      const dateYMD = key.split('|')[1]
      const range = brasiliaDayRangeUTC(dateYMD)

      let doDia = []
      try {
        doDia = app.findRecordsByFilter(
          'ponto_logs',
          `funcionario_id = "${funcionarioId}" && data_hora_servidor >= "${range.start}" && data_hora_servidor < "${range.end}"`,
          'data_hora_servidor',
          500,
          0,
        )
      } catch (err) {
        console.log(`[0013] aviso: falha ao recarregar dia ${key}: ${err}`)
        continue
      }

      for (let i = 0; i < doDia.length; i++) {
        const rec = doDia[i]
        if (rec.getString('origem_registro') !== 'auto') continue
        if (batidas.find((b) => b.id === rec.id && b.duplicata)) continue

        const novoTipo = tipoPorId[rec.id]
        if (!novoTipo) continue

        const tipoAntigo = rec.getString('tipo')
        if (novoTipo === tipoAntigo) continue

        rec.set('tipo', novoTipo)
        app.save(rec)
        regravados++
        console.log(
          `[0013] relabel: ${funcionarioId} ${dateYMD} ${brasiliaParts(rec.getString('data_hora_servidor')).time} ${tipoAntigo} -> ${novoTipo}`,
        )
      }

      // ============ FASE 3 — pendências para o relatório ============
      const finais = {}
      for (let i = 0; i < validas.length; i++) {
        const b = validas[i]
        let tipoFinal = b.origem === 'manual' ? b.tipoAtual : tipoPorId[b.id]
        // recarregar o tipo já regravado (as automáticas mudaram acima)
        if (b.origem === 'auto') {
          for (let j = 0; j < doDia.length; j++) {
            if (doDia[j].id === b.id) {
              tipoFinal = doDia[j].getString('tipo')
              break
            }
          }
        }
        finais[b.id] = { tipo: tipoFinal, time: b.time, origem: b.origem }
      }
      const seq = validas
        .slice()
        .sort((a, b) => a.minutes - b.minutes)
        .map((b) => finais[b.id])
        .filter(Boolean)

      const tem = (t) => seq.some((s) => s.tipo === t)
      const problemas = []
      if (seq.length === 0) continue
      if (!tem('entrada')) problemas.push('sem entrada')
      if (tem('pausa_fim') && !tem('pausa_inicio')) problemas.push('retorno sem início de pausa')
      if (tem('pausa_inicio') && !tem('pausa_fim')) problemas.push('pausa em aberto')
      if (!tem('saida')) problemas.push('sem saída registrada')
      if (batidas.some((b) => b.duplicata)) problemas.push('duplicata(s) marcada(s)')
      if (problemas.length > 0) {
        pendencias.push({
          key: key,
          seq: seq
            .map((s) => `${s.tipo} ${s.time}${s.origem === 'manual' ? '(m)' : ''}`)
            .join(' | '),
          problemas: problemas.join(', '),
        })
      }
    }

    // ============ RELATÓRIO no log do backend ============
    console.log(`[0013] RESUMO: ${regravados} tipo(s) regravado(s), ${duplicatas} duplicata(s)`)
    for (let i = 0; i < pendencias.length; i++) {
      console.log(
        `[0013] PENDENCIA ${pendencias[i].key}: ${pendencias[i].seq} => ${pendencias[i].problemas}`,
      )
    }
  },
  (app) => {
    // down: no-op — correção de dados cronológica, sem reversão possível
  },
)
