//
// 0012 — Re-etiquetagem cronológica idempotente das batidas AUTO legadas
//
// Causa raiz (piloto 08/12/2026): até a v0.0.35 o totem inferia o tipo da batida
// NO CLIENTE sobre uma lista `recentLogs` de no máximo 5 itens do próprio totem —
// quase sempre vazia — então praticamente toda batida automática era gravada como
// 'entrada'. A Thais e a Juliana bateram ponto no totem e a batida EXISTIA no banco,
// mas o espelho de ponto posiciona as batidas pelos TIPOS do ciclo do dia
// (entrada → pausa_inicio → pausa_fim → saida), então uma segunda e uma terceira
// 'entrada' do mesmo dia simplesmente não apareciam — "não subiu no espelho".
//
// Esta migração corrige o HISTÓRICO: para cada funcionário × dia civil de Brasília,
// reordena as batidas AUTO pelo relógio e regrava o campo `tipo` pela posição no
// ciclo. Batidas MANUAIS mantêm o tipo gravado pelo admin (justificativa preservada).
// Idempotente: rodar duas vezes não muda nada (a segunda passada calcula o mesmo
// tipo pela posição cronológica).
//
migrate(
  (app) => {
    const TZ_OFFSET_MS = -3 * 60 * 60 * 1000
    const CICLO = ['entrada', 'pausa_inicio', 'pausa_fim', 'saida']

    const brasiliaParts = (utcISO) => {
      const shifted = new Date(new Date(utcISO).getTime() + TZ_OFFSET_MS)
      const y = shifted.getUTCFullYear()
      const m = String(shifted.getUTCMonth() + 1).padStart(2, '0')
      const day = String(shifted.getUTCDate()).padStart(2, '0')
      const hh = String(shifted.getUTCHours()).padStart(2, '0')
      const mm = String(shifted.getUTCMinutes()).padStart(2, '0')
      return {
        date: `${y}-${m}-${day}`,
        minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
      }
    }

    const brasiliaDayStartUTC = (dateYMD) => {
      const [y, m, d] = String(dateYMD).split('-').map(Number)
      return new Date(Date.UTC(y, m - 1, d, 3, 0, 0)) // 00:00 BRT = 03:00 UTC
    }

    // Posiciona a lista do dia pelo relógio: cada batida recebe o tipo da PRIMEIRA
    // posição do ciclo livre cujo horário não conflita com as posições anteriores.
    function tiposCronologicosDoDia(batidas) {
      const ordenadas = batidas.slice().sort((a, b) => a.minutes - b.minutes)
      const usados = {}
      const resultado = {}
      for (let i = 0; i < ordenadas.length; i++) {
        const batida = ordenadas[i]
        let escolhido = null
        for (let p = 0; p < CICLO.length; p++) {
          const tipo = CICLO[p]
          if (usados[tipo]) continue
          let cabe = true
          for (let j = 0; j < i; j++) {
            const anterior = ordenadas[j]
            if (CICLO.indexOf(anterior.tipoAtual) < p && anterior.minutes > batida.minutes) {
              cabe = false
              break
            }
          }
          if (cabe) {
            escolhido = tipo
            break
          }
        }
        if (!escolhido) escolhido = 'saida' // dia com ciclo cheio: excedente fecha o dia
        usados[escolhido] = true
        resultado[batida.id] = escolhido
      }
      return resultado
    }

    // 1) dias distintos (civil de Brasília) que têm batidas auto
    const logs = app.findRecordsByFilter('ponto_logs', 'origem_registro = "auto"', '', 10000, 0)
    const dias = {}
    for (let i = 0; i < logs.length; i++) {
      const parts = brasiliaParts(logs[i].getString('data_hora_servidor'))
      const key = logs[i].getString('funcionario_id') + '|' + parts.date
      if (!dias[key]) dias[key] = []
      dias[key].push({
        id: logs[i].id,
        minutes: parts.minutes,
        tipoAtual: logs[i].getString('tipo'),
      })
    }

    let regravados = 0
    for (const key in dias) {
      const batidas = dias[key]
      if (batidas.length === 0) continue

      const tipoPorId = tiposCronologicosDoDia(batidas)

      // carrega os registros do dia de uma vez (range UTC do dia civil de Brasília)
      const funcionarioId = key.split('|')[0]
      const dateYMD = key.split('|')[1]
      const startUTC = brasiliaDayStartUTC(dateYMD)
      const endUTC = new Date(startUTC.getTime() + 24 * 3600 * 1000)
      const fmt = (dt) => dt.toISOString().replace('T', ' ').slice(0, 19)
      let doDia = []
      try {
        doDia = app.findRecordsByFilter(
          'ponto_logs',
          `funcionario_id = "${funcionarioId}" && data_hora_servidor >= "${fmt(startUTC)}" && data_hora_servidor < "${fmt(endUTC)}"`,
          'data_hora_servidor',
          500,
          0,
        )
      } catch (err) {
        console.log(`[0012] aviso: falha ao recarregar dia ${key}: ${err}`)
        continue
      }

      for (let i = 0; i < doDia.length; i++) {
        const rec = doDia[i]
        if (rec.getString('origem_registro') !== 'auto') continue
        const novoTipo = tipoPorId[rec.id]
        if (!novoTipo || novoTipo === rec.getString('tipo')) continue
        rec.set('tipo', novoTipo)
        app.save(rec)
        regravados++
      }
    }

    console.log(`[0012] relabel cronológico concluído: ${regravados} batida(s) regravada(s)`)
  },
  (app) => {
    // down: no-op — o tipo antigo era produto de uma inferência client-side defeituosa
  },
)
