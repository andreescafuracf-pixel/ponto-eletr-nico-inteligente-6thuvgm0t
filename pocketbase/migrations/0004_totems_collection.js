migrate(
  (app) => {
    // 1. Create collection 'totems' for identifying terminals/kiosks
    let totemsCol
    try {
      totemsCol = app.findCollectionByNameOrId('totems')
    } catch (_) {
      totemsCol = new Collection({
        name: 'totems',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          { name: 'nome', type: 'text', required: true },
          { name: 'identificador', type: 'text', required: true },
          { name: 'localizacao', type: 'text' },
          { name: 'ativo', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE UNIQUE INDEX idx_totems_identificador ON totems (identificador)'],
      })
      app.save(totemsCol)
    }

    // 2. Seed initial default totems if none exist
    const defaultTotems = [
      {
        nome: 'Totem Portaria Principal',
        identificador: 'web-totem-01',
        localizacao: 'Recepção / Entrada Principal',
        ativo: true,
      },
      {
        nome: 'Totem Refeitório',
        identificador: 'web-tablet-refeitorio',
        localizacao: 'Refeitório / Área de Descanso',
        ativo: true,
      },
      {
        nome: 'Totem Almoxarifado / TI',
        identificador: 'web-totem-ti',
        localizacao: 'Prédio de Operações & TI',
        ativo: true,
      },
    ]

    for (const t of defaultTotems) {
      try {
        app.findFirstRecordByData('totems', 'identificador', t.identificador)
      } catch (_) {
        const rec = new Record(totemsCol)
        rec.set('nome', t.nome)
        rec.set('identificador', t.identificador)
        rec.set('localizacao', t.localizacao)
        rec.set('ativo', t.ativo)
        app.save(rec)
      }
    }
  },
  (app) => {
    try {
      const totems = app.findCollectionByNameOrId('totems')
      app.delete(totems)
    } catch (_) {}
  },
)
