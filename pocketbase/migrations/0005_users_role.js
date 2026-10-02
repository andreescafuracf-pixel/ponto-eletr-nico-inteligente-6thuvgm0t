migrate(
  (app) => {
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    // 1. Add 'role' select field to users: 'admin' | 'usuario', default 'usuario'
    if (!usersCol.fields.getByName('role')) {
      usersCol.fields.add(
        new SelectField({
          name: 'role',
          required: false,
          values: ['admin', 'usuario'],
          maxSelect: 1,
        }),
      )
      app.save(usersCol)
    }

    // 2. Set default role 'usuario' for any user without role
    app
      .db()
      .newQuery(`
      UPDATE users
      SET role = 'usuario'
      WHERE role IS NULL OR role = ''
    `)
      .execute()

    // 3. Guarantee andre_scafuracf@hotmail.com is 'admin'
    app
      .db()
      .newQuery(`
      UPDATE users
      SET role = 'admin'
      WHERE email = 'andre_scafuracf@hotmail.com'
    `)
      .execute()
  },
  (app) => {
    try {
      const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')
      if (usersCol.fields.getByName('role')) {
        usersCol.fields.removeByName('role')
        app.save(usersCol)
      }
    } catch (_) {}
  },
)
