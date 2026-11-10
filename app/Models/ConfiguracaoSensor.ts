import { BaseModel, column, belongsTo, BelongsTo } from '@ioc:Adonis/Lucid/Orm'
import Sensor from './Sensor'

export default class ConfiguracaoSensor extends BaseModel {
  public static table = 'configuracoes_sensores'

  @column({ isPrimary: true, columnName: 'id_sensor' })
  public idSensor: number

  @column({ columnName: 'intervalo_leitura' })
  public intervaloLeitura: number | null

  @column({ columnName: 'valor_min' })
  public valorMin: number | null

  @column({ columnName: 'valor_max' })
  public valorMax: number | null

  @column({ columnName: 'alerta_ativo' })
  public alertaAtivo: boolean

  @belongsTo(() => Sensor, { foreignKey: 'idSensor' })
  public sensor: BelongsTo<typeof Sensor>
}