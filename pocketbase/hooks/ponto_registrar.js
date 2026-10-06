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

  // Determine current time in UTC for storage and determine local day in America/Sao_Paulo (UTC-3)
  const now = new Date()
  const serverTime = now.toISOString().replace('T', ' ').slice(0, 19)

  // America/Sao_Paulo is UTC-3 (standard time, offset = -3 hours = -180 minutes)
  // Shift timestamp by -3 hours to extract the local YYYY-MM-DD in Brasília time
  const BRASILIA_OFFSET_MS = -3 * 60 * 60 * 1000
  const localBrasiliaDate = new Date(now.getTime() + BRASILIA_OFFSET_MS)

  const bYear = localBrasiliaDate.getUTCFullYear()
  const bMonth = String(localBrasiliaDate.getUTCMonth() + 1).padStart(2, '0')
  const bDay = String(localBrasiliaDate.getUTCDate()).padStart(2, '0')

  // The local day starts at 00:00:00 Brasília time -> 03:00:00 UTC of the same date
  // The local day ends at 23:59:59 Brasília time -> 02:59:59 UTC of the next date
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
  record.set('dispositivo_origem', body.dispositivo_origem || 'web-totem-01')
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
