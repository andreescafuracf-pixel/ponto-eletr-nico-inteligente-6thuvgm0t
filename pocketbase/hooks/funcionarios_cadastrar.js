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

        // Decode base64 to byte array in pure JS (safe in PocketBase JSVM / goja)
        const b64Data = parts[1].replace(/[\r\n\s]/g, '')
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='
        const byteArray = new Uint8Array(Math.ceil(b64Data.length * 0.75))
        let byteIndex = 0
        let charIndex = 0

        while (charIndex < b64Data.length) {
          const c1 = b64Data.charAt(charIndex++)
          const c2 = b64Data.charAt(charIndex++)
          const c3 = b64Data.charAt(charIndex++)
          const c4 = b64Data.charAt(charIndex++)

          const enc1 = chars.indexOf(c1)
          const enc2 = chars.indexOf(c2)
          const enc3 = chars.indexOf(c3)
          const enc4 = chars.indexOf(c4)

          if (enc1 === -1 || enc2 === -1) break

          const bits24 =
            (enc1 << 18) |
            (enc2 << 12) |
            ((enc3 === -1 || enc3 === 64 ? 0 : enc3) << 6) |
            (enc4 === -1 || enc4 === 64 ? 0 : enc4)

          byteArray[byteIndex++] = (bits24 >> 16) & 0xff

          if (enc3 !== -1 && enc3 !== 64) {
            byteArray[byteIndex++] = (bits24 >> 8) & 0xff
            if (enc4 !== -1 && enc4 !== 64) {
              byteArray[byteIndex++] = bits24 & 0xff
            }
          }
        }

        const finalBytes = byteArray.subarray(0, byteIndex)
        if (finalBytes.length > 0) {
          const fileObj = $filesystem.fileFromBytes(finalBytes, fileName)
          record.set('foto_referencia', fileObj)
        }
      }
    } catch (photoErr) {
      // Photo parsing failed, proceed saving without blocking employee creation
      console.warn('Erro ao processar foto_base64:', photoErr)
    }
  }

  $app.save(record)

  return e.json(200, {
    record: record,
    message: 'Funcionário cadastrado com sucesso.',
  })
})
