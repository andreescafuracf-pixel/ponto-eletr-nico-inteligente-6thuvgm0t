// Route hook: POST /backend/v1/admin/users
// Manage system users (create, list, reset password, update)
routerAdd('POST', '/backend/v1/admin/users', (e) => {
  const auth = e.auth
  if (!auth) {
    return e.json(401, { message: 'Acesso negado. Usuário não autenticado.' })
  }

  const info = e.requestInfo()
  const body = info.body || {}
  const action = body.action || 'list'

  if (action === 'list') {
    try {
      const records = $app.findRecordsByFilter('_pb_users_auth_', '', '-created', 100, 0)
      const list = []
      for (let i = 0; i < records.length; i++) {
        const r = records[i]
        list.push({
          id: r.id,
          email: r.getString('email'),
          name: r.getString('name'),
          role: r.getString('role') || 'usuario',
          verified: r.getBool('verified'),
          created: r.getString('created'),
          updated: r.getString('updated'),
        })
      }
      return e.json(200, { items: list })
    } catch (err) {
      return e.json(500, { message: 'Erro ao listar usuários: ' + String(err) })
    }
  }

  if (action === 'create') {
    const email = (body.email || '').trim().toLowerCase()
    const password = body.password || ''
    const name = (body.name || '').trim()

    if (!email) {
      return e.json(400, { message: 'E-mail é obrigatório.' })
    }
    if (!password || password.length < 8) {
      return e.json(400, { message: 'Senha deve ter no mínimo 8 caracteres.' })
    }

    try {
      $app.findAuthRecordByEmail('_pb_users_auth_', email)
      return e.json(400, { message: 'Já existe um usuário com este e-mail.' })
    } catch (_) {
      // safe to create
    }

    try {
      const usersCol = $app.findCollectionByNameOrId('_pb_users_auth_')
      const newRec = new Record(usersCol)
      const role = body.role === 'admin' ? 'admin' : 'usuario'

      newRec.setEmail(email)
      newRec.setPassword(password)
      newRec.setVerified(body.verified !== false)
      newRec.set('name', name || email.split('@')[0])
      newRec.set('role', role)
      $app.save(newRec)

      return e.json(200, {
        message: 'Usuário criado com sucesso.',
        user: {
          id: newRec.id,
          email: newRec.getString('email'),
          name: newRec.getString('name'),
          role: newRec.getString('role') || 'usuario',
          verified: newRec.getBool('verified'),
        },
      })
    } catch (createErr) {
      return e.json(500, { message: 'Falha ao criar usuário: ' + String(createErr) })
    }
  }

  if (action === 'reset_password') {
    const userId = body.user_id
    const newPassword = body.new_password

    if (!userId) {
      return e.json(400, { message: 'user_id é obrigatório.' })
    }
    if (!newPassword || newPassword.length < 8) {
      return e.json(400, { message: 'A nova senha deve ter no mínimo 8 caracteres.' })
    }

    try {
      const userRec = $app.findRecordById('_pb_users_auth_', userId)
      userRec.setPassword(newPassword)
      $app.save(userRec)
      return e.json(200, { message: 'Senha atualizada com sucesso.' })
    } catch (err) {
      return e.json(404, { message: 'Usuário não encontrado ou erro ao alterar senha.' })
    }
  }

  if (action === 'toggle_verified') {
    const userId = body.user_id
    if (!userId) {
      return e.json(400, { message: 'user_id é obrigatório.' })
    }

    try {
      const userRec = $app.findRecordById('_pb_users_auth_', userId)
      const currentVerified = userRec.getBool('verified')
      userRec.setVerified(!currentVerified)
      $app.save(userRec)
      return e.json(200, {
        message: 'Status do usuário atualizado.',
        verified: !currentVerified,
      })
    } catch (err) {
      return e.json(404, { message: 'Usuário não encontrado.' })
    }
  }

  return e.json(400, { message: 'Ação desconhecida.' })
})
