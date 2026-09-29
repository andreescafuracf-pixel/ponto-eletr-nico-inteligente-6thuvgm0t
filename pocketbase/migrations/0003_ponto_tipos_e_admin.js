migrate(
  (app) => {
    const pontoCol = app.findCollectionByNameOrId('ponto_logs')

    // 1. Add 'tipo' field: select (entrada, saida, pausa_inicio, pausa_fim)
    if (!pontoCol.fields.getByName('tipo')) {
      pontoCol.fields.add(
        new SelectField({
          name: 'tipo',
          required: false,
          values: ['entrada', 'saida', 'pausa_inicio', 'pausa_fim'],
          maxSelect: 1,
        }),
      )
    }

    // 2. Add 'origem_registro': select (auto, manual)
    if (!pontoCol.fields.getByName('origem_registro')) {
      pontoCol.fields.add(
        new SelectField({
          name: 'origem_registro',
          required: false,
          values: ['auto', 'manual'],
          maxSelect: 1,
        }),
      )
    }

    // 3. Add 'justificativa': text
    if (!pontoCol.fields.getByName('justificativa')) {
      pontoCol.fields.add(
        new TextField({
          name: 'justificativa',
          required: false,
        }),
      )
    }

    // 4. Add 'registrado_por': text (admin email or user identifier)
    if (!pontoCol.fields.getByName('registrado_por')) {
      pontoCol.fields.add(
        new TextField({
          name: 'registrado_por',
          required: false,
        }),
      )
    }

    // 5. Expand tipo_entrada to also allow 'Manual'
    const tipoEntradaField = pontoCol.fields.getByName('tipo_entrada')
    if (tipoEntradaField) {
      tipoEntradaField.values = ['Facial', 'QR', 'Manual']
    }

    // Ensure access rules allow authenticated users to create/update/delete manual records
    pontoCol.listRule = "@request.auth.id != ''"
    pontoCol.viewRule = "@request.auth.id != ''"
    pontoCol.createRule = "@request.auth.id != ''"
    pontoCol.updateRule = "@request.auth.id != ''"
    pontoCol.deleteRule = "@request.auth.id != ''"

    app.save(pontoCol)

    // Populate existing records with origem_registro = 'auto' and a default 'tipo' based on hour if null
    app
      .db()
      .newQuery(`
      UPDATE ponto_logs
      SET origem_registro = 'auto'
      WHERE origem_registro IS NULL OR origem_registro = ''
    `)
      .execute()

    app
      .db()
      .newQuery(`
      UPDATE ponto_logs
      SET tipo = 'entrada'
      WHERE tipo IS NULL OR tipo = ''
    `)
      .execute()
  },
  (app) => {
    try {
      const pontoCol = app.findCollectionByNameOrId('ponto_logs')
      if (pontoCol.fields.getByName('tipo')) {
        pontoCol.fields.removeByName('tipo')
      }
      if (pontoCol.fields.getByName('origem_registro')) {
        pontoCol.fields.removeByName('origem_registro')
      }
      if (pontoCol.fields.getByName('justificativa')) {
        pontoCol.fields.removeByName('justificativa')
      }
      if (pontoCol.fields.getByName('registrado_por')) {
        pontoCol.fields.removeByName('registrado_por')
      }
      app.save(pontoCol)
    } catch (_) {}
  },
)
