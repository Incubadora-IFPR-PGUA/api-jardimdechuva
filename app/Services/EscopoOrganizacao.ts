import Database from '@ioc:Adonis/Lucid/Database'
import type { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import { Permissao, organizacoesComPermissao } from 'App/Utils/Permissoes'

/*
|--------------------------------------------------------------------------
| Escopo por organização
|--------------------------------------------------------------------------
|
| O desenvolvedor vê tudo. Os demais só veem o que pertence às organizações
| de que participam, seguindo a cadeia:
|
|   organização -> jardim -> dispositivo -> sensor / atuador
|                                           sensor -> automação / leitura
|   alerta -> organização (coluna própria)
|
| Leitura: qualquer organização do usuário. Escrita: só as organizações em que
| o cargo dele dá a permissão (ex.: admin em uma, visitante em outra).
|
| `null` = sem restrição (desenvolvedor).
|
*/

export type Escopo = number[] | null

export default class EscopoOrganizacao {
  public static ehDesenvolvedor(perfil: PerfilAcesso) {
    return perfil.papel === 'desenvolvedor'
  }

  /** Organizações que o usuário pode VER (null = todas). */
  public static visiveis(perfil: PerfilAcesso): Escopo {
    if (this.ehDesenvolvedor(perfil)) return null
    return perfil.organizacoes.map((o) => o.idOrganizacao)
  }

  /** Organizações em que o cargo do usuário dá a permissão (null = todas). */
  public static comPermissao(perfil: PerfilAcesso, permissao: Permissao): Escopo {
    if (this.ehDesenvolvedor(perfil)) return null
    return organizacoesComPermissao(perfil.organizacoes, permissao)
  }

  public static contem(escopo: Escopo, idOrganizacao: number | null | undefined) {
    if (escopo === null) return true
    return idOrganizacao !== null && idOrganizacao !== undefined && escopo.includes(Number(idOrganizacao))
  }

  // ── Subconsultas (ids dentro do escopo) ─────────────────────────────────────
  // Lista vazia vira um IN impossível, para nunca devolver "tudo" por engano.

  private static ids(escopo: number[]) {
    return escopo.length > 0 ? escopo : [-1]
  }

  public static subJardins(escopo: number[]) {
    return Database.from('jardins').whereIn('id_organizacao', this.ids(escopo)).select('id_jardim')
  }

  public static subDispositivos(escopo: number[]) {
    return Database.from('dispositivos as d')
      .join('jardins as j', 'j.id_jardim', 'd.id_jardim')
      .whereIn('j.id_organizacao', this.ids(escopo))
      .select('d.id_dispositivo')
  }

  public static subSensores(escopo: number[]) {
    return Database.from('sensores as s')
      .join('dispositivos as d', 'd.id_dispositivo', 's.id_dispositivo')
      .join('jardins as j', 'j.id_jardim', 'd.id_jardim')
      .whereIn('j.id_organizacao', this.ids(escopo))
      .select('s.id_sensor')
  }

  public static subAtuadores(escopo: number[]) {
    return Database.from('atuadores as a')
      .join('dispositivos as d', 'd.id_dispositivo', 'a.id_dispositivo')
      .join('jardins as j', 'j.id_jardim', 'd.id_jardim')
      .whereIn('j.id_organizacao', this.ids(escopo))
      .select('a.id_atuador')
  }

  /** Usuários com vínculo em alguma das organizações. */
  public static subUsuarios(escopo: number[]) {
    return Database.from('usuario_organizacoes').whereIn('id_organizacao', this.ids(escopo)).select('id_usuario')
  }

  // ── Organização de cada registro ────────────────────────────────────────────

  public static async organizacaoDoJardim(idJardim: number): Promise<number | null> {
    const linha = await Database.from('jardins').where('id_jardim', idJardim).whereNull('deleted_at')
      .select('id_organizacao').first()
    return linha ? Number(linha.id_organizacao) : null
  }

  public static async organizacaoDoDispositivo(idDispositivo: number): Promise<number | null> {
    const linha = await Database.from('dispositivos as d')
      .join('jardins as j', 'j.id_jardim', 'd.id_jardim')
      .where('d.id_dispositivo', idDispositivo)
      .whereNull('d.deleted_at')
      .select('j.id_organizacao')
      .first()
    return linha ? Number(linha.id_organizacao) : null
  }

  public static async organizacaoDoSensor(idSensor: number): Promise<number | null> {
    const linha = await Database.from('sensores as s')
      .join('dispositivos as d', 'd.id_dispositivo', 's.id_dispositivo')
      .join('jardins as j', 'j.id_jardim', 'd.id_jardim')
      .where('s.id_sensor', idSensor)
      .whereNull('s.deleted_at')
      .select('j.id_organizacao')
      .first()
    return linha ? Number(linha.id_organizacao) : null
  }

  public static async organizacaoDoAtuador(idAtuador: number): Promise<number | null> {
    const linha = await Database.from('atuadores as a')
      .join('dispositivos as d', 'd.id_dispositivo', 'a.id_dispositivo')
      .join('jardins as j', 'j.id_jardim', 'd.id_jardim')
      .where('a.id_atuador', idAtuador)
      .whereNull('a.deleted_at')
      .select('j.id_organizacao')
      .first()
    return linha ? Number(linha.id_organizacao) : null
  }

  /** Pode executar a permissão no registro desta organização? */
  public static pode(perfil: PerfilAcesso, permissao: Permissao, idOrganizacao: number | null) {
    return this.contem(this.comPermissao(perfil, permissao), idOrganizacao)
  }
}
