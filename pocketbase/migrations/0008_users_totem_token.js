migrate(
  (app) => {
    // 1. Adicionar campo 'totem_token' na coleção users (_pb_users_auth_)
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    if (!usersCol.fields.getByName('totem_token')) {
      usersCol.fields.add(
        new TextField({
          name: 'totem_token',
          required: false,
        }),
      )
      app.save(usersCol)
    }

    // 2. Adicionar índice único para busca rápida de totem_token
    try {
      usersCol.addIndex('idx_users_totem_token', false, 'totem_token', '')
      app.save(usersCol)
    } catch (_) {
      // índice já pode existir
    }

    // 3. Gerar totem_token para usuários com role 'totem' que já existirem
    try {
      const totemUsers = app.findRecordsByFilter('users', "role = 'totem'", 'created', 100, 0)
      for (let i = 0; i < totemUsers.length; i++) {
        const u = totemUsers[i]
        if (!u.getString('totem_token')) {
          const randToken = 'totem_' + $security.randomString(32)
          u.set('totem_token', randToken)
          app.save(u)
        }
      }
    } catch (_) {}
  },
  (app) => {
    try {
      const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')
      if (usersCol.fields.getByName('totem_token')) {
        usersCol.fields.removeByName('totem_token')
      }
      try {
        usersCol.removeIndex('idx_users_totem_token')
      } catch (_) {}
      app.save(usersCol)
    } catch (_) {}
  },
)
