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

  const pontoCol = $app.findCollectionByNameOrId('ponto_logs')
  const record = new Record(pontoCol)

  const serverTime = new Date().toISOString().replace('T', ' ').slice(0, 19)

  record.set('funcionario_id', funcionarioId)
  record.set('data_hora_servidor', serverTime)
  record.set('data_hora_cliente', body.data_hora_cliente || serverTime)
  record.set('tipo_entrada', body.tipo_entrada === 'QR' ? 'QR' : 'Facial')
  record.set('dispositivo_origem', body.dispositivo_origem || 'web-terminal')
  record.set('geolocalizacao', body.geolocalizacao || '')
  record.set('sincronizado', true)
  if (localId) {
    record.set('local_id', localId)
  }

  $app.save(record)

  return e.json(200, {
    record: record,
    funcionario: {
      id: funcionario.id,
      nome: funcionario.getString('nome'),
      matricula: funcionario.getString('matricula'),
      cargo: funcionario.getString('cargo'),
    },
  })
})
