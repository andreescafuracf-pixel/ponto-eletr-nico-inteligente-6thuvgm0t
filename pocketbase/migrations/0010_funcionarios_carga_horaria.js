/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0010 — Campo `carga_horaria_semanal` na coleção `funcionarios`.
 *
 * Jornada contratual semanal do colaborador, em horas decimais (ex.: 44 = 44h).
 * Usada para calcular a carga esperada do mês no Espelho de Ponto:
 *   carga esperada = (carga semanal ÷ 5) × dias úteis do mês (seg–sex).
 * Vazio/0 = usar o padrão de 44h (jornada CLT comum).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios')
    if (!col.fields.getByName('carga_horaria_semanal')) {
      col.fields.add(
        new NumberField({
          name: 'carga_horaria_semanal',
          required: false,
          onlyInt: false,
          min: 0,
          max: 80,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios')
    const field = col.fields.getByName('carga_horaria_semanal')
    if (field) {
      col.fields.removeByName('carga_horaria_semanal')
      app.save(col)
    }
  },
)
