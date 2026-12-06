migrate(
  (app) => {
    const collection = new Collection({
      name: 'horas_extras_antigas',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.role = 'intermediario' || @request.auth.role = 'basico' || @request.auth.email = 'andre_scafuracf@hotmail.com' || @request.auth.funcionario_id = funcionario_id)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.role = 'intermediario' || @request.auth.role = 'basico' || @request.auth.email = 'andre_scafuracf@hotmail.com' || @request.auth.funcionario_id = funcionario_id)",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')",
      fields: [
        {
          name: 'funcionario_id',
          type: 'relation',
          required: true,
          collectionId: app.findCollectionByNameOrId('funcionarios').id,
          cascadeDelete: true,
          minSelect: 1,
          maxSelect: 1,
        },
        {
          name: 'periodo',
          type: 'text',
          required: true,
        },
        {
          name: 'saldo_minutos',
          type: 'number',
          onlyInt: true,
        },
        {
          name: 'registrado_por',
          type: 'text',
        },
        {
          name: 'observacao',
          type: 'text',
        },
        {
          name: 'created',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        },
        {
          name: 'updated',
          type: 'autodate',
          onCreate: true,
          onUpdate: true,
        },
      ],
    })

    collection.addIndex(
      'idx_horas_extras_antigas_func_periodo',
      true,
      'funcionario_id, periodo',
      '',
    )

    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('horas_extras_antigas')
    app.delete(collection)
  },
)
