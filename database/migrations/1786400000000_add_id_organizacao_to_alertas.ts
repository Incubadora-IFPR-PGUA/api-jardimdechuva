import BaseSchema from '@ioc:Adonis/Lucid/Schema'

/**
 * Alerta passa a pertencer a uma organização: só os usuários dela o veem.
 * - id_organizacao: obrigatório na API (a coluna fica nullable só para não quebrar alertas antigos sem sensor);
 * - id_sensor: opcional (alerta lançado para a organização inteira, sem sensor);
 * - alertas existentes recebem a organização do sensor (sensor -> dispositivo -> jardim).
 */
export default class AddIdOrganizacaoToAlertas extends BaseSchema {
  protected tableName = 'alertas'

  public async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.integer('id_organizacao').unsigned().nullable().after('id_alerta')
      table.foreign('id_organizacao', 'alertas_id_organizacao_foreign')
        .references('id_organizacao').inTable('organizacoes').onDelete('CASCADE')
      table.index(['id_organizacao'], 'alertas_id_organizacao_index')
      table.integer('id_sensor').unsigned().nullable().alter()
    })

    this.defer(async (db) => {
      await db.rawQuery(`
        UPDATE alertas a
        INNER JOIN sensores s ON s.id_sensor = a.id_sensor
        INNER JOIN dispositivos d ON d.id_dispositivo = s.id_dispositivo
        INNER JOIN jardins j ON j.id_jardim = d.id_jardim
        SET a.id_organizacao = j.id_organizacao
        WHERE a.id_organizacao IS NULL
      `)
    })
  }

  public async down() {
    // Alertas sem sensor não cabem no formato antigo (id_sensor NOT NULL)
    this.defer(async (db) => {
      await db.from(this.tableName).whereNull('id_sensor').delete()
    })

    this.schema.alterTable(this.tableName, (table) => {
      table.dropForeign(['id_organizacao'], 'alertas_id_organizacao_foreign')
      table.dropIndex(['id_organizacao'], 'alertas_id_organizacao_index')
      table.dropColumn('id_organizacao')
      table.integer('id_sensor').unsigned().notNullable().alter()
    })
  }
}
