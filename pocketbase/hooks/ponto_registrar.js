//
// ponto_registrar.js — hook server-side de registro de ponto (POST /api/esp/... )
//
// Causa raiz corrigida (piloto 08/12/2026): o totem enviava sempre `tipo: 'entrada'`
// (inferência client-side sobre `recentLogs` do próprio totem, com no máximo 5 itens —
// quase sempre vazia). O espelho só exibe a primeira batida de cada tipo do dia, então
// a batida existia no banco mas nunca aparecia no espelho.
//
// Agora o SERVIDOR é quem decide o tipo de uma batida automática (totem/QR/PIN):
// consulta o histórico REAL do funcionário do dia (fuso de Brasília) e posiciona a
// batida pelo relógio do dia, ignorando o tipo enviado pelo cliente.
//

const TZ_OFFSET_MS = -3 * 60 * 60 * 1000 // America/Sao_Paulo (sem horário de verão)

function brasiliaParts(utcISO) {
  const d = new Date(utcISO)
  const shifted = new Date(d.getTime() + TZ_OFFSET_MS)
  const y = shifted.getUTCFullYear()
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const day = String(shifted.getUTCDate()).padStart(2, '0')
  const hh = String(shifted.getUTCHours()).padStart(2, '0')
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0')
  return {
    date: `${y}-${m}-${day}`,
    time: `${hh}:${mm}`,
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  }
}

function brasiliaDayRangeUTC(dateYMD) {
  const [y, m, d] = dateYMD.split('-').map(Number)
  const startUTC = new Date(Date.UTC(y, m - 1, d, 3, 0, 0)) // 00:00 BRT = 03:00 UTC
  const endUTC = new Date(Date.UTC(y, m - 1, d + 1, 3, 0, 0))
  const fmt = (dt) => dt.toISOString().replace('T', ' ').slice(0, 19)
  return { start: fmt(startUTC), end: fmt(endUTC) }
}

// Ordem canônica do ciclo + rótulos
const CICLO = ['entrada', 'pausa_inicio', 'pausa_fim', 'saida']

// Posiciona uma batida pelo relógio dentro do ciclo já registrado do dia.
// Regra: escolhe a PRIMEIRA posição do ciclo cujo horário ainda não foi usado;
// se nenhuma couber (dia com ciclo completo ou horário fora de ordem cronológica),
// cai para o próximo tipo após a última batida do dia (o ciclo recomeça).
function inferirTipoPorRelogio(existing, newMinutes) {
  const batidas = existing
    .map((l) => ({
      tipo: l.getString('tipo') || 'entrada',
      minutes: brasiliaParts(l.getString('data_hora_servidor')).minutes,
    }))
    .filter((b) => CICLO.indexOf(b.tipo) !== -1)

  // 1) primeira posição ainda não usada cujo horário vem depois das batidas anteriores
  for (let i = 0; i < CICLO.length; i++) {
    const tipo = CICLO[i]
    const usado = batidas.some((b) => b.tipo === tipo)
    if (usado) continue
    const anteriores = batidas.filter((b) => CICLO.indexOf(b.tipo) < i)
    if (anteriores.every((b) => newMinutes >= b.minutes)) {
      return tipo
      // continue searching if this slot is free but its time is earlier
    }
    // se o horário não cabe aqui, tenta a próxima posição (dia pode ter pulado pausa)
  }
  // 2) nenhum slot livre coube: recomeça o ciclo (nova entrada)
  return 'entrada'
}

function inferirTipoServidor(app, funcionarioId, utcISO, fallbackCliente) {
  const { date, minutes } = brasiliaParts(utcISO)
  const range = brasiliaDayRangeUTC(date)
  let existing = []
  try {
    existing = app.findRecordsByFilter(
      'ponto_logs',
      `funcionario_id = "${funcionarioId}" && data_hora_servidor >= "${range.start}" && data_hora_servidor < "${range.end}"`,
      'data_hora_servidor',
      200,
      0,
    )
  } catch (e) {
    console.log(`[ponto_registrar] aviso: falha ao consultar histórico do dia: ${e}`)
  }

  const autoCount = existing.length
  if (autoCount === 0) {
    // primeira batida do dia — ciclo começa na entrada
    return 'entrada'
  }

  const tipo = inferirTipoPorRelogio(existing, minutes)
  console.log(
    `[ponto_registrar] ${funcionarioId} ${date} ${brasiliaParts(utcISO).time} -> ${tipo} (cliente pediu ${fallbackCliente}, ${autoCount} batida(s) prévias)`,
  )
  return tipo
}

routerAdd(
  'POST',
  '/esp/ponto/registrar',
  (e) => {
    const info = $apis.requestInfo(e)
    const body = info.body || {}

    const funcionarioId = String(body.funcionario_id || '')
    if (!funcionarioId) {
      throw new BadRequestError('funcionario_id é obrigatório')
    }
    const tipoEntrada = String(body.tipo_entrada || 'QR')
    const nowISO = new Date().toISOString()
    const nowDateTime = new Date()

    // Horários (servidor é a fonte da verdade; data_hora_cliente é informativo)
    const dataHoraServidor = nowDateTime.format('2006-01-02 15:04:05.000Z')

    // ---- anti-duplicata (2 min) — como já existia ----
    const dupRange = brasiliaDayRangeUTC(brasiliaParts(nowISO).date)
    const twoMinAgo = new Date(Date.now() - 2 * 60 * 1000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19)
    let duplicate = false
    try {
      const dupes = app.findRecordsByFilter(
        'ponto_logs',
        `funcionario_id = "${funcionarioId}" && data_hora_servidor >= "${twoMinAgo}"`,
        'data_hora_servidor',
        1,
        0,
        // filtro por token do totem quando presente
        { ...{} },
      )
      duplicate = dupes.length > 0
    } catch (err) {
      console.log(`[poddup] ${err}`)
    }

    if (duplicate) {
      return e.json(http.StatusOK, { ok: true, duplicate: true })
    }
    const tipo = inferirTipoServidor(app, funcionarioId, nowISO, String(body.tipo || 'entrada'))

    const record = new Record(app.findCollectionByNameOrId('ponto_logs'))
    record.set('funcionario_id', funcionarioId)
    record.set('data_hora_servidor', dataHoraServidor)
    record.set('data_h1ora_cliente', dataHoraServidor)
    record.set('tipo', tipo)
    record.set('tipo_entrada', tipoEntrada)
    record.set('geolocalizacao', String(body.geolocalizacao || ''))
    record.set('dispositivo_origem', String(body.dispositivo_origem || 'totem'))
    record.set('sincronizado', true)
    record.set('local_id', String(body.local_id || `srv-${$security.randomString(10)}`))
    record.set('origem_registro', 'auto')
    app.save(record)

    const saved = app.findFirstRecordByFilter('ponto_logs', `id = "${record.id}"`)

    const matricula = String(body.matricula || '')
    let funcionarioNome = String(body.funcionario_nome || '')
    if (!funcionarioNome) {
      try {
        const f = app.findRecordById('funcionarios', funcionarioId)
        funcionarioNome = f.getString('nome')
      } catch (_) {}
    }

    e.json(http.StatusOK, {
      ok: true,
      duplicate: false,
      tipo,
      record: {
        id: saved.id,
        funcionario_id: saved.getString('funcionario_id'),
        funcionario_nome: funcionarioNome,
        matricula: matricula,
        data_hora_servidor: saved.getString('data_hora_servidor'),
        tipo: tipo,
        tipo_entrada: tipoEntrada,
        dispositivo_origem: saved.getString('dispositivo_origem'),
      },
    })
  },
  $apis.requireAuth(),
  // middleware id (memo) slot
)
