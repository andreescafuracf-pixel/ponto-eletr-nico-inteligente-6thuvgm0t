/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0011 — coleção `feriados`: dias marcados como FERIADO pelo admin
 * no Espelho de Ponto.
 *
 * Um feriado marcado:
 *  - NÃO conta como falta na folha (mesmo sem batidas);
 *  - NÃO entra na contagem de dias úteis do mês (reduz a carga esperada);
 *  - Aparece com destaque visual "Feriado" na folha e no espelho em lote.
 *
 * `data` é "YYYY-MM-DD" (dia inteiro, por data — independe de colaborador:
 * feriado é da empresa). `justificativa` é opcional e auditável.
 */
migrate(
  (app) => {
    const collection = new Collection({
      name: 'feriados',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.role = 'master' || @request.auth.role = 'admin' || @request.auth.email = 'andre_scafuracf@hotmail.com')",
      fields: [
        {
          name: 'data',
          type: 'text',
          required: true,
          presentable: true,
          min: 10,
          max: 10,
        },
        {
          name: 'justificativa',
          type: 'text',
          required: false,
          max: 500,
        },
        {
          name: 'registrado_por',
          type: 'text',
          required: false,
          max: 255,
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

    // Índice único por data: um dia só pode ser feriado uma vez.
    collection.addIndex('idx_feriados_data_unico', true, 'data')

    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('feriados')
    app.delete(collection)
  },
)
