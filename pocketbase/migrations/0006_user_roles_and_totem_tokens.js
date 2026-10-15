migrate(
  (app) => {
    // 1. Update users collection 'role' select field to allow ['master', 'intermediario', 'basico', 'admin', 'usuario']
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')
    const roleField = usersCol.fields.getByName('role')

    if (roleField) {
      // Modify values on existing SelectField
      roleField.values = ['master', 'intermediario', 'basico', 'admin', 'usuario']
      roleField.maxSelect = 1
      app.save(usersCol)
    } else {
      usersCol.fields.add(
        new SelectField({
          name: 'role',
          required: false,
          values: ['master', 'intermediario', 'basico', 'admin', 'usuario'],
          maxSelect: 1,
        }),
      )
      app.save(usersCol)
    }

    // 2. Add 'public_token' and 'token_ativo' to totems collection
    const totemsCol = app.findCollectionByNameOrId('totems')

    if (!totemsCol.fields.getByName('public_token')) {
      totemsCol.fields.add(
        new TextField({
          name: 'public_token',
          required: false,
        }),
      )
    }

    if (!totemsCol.fields.getByName('token_ativo')) {
      totemsCol.fields.add(
        new BoolField({
          name: 'token_ativo',
          required: false,
        }),
      )
    }

    app.save(totemsCol)

    // 3. Migrate andre_scafuracf@hotmail.com to 'master'
    app
      .db()
      .newQuery(
        `UPDATE users SET role = 'master' WHERE lower(email) = 'andre_scafuracf@hotmail.com'`,
      )
      .execute()

    // 4. Migrate any remaining 'admin' to 'master', and 'usuario' to 'basico' (or leave compatible)
    app.db().newQuery(`UPDATE users SET role = 'master' WHERE role = 'admin'`).execute()

    app
      .db()
      .newQuery(
        `UPDATE users SET role = 'basico' WHERE role = 'usuario' OR role IS NULL OR role = ''`,
      )
      .execute()

    // 5. Generate unique public_tokens for existing totems if empty
    const existingTotems = app.findRecordsByFilter('totems', '', 'created', 100, 0)
    for (let i = 0; i < existingTotems.length; i++) {
      const t = existingTotems[i]
      if (!t.getString('public_token')) {
        // Generate random string
        const randToken = 'totem_' + $security.randomString(24)
        t.set('public_token', randToken)
        t.set('token_ativo', true)
        app.save(t)
      }
    }
  },
  (app) => {
    try {
      const totemsCol = app.findCollectionByNameOrId('totems')
      if (totemsCol.fields.getByName('public_token')) {
        totemsCol.fields.removeByName('public_token')
      }
      if (totemsCol.fields.getByName('token_ativo')) {
        totemsCol.fields.removeByName('token_ativo')
      }
      app.save(totemsCol)
    } catch (_) {}
  },
)
