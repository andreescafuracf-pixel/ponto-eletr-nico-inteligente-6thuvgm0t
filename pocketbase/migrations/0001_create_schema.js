migrate(
  (app) => {
    // 1. Create collection 'funcionarios'
    const funcionarios = new Collection({
      name: 'funcionarios',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'nome', type: 'text', required: true },
        { name: 'matricula', type: 'text', required: true },
        { name: 'cargo', type: 'text' },
        {
          name: 'setor',
          type: 'select',
          values: [
            'Administração',
            'Recursos Humanos',
            'TI',
            'Operações',
            'Vendas',
            'Logística',
            'Outros',
          ],
          maxSelect: 1,
        },
        { name: 'email_corporativo', type: 'email' },
        { name: 'telefone', type: 'text' },
        {
          name: 'foto_referencia',
          type: 'file',
          maxSelect: 1,
          maxSize: 5242880,
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        },
        {
          name: 'embedding',
          type: 'json',
        },
        { name: 'qr_code', type: 'text', required: true },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_funcionarios_matricula ON funcionarios (matricula)',
        'CREATE UNIQUE INDEX idx_funcionarios_qr_code ON funcionarios (qr_code)',
      ],
    })
    app.save(funcionarios)

    // 2. Create collection 'ponto_logs'
    const funcionariosCol = app.findCollectionByNameOrId('funcionarios')
    const pontoLogs = new Collection({
      name: 'ponto_logs',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'funcionario_id',
          type: 'relation',
          required: true,
          collectionId: funcionariosCol.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'data_hora_servidor', type: 'date', required: true },
        { name: 'data_hora_cliente', type: 'date' },
        {
          name: 'tipo_entrada',
          type: 'select',
          values: ['Facial', 'QR'],
          maxSelect: 1,
          required: true,
        },
        { name: 'dispositivo_origem', type: 'text', required: true },
        { name: 'geolocalizacao', type: 'text' },
        { name: 'sincronizado', type: 'bool' },
        { name: 'local_id', type: 'text' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_ponto_logs_funcionario ON ponto_logs (funcionario_id)',
        'CREATE INDEX idx_ponto_logs_data_hora ON ponto_logs (data_hora_servidor)',
        'CREATE INDEX idx_ponto_logs_tipo ON ponto_logs (tipo_entrada)',
        "CREATE UNIQUE INDEX idx_ponto_logs_local_id ON ponto_logs (local_id) WHERE local_id IS NOT NULL AND local_id != ''",
      ],
    })
    app.save(pontoLogs)
  },
  (app) => {
    try {
      const pontoLogs = app.findCollectionByNameOrId('ponto_logs')
      app.delete(pontoLogs)
    } catch (_) {}
    try {
      const funcionarios = app.findCollectionByNameOrId('funcionarios')
      app.delete(funcionarios)
    } catch (_) {}
  },
)
