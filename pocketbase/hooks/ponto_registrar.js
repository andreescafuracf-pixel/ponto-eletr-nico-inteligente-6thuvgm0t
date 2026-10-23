// Route hook: POST /backend/v1/ponto/registrar
routerAdd('POST', '/backend/v1/ponto/registrar', (e) => {
  const info = e.requestInfo()
  const body = info.body || {}

  const funcionarioId = body.funcionario_id
  if (!funcionarioId) {
    return e.json(400, { message: 'funcionario_id é obrigatório.' })
  }

  // Token de Totem público: se enviado totem_token, validar
  const totemToken = (body.totem_token || '').trim()
  let verifiedTotem = null
  if (totemToken) {
    try {
      verifiedTotem = $app.findFirstRecordByData('totems', 'public_token', totemToken)
      if (!verifiedTotem.getBool('token_ativo') || !verifiedTotem.getBool('ativo')) {
        return e.json(403, { message: 'Este link de totem foi revogado ou está inativo.' })
      }
    } catch (_) {
      return e.json(403, { message: 'Token de totem público inválido.' })
    }
  }

  // Deduplication check by local_id
  const localId = body.local_id || ''
  if (localId) {
    try {
      const existing = $app.findFirstRecordByData('ponto_logs', 'local_id', localId)
      return e.json(200, {
        record: existing,
        deduped: true,
      })
    } catch (_) {
      // not found, proceed
    }
  }

  // Validate employee exists
  let funcionario
  try {
    funcionario = $app.findRecordById('funcionarios', funcionarioId)
  } catch (_) {
    return e.json(404, { message: 'Funcionário não encontrado.' })
  }

  if (!funcionario.getBool('ativo')) {
    return e.json(400, { message: 'Funcionário está inativo.' })
  }

  // Determine current time in UTC for storage and determine local day in America/Sao_Paulo (UTC-3)
  const now = new Date()
  const serverTime = now.toISOString().replace('T', ' ').slice(0, 19)

  // America/Sao_Paulo is UTC-3 (standard time, offset = -3 hours = -180 minutes)
  const BRASILIA_OFFSET_MS = -3 * 60 * 60 * 1000
  const localBrasiliaDate = new Date(now.getTime() + BRASILIA_OFFSET_MS)

  const bYear = localBrasiliaDate.getUTCFullYear()
  const bMonth = String(localBrasiliaDate.getUTCMonth() + 1).padStart(2, '0')
  const bDay = String(localBrasiliaDate.getUTCDate()).padStart(2, '0')

  const startDayUtcMs = Date.UTC(
    bYear,
    localBrasiliaDate.getUTCMonth(),
    localBrasiliaDate.getUTCDate(),
    3,
    0,
    0,
  )
  const endDayUtcMs = startDayUtcMs + 24 * 60 * 60 * 1000 - 1000

  const startDayUtcStr = new Date(startDayUtcMs).toISOString().replace('T', ' ').slice(0, 19)
  const endDayUtcStr = new Date(endDayUtcMs).toISOString().replace('T', ' ').slice(0, 19)

  // Query today's logs (local Brasília day) for this employee sorted descending by time
  let todayLogs = []
  try {
    todayLogs = $app.findRecordsByFilter(
      'ponto_logs',
      'funcionario_id = {:fId} && data_hora_servidor >= {:startDay} && data_hora_servidor <= {:endDay}',
      '-data_hora_servidor',
      20,
      0,
      {
        fId: funcionarioId,
        startDay: startDayUtcStr,
        endDay: endDayUtcStr,
      },
    )
  } catch (queryErr) {
    todayLogs = []
  }

  // Safeguard: Check if latest batida was within 2 minutes (120,000 ms)
  if (todayLogs.length > 0 && !body.ignore_duplicate_check) {
    const lastLog = todayLogs[0]
    const lastTimeStr = lastLog.getString('data_hora_servidor')
    if (lastTimeStr) {
      const lastTs = new Date(lastTimeStr.replace(' ', 'T') + 'Z').getTime()
      const currentTs = now.getTime()
      const diffMs = Math.abs(currentTs - lastTs)
      if (diffMs < 120000) {
        return e.json(409, {
          message: 'Batida já registrada há pouco. Aguarde 2 minutos.',
          duplicate: true,
          lastRecord: lastLog,
        })
      }
    }
  }

  // Infer sequence type if not provided explicitly
  let inferredTipo = 'entrada'
  if (body.tipo && ['entrada', 'saida', 'pausa_inicio', 'pausa_fim'].indexOf(body.tipo) !== -1) {
    inferredTipo = body.tipo
  } else if (todayLogs.length > 0) {
    const lastTipo = todayLogs[0].getString('tipo')
    if (lastTipo === 'entrada') {
      inferredTipo = 'pausa_inicio'
    } else if (lastTipo === 'pausa_inicio') {
      inferredTipo = 'pausa_fim'
    } else if (lastTipo === 'pausa_fim') {
      inferredTipo = 'saida'
    } else if (lastTipo === 'saida') {
      inferredTipo = 'entrada'
    } else {
      inferredTipo = 'entrada'
    }
  }

  const pontoCol = $app.findCollectionByNameOrId('ponto_logs')
  const record = new Record(pontoCol)

  record.set('funcionario_id', funcionarioId)
  record.set('data_hora_servidor', serverTime)
  record.set('data_hora_cliente', body.data_hora_cliente || serverTime)
  let tipoEntradaVal = 'Facial'
  if (body.tipo_entrada === 'QR') {
    tipoEntradaVal = 'QR'
  } else if (body.tipo_entrada === 'Manual') {
    tipoEntradaVal = 'Manual'
  }
  record.set('tipo_entrada', tipoEntradaVal)

  // Dispositivo de origem: se validado por totem token, usa o identificador do totem
  let devOrigem = body.dispositivo_origem || 'web-totem-01'
  if (verifiedTotem) {
    devOrigem = verifiedTotem.getString('identificador') || devOrigem
  }
  record.set('dispositivo_origem', devOrigem)
  record.set('geolocalizacao', body.geolocalizacao || '')
  record.set('sincronizado', true)
  if (localId) {
    record.set('local_id', localId)
  }

  record.set('tipo', inferredTipo)
  record.set('origem_registro', body.origem_registro || 'auto')
  if (body.justificativa) {
    record.set('justificativa', body.justificativa)
  }
  if (body.registrado_por) {
    record.set('registrado_por', body.registrado_por)
  } else if (verifiedTotem) {
    record.set('registrado_por', 'totem:' + verifiedTotem.getString('identificador'))
  }

  $app.save(record)

  return e.json(200, {
    record: record,
    tipo: inferredTipo,
    funcionario: {
      id: funcionario.id,
      nome: funcionario.getString('nome'),
      matricula: funcionario.getString('matricula'),
      cargo: funcionario.getString('cargo'),
    },
  })
})

// Route hook: POST /backend/v1/totem/validate
// Valida um token de totem público e retorna dados do totem e funcionários ativos para reconhecimento
routerAdd('POST', '/backend/v1/totem/validate', (e) => {
  const info = e.requestInfo()
  const body = info.body || {}
  const token = (body.token || '').trim()

  if (!token) {
    return e.json(400, { valid: false, message: 'Token é obrigatório.' })
  }

  try {
    const totem = $app.findFirstRecordByData('totems', 'public_token', token)
    const tokenAtivo = totem.getBool('token_ativo')
    const totemAtivo = totem.getBool('ativo')

    if (!tokenAtivo || !totemAtivo) {
      return e.json(403, {
        valid: false,
        message: 'Este link de totem foi revogado ou o terminal está desativado.',
      })
    }

    // Carregar lista de funcionários ativos para matching facial / QR no totem
    const funcs = $app.findRecordsByFilter('funcionarios', 'ativo = true', 'nome', 500, 0)
    const funcsList = []
    for (let i = 0; i < funcs.length; i++) {
      const f = funcs[i]
      let embeddingArr = []
      try {
        const rawEmb = f.getString('embedding')
        if (rawEmb) {
          embeddingArr = JSON.parse(rawEmb)
        }
      } catch (_) {
        embeddingArr = []
      }

      funcsList.push({
        id: f.id,
        nome: f.getString('nome'),
        matricula: f.getString('matricula'),
        cargo: f.getString('cargo'),
        setor: f.getString('setor'),
        email_corporativo: f.getString('email_corporativo'),
        telefone: f.getString('telefone'),
        foto_referencia: f.getString('foto_referencia'),
        embedding: embeddingArr,
        qr_code: f.getString('qr_code'),
        ativo: f.getBool('ativo'),
      })
    }

    // Carregar as últimas 5 batidas deste totem
    const totemIdStr = totem.getString('identificador')
    let recentLogs = []
    try {
      const logs = $app.findRecordsByFilter(
        'ponto_logs',
        'dispositivo_origem = {:dev}',
        '-data_hora_servidor',
        5,
        0,
        { dev: totemIdStr },
      )
      for (let j = 0; j < logs.length; j++) {
        const l = logs[j]
        let funcName = ''
        try {
          const fn = $app.findRecordById('funcionarios', l.getString('funcionario_id'))
          funcName = fn.getString('nome')
        } catch (_) {}

        recentLogs.push({
          id: l.id,
          funcionario_id: l.getString('funcionario_id'),
          data_hora_servidor: l.getString('data_hora_servidor'),
          tipo: l.getString('tipo'),
          tipo_entrada: l.getString('tipo_entrada'),
          dispositivo_origem: l.getString('dispositivo_origem'),
          expand: {
            funcionario_id: {
              nome: funcName,
            },
          },
        })
      }
    } catch (_) {}

    return e.json(200, {
      valid: true,
      totem: {
        id: totem.id,
        nome: totem.getString('nome'),
        identificador: totem.getString('identificador'),
        localizacao: totem.getString('localizacao'),
        ativo: totemAtivo,
      },
      funcionarios: funcsList,
      recentLogs: recentLogs,
    })
  } catch (err) {
    return e.json(404, { valid: false, message: 'Link de totem não encontrado ou inválido.' })
  }
})

// Route hook: POST /backend/v1/totem/login
// Realiza o auto-login seguro com base no totem_token do usuário totem.
// Retorna o token JWT de autenticação do PocketBase e o registro do usuário para hidratar o pb.authStore.
routerAdd('POST', '/backend/v1/totem/login', (e) => {
  const info = e.requestInfo()
  const body = info.body || {}
  const rawToken = (body.token || '').trim()

  if (!rawToken) {
    return e.json(400, { message: 'Token de totem é obrigatório.' })
  }

  // 1. Tentar encontrar usuário com role 'totem' que possua esse totem_token
  let totemUser = null
  try {
    totemUser = $app.findFirstRecordByData('users', 'totem_token', rawToken)
  } catch (_) {
    totemUser = null
  }

  // 2. Se não encontrou diretamente pelo totem_token de users, verificar se o token é de um totem físico da coleção 'totems'
  let matchedDevice = null
  if (!totemUser) {
    try {
      matchedDevice = $app.findFirstRecordByData('totems', 'public_token', rawToken)
    } catch (_) {
      matchedDevice = null
    }

    if (matchedDevice) {
      if (!matchedDevice.getBool('token_ativo') || !matchedDevice.getBool('ativo')) {
        return e.json(403, {
          message: 'Este link de totem foi revogado ou o terminal está inativo no sistema.',
        })
      }

      // Buscar usuário 'totem' dedicado para este dispositivo ou criar/usar existente
      const deviceIdentifier = matchedDevice.getString('identificador') || matchedDevice.id
      const deviceEmail =
        'totem_' +
        deviceIdentifier.toLowerCase().replace(/[^a-z0-9]/g, '_') +
        '@pontointel.internal'

      try {
        totemUser = $app.findAuthRecordByEmail('_pb_users_auth_', deviceEmail)
      } catch (_) {
        // Tentar qualquer outro usuário ativo com perfil 'totem'
        const existingTotemUsers = $app.findRecordsByFilter(
          '_pb_users_auth_',
          "role = 'totem' && verified = true",
          'created',
          1,
          0,
        )
        if (existingTotemUsers.length > 0) {
          totemUser = existingTotemUsers[0]
        } else {
          // Criar usuário com perfil 'totem' para habilitar o modo quiosque seguro do terminal
          try {
            const usersCol = $app.findCollectionByNameOrId('_pb_users_auth_')
            const newTotemUser = new Record(usersCol)
            newTotemUser.setEmail(deviceEmail)
            newTotemUser.setPassword('Totem@' + $security.randomString(16))
            newTotemUser.setVerified(true)
            newTotemUser.set('name', matchedDevice.getString('nome') || 'Terminal Totem')
            newTotemUser.set('role', 'totem')
            newTotemUser.set('totem_token', rawToken)
            $app.save(newTotemUser)
            totemUser = newTotemUser
          } catch (createTotemErr) {
            console.error('Erro ao provisionar usuário totem:', createTotemErr)
          }
        }
      }
    }
  }

  if (!totemUser) {
    return e.json(404, { message: 'Link de acesso do totem inválido ou revogado.' })
  }

  // Validação de segurança: garantir que o usuário é do perfil 'totem' e está verificado/ativo
  const userRole = totemUser.getString('role')
  if (userRole !== 'totem') {
    return e.json(403, { message: 'Este link não pertence a um terminal Totem.' })
  }

  if (!totemUser.getBool('verified')) {
    return e.json(403, {
      message: 'O terminal Totem vinculado a este link foi desativado pelo administrador.',
    })
  }

  // Se o token fornecido era de um device e esse device estiver inativo, bloquear
  if (matchedDevice && (!matchedDevice.getBool('token_ativo') || !matchedDevice.getBool('ativo'))) {
    return e.json(403, {
      message: 'O terminal Totem vinculado a este link foi desativado ou seu link foi revogado.',
    })
  }

  // Gerar o JWT de autenticação oficial do PocketBase para esse usuário
  const authToken = totemUser.newAuthToken()

  return e.json(200, {
    token: authToken,
    record: {
      id: totemUser.id,
      email: totemUser.getString('email'),
      name: totemUser.getString('name'),
      role: totemUser.getString('role'),
      funcionario_id: totemUser.getString('funcionario_id') || '',
      verified: totemUser.getBool('verified'),
      created: totemUser.getString('created'),
      updated: totemUser.getString('updated'),
    },
    totem: matchedDevice
      ? {
          id: matchedDevice.id,
          nome: matchedDevice.getString('nome'),
          identificador: matchedDevice.getString('identificador'),
        }
      : null,
  })
})

// Route hook: POST /backend/v1/totem/manage
// Gerar novo token ou revogar token (exclusivo para master)
routerAdd('POST', '/backend/v1/totem/manage', (e) => {
  const auth = e.auth
  if (!auth) {
    return e.json(401, { message: 'Acesso negado. Usuário não autenticado.' })
  }

  const callerEmail = (auth.getString('email') || '').toLowerCase()
  const callerRole = auth.getString('role') || 'basico'
  const isMaster =
    callerRole === 'master' ||
    callerRole === 'admin' ||
    callerEmail === 'andre_scafuracf@hotmail.com'

  if (!isMaster) {
    return e.json(403, { message: 'Apenas usuários Master podem gerenciar tokens de totem.' })
  }

  const info = e.requestInfo()
  const body = info.body || {}
  const action = body.action || 'regenerate'
  const totemId = body.totem_id

  if (!totemId) {
    return e.json(400, { message: 'totem_id é obrigatório.' })
  }

  try {
    const totemRec = $app.findRecordById('totems', totemId)

    if (action === 'regenerate') {
      const newToken = 'totem_' + $security.randomString(24)
      totemRec.set('public_token', newToken)
      totemRec.set('token_ativo', true)
      $app.save(totemRec)
      return e.json(200, {
        message: 'Link do totem gerado com sucesso.',
        token: newToken,
        token_ativo: true,
      })
    }

    if (action === 'revoke') {
      totemRec.set('token_ativo', false)
      $app.save(totemRec)
      return e.json(200, {
        message: 'Link do totem revogado.',
        token_ativo: false,
      })
    }

    if (action === 'reactivate') {
      totemRec.set('token_ativo', true)
      $app.save(totemRec)
      return e.json(200, {
        message: 'Link do totem reativado.',
        token_ativo: true,
      })
    }

    return e.json(400, { message: 'Ação desconhecida.' })
  } catch (err) {
    return e.json(404, { message: 'Totem não encontrado: ' + String(err) })
  }
})
