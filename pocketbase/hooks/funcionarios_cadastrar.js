// Route hook: POST /backend/v1/funcionarios/cadastrar
routerAdd('POST', '/backend/v1/funcionarios/cadastrar', (e) => {
  const info = e.requestInfo()
  const body = info.body || {}

  const nome = (body.nome || '').trim()
  const matricula = (body.matricula || '').trim()
  const qrCode = (body.qr_code || '').trim()

  if (!nome) {
    return e.json(400, { message: 'Nome é obrigatório.' })
  }
  if (!matricula) {
    return e.json(400, { message: 'Matrícula é obrigatória.' })
  }
  if (!qrCode) {
    return e.json(400, { message: 'Código QR é obrigatório.' })
  }

  // Check unique matricula
  try {
    $app.findFirstRecordByData('funcionarios', 'matricula', matricula)
    return e.json(400, { message: 'Já existe um funcionário com esta matrícula.' })
  } catch (_) {}

  // Check unique qr_code
  try {
    $app.findFirstRecordByData('funcionarios', 'qr_code', qrCode)
    return e.json(400, { message: 'Código QR já está em uso por outro funcionário.' })
  } catch (_) {}

  const funcsCol = $app.findCollectionByNameOrId('funcionarios')
  const record = new Record(funcsCol)

  record.set('nome', nome)
  record.set('matricula', matricula)
  record.set('cargo', body.cargo || '')
  record.set('setor', body.setor || 'Outros')
  if (body.email_corporativo) {
    record.set('email_corporativo', body.email_corporativo)
  }
  if (body.telefone) {
    record.set('telefone', body.telefone)
  }
  record.set('qr_code', qrCode)
  record.set('ativo', body.ativo !== false)

  // Handle embedding array (128 dims padded to 1536)
  let rawEmbedding = body.embedding
  if (Array.isArray(rawEmbedding)) {
    // Pad to 1536 if needed or store as is
    const padded = []
    for (let i = 0; i < 1536; i++) {
      if (i < rawEmbedding.length) {
        padded.push(Number(rawEmbedding[i]) || 0)
      } else {
        padded.push(0)
      }
    }
    record.set('embedding', padded)
  } else {
    record.set('embedding', [])
  }

  // Handle optional base64 photo data URL and save as file to record
  const fotoBase64 = body.foto_base64 || ''
  if (fotoBase64 && typeof fotoBase64 === 'string' && fotoBase64.startsWith('data:image/')) {
    try {
      const parts = fotoBase64.split(',')
      if (parts.length === 2) {
        const mimeMatch = parts[0].match(/:(.*?);/)
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg'
        let ext = 'jpg'
        if (mimeType.includes('png')) ext = 'png'
        else if (mimeType.includes('webp')) ext = 'webp'

        const fileName = 'foto_' + Date.now() + '.' + ext
        const fileObj = $filesystem.fileFromBase64(parts[1], fileName)
        record.set('foto_referencia', fileObj)
      }
    } catch (photoErr) {
      // Photo parsing failed, proceed saving without blocking employee creation
    }
  }

  $app.save(record)

  return e.json(200, {
    record: record,
    message: 'Funcionário cadastrado com sucesso.',
  })
})
