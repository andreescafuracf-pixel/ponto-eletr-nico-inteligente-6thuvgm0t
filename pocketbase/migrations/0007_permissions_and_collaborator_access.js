migrate(
  (app) => {
    // 1. Atualizar SelectField 'role' na coleção 'users' para incluir 'totem'
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')
    const roleField = usersCol.fields.getByName('role')
    const rolesList = ['master', 'intermediario', 'basico', 'totem', 'admin', 'usuario']

    if (roleField) {
      roleField.values = rolesList
      roleField.maxSelect = 1
    } else {
      usersCol.fields.add(
        new SelectField({
          name: 'role',
          required: false,
          values: rolesList,
          maxSelect: 1,
        }),
      )
    }

    // 2. Adicionar relation field 'funcionario_id' em 'users' (caso não exista)
    // Permite vincular um colaborador a um usuário para o "Meu Ponto"
    const funcsCol = app.findCollectionByNameOrId('funcionarios')
    if (!usersCol.fields.getByName('funcionario_id')) {
      usersCol.fields.add(
        new RelationField({
          name: 'funcionario_id',
          required: false,
          collectionId: funcsCol.id,
          maxSelect: 1,
          cascadeDelete: false,
        }),
      )
    }

    // Permitir que usuários autenticados possam ler dados básicos dos outros usuários
    // ou manter regra apropriada: usuários autenticados podem ver id, name, email, role, funcionario_id
    // Regra de update: usuário só pode atualizar o próprio registro sem alterar role
    usersCol.listRule = "@request.auth.id != ''"
    usersCol.viewRule = "@request.auth.id != ''"
    usersCol.updateRule =
      "@request.auth.id != '' && id = @request.auth.id && @request.body.role:changed = false"

    app.save(usersCol)

    // 3. Atualizar regras da coleção 'funcionarios'
    // - list/view: qualquer usuário autenticado ou acesso ao totem
    // - create: apenas master ou intermediario
    // - update: apenas master ou intermediario
    // - delete: apenas master
    funcsCol.listRule = "@request.auth.id != ''"
    funcsCol.viewRule = "@request.auth.id != ''"
    funcsCol.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.role = 'intermediario' || @request.auth.email = 'andre_scafuracf@hotmail.com')"
    funcsCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.role = 'intermediario' || @request.auth.email = 'andre_scafuracf@hotmail.com')"
    funcsCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')"
    app.save(funcsCol)

    // 4. Atualizar regras da coleção 'ponto_logs'
    // - list/view:
    //   * se master, admin, intermediario ou totem: pode listar tudo
    //   * se basico: só pode ler os registros onde funcionario_id = @request.auth.funcionario_id
    //     ou se o email do funcionário bate com o do usuário
    // - create: usuário autenticado ou totem (através do hook ponto/registrar que roda como superuser,
    //   ou se criado direto: master/admin apenas para lançamentos manuais)
    // - update/delete: apenas master/admin
    const pontoCol = app.findCollectionByNameOrId('ponto_logs')
    pontoCol.listRule =
      "@request.auth.id != '' && (" +
      "@request.auth.role = 'master' || " +
      "@request.auth.role = 'admin' || " +
      "@request.auth.role = 'intermediario' || " +
      "@request.auth.role = 'totem' || " +
      "@request.auth.email = 'andre_scafuracf@hotmail.com' || " +
      "(@request.auth.role = 'basico' && (@request.auth.funcionario_id = '' || funcionario_id = @request.auth.funcionario_id))" +
      ')'
    pontoCol.viewRule =
      "@request.auth.id != '' && (" +
      "@request.auth.role = 'master' || " +
      "@request.auth.role = 'admin' || " +
      "@request.auth.role = 'intermediario' || " +
      "@request.auth.role = 'totem' || " +
      "@request.auth.email = 'andre_scafuracf@hotmail.com' || " +
      "(@request.auth.role = 'basico' && (@request.auth.funcionario_id = '' || funcionario_id = @request.auth.funcionario_id))" +
      ')'
    pontoCol.createRule = "@request.auth.id != ''"
    pontoCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')"
    pontoCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')"
    app.save(pontoCol)

    // 5. Garantir que andre_scafuracf@hotmail.com permaneça 'master'
    app
      .db()
      .newQuery(
        `UPDATE users SET role = 'master' WHERE lower(email) = 'andre_scafuracf@hotmail.com'`,
      )
      .execute()
  },
  (app) => {
    // Down migration
    try {
      const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')
      if (usersCol.fields.getByName('funcionario_id')) {
        usersCol.fields.removeByName('funcionario_id')
        app.save(usersCol)
      }
    } catch (_) {}
  },
)
