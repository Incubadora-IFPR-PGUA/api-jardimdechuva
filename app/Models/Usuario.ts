import { DateTime } from 'luxon'
import { BaseModel, column, manyToMany, ManyToMany } from '@ioc:Adonis/Lucid/Orm'
import Organizacao from 'App/Models/Organizacao'
import Cargo from 'App/Models/Cargo'

export default class Usuario extends BaseModel {
  public static table = 'usuarios'

  @column({ isPrimary: true, columnName: 'id_usuario' })
  public idUsuario: number

  @column()
  public nome: string

  @column()
  public email: string

  @column({ serializeAs: null })
  public senha: string

  @column()
  public ativo: boolean

  @column({ columnName: 'avatar_url' })
  public avatarUrl: string | null

  @column.dateTime({ autoCreate: true, columnName: 'created_at' })
  public createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, columnName: 'updated_at' })
  public updatedAt: DateTime

  @column.dateTime({ columnName: 'deleted_at' })
  public deletedAt: DateTime | null

  // Relação N:N com Organizações trazendo o cargo da tabela pivô
  @manyToMany(() => Organizacao, {
    pivotTable: 'usuario_organizacoes',
    localKey: 'idUsuario',
    pivotForeignKey: 'id_usuario',
    relatedKey: 'idOrganizacao',
    pivotRelatedForeignKey: 'id_organizacao',
    pivotColumns: ['id_cargo']
  })
  public organizacoes: ManyToMany<typeof Organizacao>

  // Relação N:N com Cargos via tabela usuario_organizacoes
  @manyToMany(() => Cargo, {
    pivotTable: 'usuario_organizacoes',
    localKey: 'idUsuario',
    pivotForeignKey: 'id_usuario',
    relatedKey: 'idCargo',
    pivotRelatedForeignKey: 'id_cargo'
  })
  public cargos: ManyToMany<typeof Cargo>
}