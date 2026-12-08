//
// ponto_registrar.js — hook server-side de registro de ponto
// Rotas: POST /backend/v1/ponto/registrar (totem/QR)
//        POST /backend/v1/totem/validate (validação de link público do totem)
//        POST /backend/v1/totem/login    (auto-login do terminal via totem_token)
//        POST /backend/v1/totem/manage   (regenerate / revoke / reactivate token do totem)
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
// PocketBase v0.23+ JSVM: usar e.requestInfo() no evento de request —
// $apis.requestInfo NÃO existe e lança TypeError (que um try/catch silencia
// transformando o resultado em valor vazio).
//
// IMPORTANTE (modelo de execução do JSVM): callbacks rodam em um pool de VM
// separado — declarações top-level (funções/constantes) NÃO são visíveis dentro
// dos callbacks. Toda a lógica vive DENTRO do corpo de cada callback; duplicar
// código inline entre callbacks é aceitável e é o padrão recomendado.
//

// ---------- POST /backend/v1/ponto/registrar ----------

routerAdd('POST', '/backend/v1/ponto/registrar', (e) => {
  // --- helpers de fuso (America/Sao_Paulo = UTC-3 sem horário de verão) ---
  const TZ_OFFSET_MS = -3 * 60 * 60 * 1000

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
    const parts = String(dateYMD).split('-').map(Number)
    const y = parts[0]
    const m = parts[1]
    const d = parts[2]
    const startUTC = new Date(Date.UTC(y, m - 1, d, 3, 0, 0)) // 00:00 BRT = 03:00 UTC
    const endUTC = new Date(Date.UTC(y, m - 1, d + 1, 3, 0, 0))
    const fmt = (dt) => dt.toISOString().replace('T', ' ').slice(0, 19)
    return { start: fmt(startUTC), end: fmt(endUTC) }
  }

  // Ordem canônica do ciclo do dia: entrada → pausa_inicio → pausa_fim → saida
  const CICLO = ['entrada', 'pausa_inicio', 'pausa_fim', 'saida']

  // Posiciona uma batida pelo relógio dentro do ciclo já registrado do dia.
  // Regra: escolhe a PRIMEIRA posição do ciclo cujo horário ainda não foi usado;
  // se nenhuma couber (dia com ciclo completo ou horário fora de ordem cronológica),
  // cai para 'entrada' (o ciclo recomeça).
  function inferirTipoPorRelogio(existing, newMinutes) {
    const batidas = []
    for (let i = 0; i < existing.length; i++) {
      const t = existing[i].getString('tipo') || 'entrada'
      if (CICLO.indexOf(t) === -1) continue
      batidas.push({
        tipo: t,
        minutes: brasiliaParts(existing[i].getString('data_hora_servidor')).minutes,
      })
    }

    for (let i = 0; i < CICLO.length; i++) {
      const tipo = CICLO[i]
      let usado = false
      for (let j = 0; j < batidas.length; j++) {
        if (batidas[j].tipo === tipo) {
          usado = true
          break
        }
      }
      if (usado) continue
      // o horário tem de vir depois de todas as batidas de posições anteriores
      let cabe = true
      for (let j = 0; j < batidas.length; j++) {
        if (CICLO.indexOf(batidas[j].tipo) < i && batidas[j].minutes > newMinutes) {
          cabe = false
          break
        }
      }
      if (cabe) return tipo
    }
    return 'entrada'
  }

  // Infere o tipo server-side pelo histórico REAL do dia (fuso de Brasília).
  // Batidas manuais (origem_registro = 'manual') entram no histórico normalmente —
  // o motor cronológico do espelho as posiciona.
  function inferirTipoServidor(app, funcionarioId, utcISO, fallbackCliente) {
    const parts = brasiliaParts(utcISO)
    const range = brasiliaDayRangeUTC(parts.date)
    let existing = []
    try {
      existing = app.findRecordsByFilter(
        'ponto_logs',
        `funcionario_id = "${funcionarioId}" && data_hora_servidor >= "${range.start}" && data_hora_servidor < "${range.end}"`,
        'data_hora_servidor',
        200,
        0,
      )
    } catch (err) {
      console.log(`[ponto_registrar] aviso: falha ao consultar histórico do dia: ${err}`)
      return fallbackCliente || 'entrada'
    }

    if (existing.length === 0) {
      // primeira batida do dia — ciclo começa na entrada
      return 'entrada'
    }

    const tipo = inferirTipoPorRelogio(existing, parts.minutes)
    console.log(
      `[ponto_registrar] ${funcionarioId} ${parts.date} ${parts.time} -> ${tipo} (cliente pediu ${fallbackCliente}, ${existing.length} batida(s) prévias)`,
    )
    return tipo
  }

  // --- handler ---
  const info = e.requestInfo()
  const body = info.body || {}

  const funcionarioId = String(body.funcionario_id || '')
  if (!funcionarioId) {
    return e.json(400, { message: 'funcionario_id é obrigatório' })
  }

  // Autenticação: token JWT do totem (usuário role=totem) OU totem_token público do dispositivo
  const authRecord = e.auth
  const bodyToken = String(body.totem_token || '')
  if (!authRecord && !bodyToken) {
    return e.json(401, { message: 'Não autenticado' })
  }
  let tokenValido = !!authRecord
  if (!tokenValido && bodyToken) {
    try {
      const totemUser = $app.findFirstRecordByFilter(
        'users',
        `totem_token = "${bodyToken}" && role = "totem"`,
      )
      tokenValido = !!totemUser
    } catch (_) {
      tokenValido = false
    }
  }
  if (!tokenValido) {
    return e.json(401, { message: 'Token de totem inválido ou revogado' })
  }

  const tipoEntrada = String(body.tipo_entrada || 'QR')
  const origemRegistro = String(body.origem_registro || 'auto') === 'manual' ? 'manual' : 'auto'
  const app = $app
  const nowISO = new Date().toISOString()
  const dataHoraServidor = nowISO.replace('T', ' ').slice(0, 23) + 'Z'

  // tipo explícito do cliente só vale para lançamento MANUAL (painel admin);
  // batida automática de totem é SEMPRE posicionada pelo servidor
  let tipo
  if (origemRegistro === 'manual') {
    const t = String(body.tipo || 'entrada')
    tipo = CICLO.indexOf(t) !== -1 ? t : 'entrada'
  } else {
    tipo = inferirTipoServidor(app, funcionarioId, nowISO, String(body.tipo || 'entrada'))
  }

  // ---- anti-duplicata (2 min) por funcionário ----
  let duplicate = false
  try {
    const twoMinAgo = new Date(Date.now() - 2 * 60 * 1000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ')
    const dupes = app.findRecordsByFilter(
      'ponto_logs',
      `funcionario_id = "${funcionarioId}" && data_hora_servidor >= "${twoMinAgo}"`,
      'data_hora_servidor',
      1,
      0,
    )
    duplicate = dupes.length > 0
  } catch (err) {
    console.log(`[ponto_registrar] aviso anti-duplicata: ${err}`)
  }

  if (duplicate && origemRegistro === 'auto') {
    return e.json(200, { ok: true, duplicate: true })
  }

  const collection = app.findCollectionByNameOrId('ponto_logs')
  const record = new Record(collection)
  record.set('funcionario_id', funcionarioId)
  record.set('data_hora_servidor', dataHoraServidor)
  record.set('data_hora_cliente', String(body.data_hora_cliente || dataHoraServidor))
  record.set('tipo', tipo)
  record.set('tipo_entrada', tipoEntrada)
  record.set('geolocalizacao', String(body.geolocalizacao || ''))
  record.set('dispositivo_origem', String(body.dispositivo_origem || 'totem'))
  record.set('sincronizado', true)
  record.set('local_id', String(body.local_id || `srv-${$security.randomString(10)}`))
  record.set('origem_registro', origemRegistro)
  if (body.justificativa) record.set('justificativa', String(body.justificativa))
  if (body.registrado_por) record.set('registrado_por', String(body.registrado_por))
  app.save(record)

  let funcionarioNome = String(body.funcionario_nome || '')
  if (!funcionarioNome) {
    try {
      const f = app.findRecordById('funcionarios', funcionarioId)
      funcionarioNome = f.getString('nome')
    } catch (_) {}
  }

  return e.json(200, {
    ok: true,
    duplicate: false,
    tipo: tipo,
    record: {
      id: record.id,
      funcionario_id: funcionarioId,
      funcionario_nome: funcionarioNome,
      matricula: String(body.matricula || ''),
      data_hora_servidor: dataHoraServidor,
      tipo: tipo,
      tipo_entrada: tipoEntrada,
      dispositivo_origem: String(body.dispositivo_origem || 'totem'),
    },
  })
})

// ---------- POST /backend/v1/totem/validate (link público do totem) ----------

routerAdd('POST', '/backend/v1/totem/validate', (e) => {
  const info = e.requestInfo()
  const body = info.body || {}
  const token = String(body.token || '').trim()
  const app = $app

  if (!token) {
    return e.json(400, { valid: false, message: 'Nenhum código de terminal fornecido.' })
  }

  // 1) link de DISPOSITIVO (totems.public_token)
  try {
    const totem = app.findFirstRecordByFilter('totems', `public_token = "${token}"`)
    if (totem && totem.getBool('ativo') && totem.getBool('token_ativo')) {
      const funcionarios = app.findRecordsByFilter('funcionarios', 'ativo = true', 'nome', 1000, 0)
      const logs = app.findRecordsByFilter(
        'ponto_logs',
        'data_hora_servidor >= "' +
          new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ') +
          '"',
        '-data_hora_servidor',
        5,
        0,
      )
      const logsList = []
      for (let i = 0; i < logs.length; i++) {
        const l = logs[i]
        logsList.push({
          id: l.id,
          funcionario_id: l.getString('funcionario_id'),
          data_hora_servidor: l.getString('data_hora_servidor'),
          tipo: l.getString('tipo'),
          tipo_entrada: l.getString('tipo_entrada'),
          dispositivo_origem: l.getString('dispositivo_origem'),
        })
      }
      const funcionariosList = []
      for (let i = 0; i < funcionarios.length; i++) {
        const f = funcionarios[i]
        funcionariosList.push({
          id: f.id,
          nome: f.getString('nome'),
          matricula: f.getString('matricula'),
          cargo: f.getString('cargo'),
          qr_code: f.getString('qr_code'),
          ativo: f.getBool('ativo'),
        })
      }
      return e.json(200, {
        valid: true,
        totem: {
          id: totem.id,
          nome: totem.getString('nome'),
          identificador: totem.getString('identificador'),
          localizacao: totem.getString('localizacao'),
        },
        funcionarios: funcionariosList,
        recentLogs: logsList,
      })
    }
  } catch (_) {
    // segue para tentar token de usuário
  }

  // 2) link de USUÁRIO totem (users.totem_token) — é tratado pelo /totem/login
  try {
    const userRec = app.findFirstRecordByFilter(
      'users',
      `totem_token = "${token}" && role = "totem"`,
    )
    if (userRec) {
      return e.json(200, {
        valid: false,
        message:
          'Este é um link de auto-login de usuário. Use a tela de login para entrar automaticamente.',
        is_user_link: true,
      })
    }
  } catch (_) {}

  return e.json(200, { valid: false, message: 'Este link de totem é inválido ou foi revogado.' })
})

// ---------- POST /backend/v1/totem/login (auto-login do terminal) ----------

routerAdd('POST', '/backend/v1/totem/login', (e) => {
  const info = e.requestInfo()
  const body = info.body || {}
  const token = String(body.token || '').trim()
  const app = $app

  if (!token) {
    return e.json(400, { message: 'Token é obrigatório.' })
  }

  let userRec = null
  try {
    userRec = app.findFirstRecordByFilter('users', `totem_token = "${token}" && role = "totem"`)
  } catch (_) {
    userRec = null
  }

  if (!userRec) {
    return e.json(404, { message: 'Link de totem inválido, inativo ou revogado.' })
  }

  const authMethod = userRec.getBool('verified') === false ? 'none' : undefined
  if (authMethod === 'none') {
    return e.json(403, { message: 'Conta do totem não verificada.' })
  }

  const duration = 60 * 60 * 24 * 365 // 1 ano
  const tokenJWT = userRec.newAuthToken()
  return e.json(200, {
    token: tokenJWT,
    record: {
      id: userRec.id,
      email: userRec.getString('email'),
      name: userRec.getString('name'),
      role: userRec.getString('role'),
      funcionario_id: userRec.getString('funcionario_id') || '',
    },
    totem: {
      identificador: userRec.getString('name') || 'totem',
      nome: userRec.getString('name') || 'Totem',
    },
    duration: duration,
  })
})

// ---------- POST /backend/v1/totem/manage (regenerate / revoke / reactivate) ----------

routerAdd('POST', '/backend/v1/totem/manage', (e) => {
  const auth = e.auth
  if (!auth) {
    return e.json(401, { message: 'Acesso negado. Usuário não autenticado.' })
  }
  const callerRole = auth.getString('role') || 'basico'
  if (callerRole !== 'master' && callerRole !== 'admin' && callerRole !== 'intermediario') {
    return e.json(403, { message: 'Sem permissão para gerenciar terminais.' })
  }

  const info = e.requestInfo()
  const body = info.body || {}
  const action = String(body.action || '')
  const totemId = String(body.totem_id || '')
  const app = $app

  if (!totemId) {
    return e.json(400, { message: 'totem_id é obrigatório.' })
  }

  let totem = null
  try {
    totem = app.findRecordById('totems', totemId)
  } catch (_) {
    return e.json(404, { message: 'Terminal não encontrado.' })
  }

  if (action === 'regenerate') {
    totem.set('public_token', 'tot_' + $security.randomString(32))
    totem.set('token_ativo', true)
    totem.set('ativo', true)
    app.save(totem)
    return e.json(200, {
      message: 'Link do terminal regenerado com sucesso.',
      public_token: totem.getString('public_token'),
    })
  }

  if (action === 'revoke') {
    totem.set('token_ativo', false)
    app.save(totem)
    return e.json(200, { message: 'Link do terminal revogado.' })
  }

  if (action === 'reactivate') {
    totem.set('token_ativo', true)
    totem.set('ativo', true)
    app.save(totem)
    return e.json(200, { message: 'Terminal reativado.' })
  }

  return e.json(400, { message: 'Ação desconhecida.' })
})
