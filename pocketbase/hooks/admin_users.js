// Route hook: POST /backend/v1/admin/users
// Manage system users (create, list, reset password, update role, update status, link employee)
routerAdd('POST', '/backend/v1/admin/users', (e) => {
  const auth = e.auth
  if (!auth) {
    return e.json(401, { message: 'Acesso negado. Usuário não autenticado.' })
  }

  const callerEmail = (auth.getString('email') || '').toLowerCase()
  const callerRole = auth.getString('role') || 'basico'
  const isCallerMaster =
    callerRole === 'master' ||
    callerRole === 'admin' ||
    callerEmail === 'andre_scafuracf@hotmail.com'

  const info = e.requestInfo()
  const body = info.body || {}
  const action = body.action || 'list'

  // Apenas master pode listar e gerenciar permissões de usuários
  if (!isCallerMaster) {
    return e.json(403, {
      message:
        'Apenas usuários com perfil Master têm acesso ao gerenciamento de usuários e permissões.',
    })
  }

  if (action === 'list') {
    try {
      const records = $app.findRecordsByFilter('_pb_users_auth_', '', '-created', 200, 0)
      const list = []
      for (let i = 0; i < records.length; i++) {
        const r = records[i]
        let role = r.getString('role') || 'basico'
        // Normalização de legados
        if (
          role === 'admin' ||
          r.getString('email').toLowerCase() === 'andre_scafuracf@hotmail.com'
        ) {
          role = 'master'
        } else if (role === 'usuario') {
          role = 'basico'
        }
        list.push({
          id: r.id,
          email: r.getString('email'),
          name: r.getString('name'),
          role: role,
          funcionario_id: r.getString('funcionario_id') || '',
          totem_token: r.getString('totem_token') || '',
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
    let chosenRole = body.role || 'basico'
    const funcionarioId = body.funcionario_id || ''

    if (
      ['master', 'intermediario', 'basico', 'totem', 'admin', 'usuario'].indexOf(chosenRole) === -1
    ) {
      chosenRole = 'basico'
    }
    if (chosenRole === 'admin') chosenRole = 'master'
    if (chosenRole === 'usuario') chosenRole = 'basico'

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

      newRec.setEmail(email)
      newRec.setPassword(password)
      newRec.setVerified(body.verified !== false)
      newRec.set('name', name || email.split('@')[0])
      newRec.set('role', chosenRole)
      if (funcionarioId) {
        newRec.set('funcionario_id', funcionarioId)
      }
      // Se for perfil totem, gerar totem_token automaticamente
      if (chosenRole === 'totem') {
        newRec.set('totem_token', 'totem_' + $security.randomString(32))
      }
      $app.save(newRec)

      return e.json(200, {
        message: 'Usuário criado com sucesso.',
        user: {
          id: newRec.id,
          email: newRec.getString('email'),
          name: newRec.getString('name'),
          role: newRec.getString('role') || 'basico',
          funcionario_id: newRec.getString('funcionario_id') || '',
          verified: newRec.getBool('verified'),
        },
      })
    } catch (createErr) {
      return e.json(500, { message: 'Falha ao criar usuário: ' + String(createErr) })
    }
  }

  // Alterar Perfil (Promover / Rebaixar) - somente Master pode alterar, e nunca pode rebaixar a si mesmo
  if (action === 'update_role') {
    const targetUserId = body.user_id
    let newRole = body.role

    if (!targetUserId) {
      return e.json(400, { message: 'user_id é obrigatório.' })
    }

    if (['master', 'intermediario', 'basico', 'totem'].indexOf(newRole) === -1) {
      return e.json(400, {
        message: 'Perfil inválido. Deve ser master, intermediario, basico ou totem.',
      })
    }

    // Regra crítica: usuário não pode alterar/rebaixar a si mesmo para não perder acesso
    if (targetUserId === auth.id) {
      return e.json(400, {
        message: 'Você não pode alterar o seu próprio perfil para evitar perda de acesso.',
      })
    }

    try {
      const userRec = $app.findRecordById('_pb_users_auth_', targetUserId)

      // Se for o andre_scafuracf@hotmail.com, proteger contra rebaixamento acidental
      if (
        userRec.getString('email').toLowerCase() === 'andre_scafuracf@hotmail.com' &&
        newRole !== 'master'
      ) {
        return e.json(400, {
          message: 'O usuário mestre principal do sistema não pode ser rebaixado.',
        })
      }

      userRec.set('role', newRole)
      // Se virou totem e não tinha totem_token, gerar
      if (newRole === 'totem' && !userRec.getString('totem_token')) {
        userRec.set('totem_token', 'totem_' + $security.randomString(32))
      }
      $app.save(userRec)

      return e.json(200, {
        message: 'Perfil atualizado com sucesso.',
        user: {
          id: userRec.id,
          email: userRec.getString('email'),
          name: userRec.getString('name'),
          role: newRole,
          funcionario_id: userRec.getString('funcionario_id') || '',
        },
      })
    } catch (err) {
      return e.json(404, {
        message: 'Usuário não encontrado ou erro ao atualizar perfil: ' + String(err),
      })
    }
  }

  // Vincular funcionário cadastrado ao usuário (usado para perfil Básico ver seu próprio espelho)
  if (action === 'link_funcionario') {
    const userId = body.user_id
    const funcionarioId = body.funcionario_id || ''

    if (!userId) {
      return e.json(400, { message: 'user_id é obrigatório.' })
    }

    try {
      const userRec = $app.findRecordById('_pb_users_auth_', userId)
      userRec.set('funcionario_id', funcionarioId)
      $app.save(userRec)
      return e.json(200, {
        message: 'Vínculo de funcionário atualizado com sucesso.',
        funcionario_id: funcionarioId,
      })
    } catch (err) {
      return e.json(404, { message: 'Usuário não encontrado.' })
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

  // Regenerar token persistente de usuário totem
  if (action === 'regenerate_totem_token') {
    const userId = body.user_id
    if (!userId) {
      return e.json(400, { message: 'user_id é obrigatório.' })
    }

    try {
      const userRec = $app.findRecordById('_pb_users_auth_', userId)
      const uRole = userRec.getString('role')
      if (uRole !== 'totem') {
        return e.json(400, {
          message: 'Apenas usuários com perfil Totem possuem token de auto-login.',
        })
      }

      const newToken = 'totem_' + $security.randomString(32)
      userRec.set('totem_token', newToken)
      $app.save(userRec)

      return e.json(200, {
        message: 'Link do totem regenerado com sucesso.',
        totem_token: newToken,
      })
    } catch (err) {
      return e.json(404, { message: 'Usuário não encontrado: ' + String(err) })
    }
  }

  // Revogar token persistente de usuário totem
  if (action === 'revoke_totem_token') {
    const userId = body.user_id
    if (!userId) {
      return e.json(400, { message: 'user_id é obrigatório.' })
    }

    try {
      const userRec = $app.findRecordById('_pb_users_auth_', userId)
      userRec.set('totem_token', '')
      $app.save(userRec)

      return e.json(200, {
        message: 'Link de auto-login do totem revogado.',
        totem_token: '',
      })
    } catch (err) {
      return e.json(404, { message: 'Usuário não encontrado: ' + String(err) })
    }
  }

  if (action === 'toggle_verified') {
    const userId = body.user_id
    if (!userId) {
      return e.json(400, { message: 'user_id é obrigatório.' })
    }

    if (userId === auth.id) {
      return e.json(400, { message: 'Você não pode desativar a sua própria conta.' })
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
