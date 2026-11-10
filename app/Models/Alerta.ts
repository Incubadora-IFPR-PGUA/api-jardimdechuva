import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, BelongsTo } from '@ioc:Adonis/Lucid/Orm'
import Sensor from './Sensor'
import Organizacao from './Organizacao'

/**
 * Alerta de uma organização: só os usuários dela o veem (o desenvolvedor vê todos).
 * O sensor é opcional — sem ele, o alerta vale para a organização inteira.
 */
export default class Alerta extends BaseModel {
  public static table = 'alertas'

  @column({ isPrimary: true })
  public idAlerta: number

  @column()
  public idOrganizacao: number | null

  @column()
  public idSensor: number | null

  @column()
  public mensagem: string | null

  @column()
  public nivel: string | null

  @column.dateTime({ autoCreate: true })
  public criadoEm: DateTime

  @belongsTo(() => Sensor, { foreignKey: 'idSensor' })
  public sensor: BelongsTo<typeof Sensor>

  @belongsTo(() => Organizacao, { foreignKey: 'idOrganizacao' })
  public organizacao: BelongsTo<typeof Organizacao>
}
