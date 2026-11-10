import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, BelongsTo } from '@ioc:Adonis/Lucid/Orm'
import Usuario from 'App/Models/Usuario'

export default class LogSistema extends BaseModel {
  public static table = 'logs_sistema'

  @column({ isPrimary: true, columnName: 'id_log' })
  public idLog: number

  @column({ columnName: 'id_usuario' })
  public idUsuario: number

  @column()
  public acao: string

  @column.dateTime({ autoCreate: true, columnName: 'data_hora' })
  public dataHora: DateTime

  @belongsTo(() => Usuario, { foreignKey: 'idUsuario' })
  public usuario: BelongsTo<typeof Usuario>
}