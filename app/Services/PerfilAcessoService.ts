import Database from '@ioc:Adonis/Lucid/Database'
import {
  NIVEL_PAPEL,
  Papel,
  Permissao,
  nivelDoCargo,
  nivelDoPapel,
  papelDoCargo,
  permissoesDoPapel,
  resolverPapel,
} from 'App/Utils/Permissoes'

/** Organização do usuário com o papel dele nela */
export type OrganizacaoDoPerfil = {
  idOrganizacao: number
  nome: string
  papel: Papel
  nivel: number
  permissoes: Permissao[]
}

export type PerfilAcesso = {
  /** Maior papel entre as organizações: é o que libera as rotas */
  papel: Papel | null
  nivel: number
  permissoes: Permissao[]
  organizacoes: OrganizacaoDoPerfil[]
}

type Vinculo = { idOrganizacao: number; organizacao: string; organizacaoRemovida: boolean; cargo: string }

// Evita repetir o mesmo aviso a cada requisição
const cargosNaoReconhecidos = new Set<string>()

export default class PerfilAcessoService {
  /** Perfil de acesso do usuário, calculado a partir dos cargos em todas as organizações. */
  public static async carregar(idUsuario: number): Promise<PerfilAcesso> {
    const vinculos = await this.vinculos(idUsuario)

    for (const { cargo } of vinculos) {
      if (!papelDoCargo(cargo) && !cargosNaoReconhecidos.has(cargo)) {
        cargosNaoReconhecidos.add(cargo)
        console.warn(`⚠️ [Permissoes] Cargo "${cargo}" não reconhecido; tratado como visitante (ver app/Utils/Permissoes.ts)`)
      }
    }

    const papel = resolverPapel(vinculos.map((v) => v.cargo))

    return {
      papel,
      nivel: nivelDoPapel(papel),
      permissoes: permissoesDoPapel(papel),
      // Organizações removidas (soft delete) não entram na lista usada para escopo
      organizacoes: vinculos
        .filter((v) => !v.organizacaoRemovida)
        .map((v) => {
          const papelNaOrganizacao = papelDoCargo(v.cargo) ?? 'visitante'
          return {
            idOrganizacao: v.idOrganizacao,
            nome: v.organizacao,
            papel: papelNaOrganizacao,
            nivel: NIVEL_PAPEL[papelNaOrganizacao],
            permissoes: permissoesDoPapel(papelNaOrganizacao),
          }
        }),
    }
  }

  /** Maior nível entre os cargos do usuário (0 = sem vínculo). */
  public static async nivelDoUsuario(idUsuario: number): Promise<number> {
    const vinculos = await this.vinculos(idUsuario)
    return nivelDoPapel(resolverPapel(vinculos.map((v) => v.cargo)))
  }

  /**
   * Nomes dos cargos (entre os ids informados) que concedem mais acesso que `nivelMaximo`.
   * Usado para impedir que alguém atribua um cargo acima do seu.
   */
  public static async cargosAcimaDoNivel(idsCargos: number[], nivelMaximo: number): Promise<string[]> {
    if (idsCargos.length === 0) return []

    const cargos = await Database.from('cargos').whereIn('id_cargo', idsCargos).select('nome')
    return cargos.map((c) => String(c.nome)).filter((nome) => nivelDoCargo(nome) > nivelMaximo)
  }

  private static async vinculos(idUsuario: number): Promise<Vinculo[]> {
    const linhas = await Database.from('usuario_organizacoes as uo')
      .join('cargos as c', 'c.id_cargo', 'uo.id_cargo')
      .join('organizacoes as o', 'o.id_organizacao', 'uo.id_organizacao')
      .where('uo.id_usuario', idUsuario)
      .select('uo.id_organizacao', 'o.nome as organizacao', 'o.deleted_at as organizacao_removida_em', 'c.nome as cargo')

    return linhas.map((l) => ({
      idOrganizacao: Number(l.id_organizacao),
      organizacao: String(l.organizacao),
      organizacaoRemovida: Boolean(l.organizacao_removida_em),
      cargo: String(l.cargo),
    }))
  }
}
