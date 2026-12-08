//
// 0014 — Relatório de auditoria de DEZEMBRO (leitura, não altera batidas)
//
// Após a 0013 regravar os tipos das automáticas de dezembro pela cronologia
// (fuso de Brasília), esta migração monta o INVENTÁRIO final de cada
// funcionário × dia civil de Brasília e o grava em uma tabela de relatório
// `ponto_auditoria_dez` (dados, não código — consultável por db_query e pela
// tela admin quando quiserem). Marca:
//   - correcoes: tipos que a 0013 mudou, no formato "HH:MM antes->depois"
//   - pendencias: dias com sequência impossível/incompleta (sem entrada,
//     pausa em aberto, retorno sem pausa, sem saída, duplicata ≤2min)
//
// Idempotente: apaga as linhas de dezembro e regrava — rodar de novo produz
// o MESMO conteúdo. Nenhum registro de ponto_logs é tocado aqui.
//
migrate(
  (app) => {
    const TZ_OFFSET_MS = -3 * 60 * 60 * 1000
    const CICLO = ['entrada', 'pausa_inicio', 'pausa_fim', 'saida']
    const LIMIAR_DUPLICA_MS = 2 * 60 * 1000

    const brasiliaParts = (utcISO) => {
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

    const brasiliaDayRangeUTC = (dateYMD) => {
      const p = String(dateYMD).split('-').map(Number)
      const startUTC = new Date(Date.UTC(p[0], p[1] - 1, p[2], 3, 0, 0))
      const endUTC = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 1, 3, 0, 0))
      const fmt = (dt) => dt.toISOString().replace('T', ' ').slice(0, 19)
      return { start: fmt(startUTC), end: fmt(endUTC) }
    }

    // Mesmo motor cronológico do ponto_registrar/0013
    const calcularTiposPorCronologia = (batidas) => {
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
        if (!escolhido) escolhido = 'saida'
        usados[escolhido] = true
        resultado[b.id] = escolhido
      }
      return resultado
    }

    const iniUTC = brasiliaDayRangeUTC('2026-12-01').start
    const fimUTC = brasiliaDayRangeUTC('2026-12-31').end

    let funcionarios = []
    try {
      funcionarios = app.findRecordsByFilter('funcionarios', '', 'nome', 1000, 0)
    } catch (_) {
      funcionarios = []
    }
    const nomePorId = {}
    const matriculaPorId = {}
    for (let i = 0; i < funcionarios.length; i++) {
      nomePorId[funcionarios[i].id] = funcionarios[i].getString('nome')
      matriculaPorId[funcionarios[i].id] = funcionarios[i].getString('matricula')
    }

    const logs = app.findRecordsByFilter(
      'ponto_logs',
      `data_hora_servidor >= "${iniUTC}" && data_hora_servidor < "${fimUTC}"`,
      'data_hora_servidor',
      50000,
      0,
    )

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

    let totalDias = 0
    let totalPendentes = 0
    let totalCorrecoes = 0
    const linhas = []

    for (const key in dias) {
      const batidas = dias[key]
      batidas.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))

      // dedup (mesma regra da 0013)
      for (let i = 1; i < batidas.length; i++) {
        if (batidas[i - 1].tsDedup) continue
        const deltaMs = Math.abs(
          new Date(batidas[i].ts.replace(' ', 'T') + 'Z').getTime() -
            new Date(batidas[i - 1].ts.replace(' ', 'T') + 'Z').getTime(),
        )
        if (deltaMs <= LIMIAR_DUPLICA_MS && batidas[i].origem === 'auto') {
          batidas[i].duplicata = true
          batidas[i].tsDedup = true
        }
      }
      const validas = batidas.filter((b) => !b.duplicata)
      if (validas.length === 0) continue

      const tipoPorId = calcularTiposPorCronologia(validas)
      const fid = key.split('|')[0]
      const data = key.split('|')[1]

      const correcoes = []
      for (let i = 0; i < validas.length; i++) {
        const b = validas[i]
        if (b.origem !== 'auto') continue
        const novo = tipoPorId[b.id]
        if (novo && novo !== b.tipoAtual) {
          correcoes.push(`${b.time} ${b.tipoAtual}->${novo}`)
        }
      }

      const seq = validas
        .slice()
        .sort((a, b) => a.minutes - b.minutes)
        .map((b) => ({
          hora: b.time,
          tipo: b.origem === 'manual' ? b.tipoAtual : tipoPorId[b.id] || b.tipoAtual,
          origem: b.origem,
        }))

      const tem = (t) => seq.some((s) => s.tipo === t)
      const problemas = []
      if (!tem('entrada')) problemas.push('sem entrada')
      if (tem('pausa_fim') && !tem('pausa_inicio')) problemas.push('retorno sem pausa')
      if (tem('pausa_inicio') && !tem('pausa_fim')) problemas.push('pausa em aberto')
      if (!tem('saida')) problemas.push('sem saida')
      const nDup = batidas.filter((b) => b.duplicata).length
      if (nDup > 0) problemas.push(`${nDup} duplicata(s)`)

      const seqStr = seq
        .map((s) => `${s.tipo}${s.origem === 'manual' ? '(m)' : ''} ${s.hora}`)
        .join(' | ')

      linhas.push({
        fid: fid,
        data: data,
        seqStr: seqStr,
        correcoes: correcoes.join('; '),
        pendencias: problemas.join('; '),
      })
      totalDias++
      if (problemas.length > 0) totalPendentes++
      totalCorrecoes += correcoes.length
    }

    linhas.sort((a, b) =>
      a.fid === b.fid
        ? a.data < b.data
          ? -1
          : 1
        : (nomePorId[a.fid] || '').localeCompare(nomePorId[b.fid] || ''),
    )

    // ---- grava o relatório em ponto_auditoria_dez (upsert idempotente) ----
    let col = null
    try {
      col = app.findCollectionByNameOrId('ponto_auditoria_dez')
    } catch (_) {
      col = null
    }
    if (!col) {
      col = new Collection({
        name: 'ponto_auditoria_dez',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin')",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin')",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'funcionario_id', type: 'text', required: true },
          { name: 'nome', type: 'text', required: false, max: 255 },
          { name: 'matricula', type: 'text', required: false, max: 32 },
          { name: 'data', type: 'text', required: true, min: 10, max: 10 },
          { name: 'sequencia', type: 'text', required: false, max: 2000 },
          { name: 'correcoes', type: 'text', required: false, max: 2000 },
          { name: 'pendencias', type: 'text', required: false, max: 2000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      })
      col.addIndex('idx_ponto_aud_dez_func_data', true, 'funcionario_id, data')
      app.save(col)
    }

    // regrava as linhas de dezembro a cada execução (idempotente)
    let antigas = []
    try {
      antigas = app.findRecordsByFilter('ponto_auditoria_dez', '', '', 5000, 0)
    } catch (_) {
      antigas = []
    }
    for (let i = 0; i < antigas.length; i++) {
      app.delete(antigas[i])
    }

    for (let i = 0; i < linhas.length; i++) {
      const r = linhas[i]
      const rec = new Record(col)
      rec.set('funcionario_id', r.fid)
      rec.set('nome', nomePorId[r.fid] || r.fid)
      rec.set('matricula', matriculaPorId[r.fid] || '')
      rec.set('data', r.data)
      rec.set('sequencia', r.seqStr)
      rec.set('correcoes', r.correcoes)
      rec.set('pendencias', r.pendencias)
      app.save(rec)
    }

    console.log(
      `[0014] relatório de dezembro gravado: ${linhas.length} dia(s) de ${Object.keys(dias).length} funcionário-dia(s); ${totalPendentes} dia(s) com pendência; ${totalCorrecoes} correção(ões) de tipo que a 0013 fez/aplicaria`,
    )
  },
  (app) => {
    // down: remove a tabela de relatório
    try {
      const col = app.findCollectionByNameOrId('ponto_auditoria_dez')
      app.delete(col)
    } catch (_) {}
  },
)
