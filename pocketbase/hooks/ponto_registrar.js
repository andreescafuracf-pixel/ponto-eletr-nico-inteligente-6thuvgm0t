// Route hook: POST /backend/v1/ponto/registrar
routerAdd('POST', '/backend/v1/ponto/registrar', (e) => {
  const info = e.requestInfo()
  const body = info.body || {}

  const funcionarioId = body.funcionario_id
  if (!funcionarioId) {
    return e.json(400, { message: 'funcionario_id é obrigatório.' })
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

  // Determine current day start and end in UTC/ISO
  const now = new Date()
  const serverTime = now.toISOString().replace('T', ' ').slice(0, 19)

  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  const todayPrefix = year + '-' + month + '-' + day

  // Query today's logs for this employee sorted descending by time to check 2-min duplicate rule and sequence
  let todayLogs = []
  try {
    todayLogs = $app.findRecordsByFilter(
      'ponto_logs',
      'funcionario_id = {:fId} && data_hora_servidor >= {:startDay}',
      '-data_hora_servidor',
      10,
      0,
      {
        fId: funcionarioId,
        startDay: todayPrefix + ' 00:00:00',
      },
    )
  } catch (queryErr) {
    // fallback or empty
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

  // Infer sequence type if not provided explicitly:
  // sequence: no batidas today -> entrada;
  // last was entrada -> pausa_inicio;
  // last was pausa_inicio -> pausa_fim;
  // last was pausa_fim -> saida;
  // last was saida -> entrada (new cycle).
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
  record.set('dispositivo_origem', body.dispositivo_origem || 'web-terminal')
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
