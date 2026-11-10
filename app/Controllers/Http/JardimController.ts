import { DateTime } from 'luxon'
import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Jardim from 'App/Models/Jardim'
import Organizacao from 'App/Models/Organizacao'
import { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import { escolherOrganizacao, podeNaOrganizacao } from 'App/Utils/Permissoes'

/**
 * Todo jardim pertence a uma organização. Cada usuário vê os jardins das organizações
 * de que participa (o desenvolvedor vê todos) e só cria/edita/remove onde o cargo dele
 * NAQUELA organização dá a permissão jardins.gerenciar.
 */
export default class JardimController {
  private jardinsVisiveis(perfil: PerfilAcesso) {
    const query = Jardim.query().whereNull('deleted_at')
    if (perfil.papel !== 'desenvolvedor') {
      query.whereIn('id_organizacao', perfil.organizacoes.map((o) => o.idOrganizacao))
    }
    return query
  }

  private organizacaoAtiva(idOrganizacao: number) {
    return Organizacao.query()
      .where('id_organizacao', idOrganizacao)
      .whereNull('deleted_at')
      .first()
  }

  public async index({ response, perfilAcesso }: HttpContextContract) {
    const jardins = await this.jardinsVisiveis(perfilAcesso!)
      .preload('usuario')
      .preload('organizacao')
      .preload('dispositivos')
    return response.ok(jardins)
  }

  public async store({ request, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const data = request.only(['nome', 'descricao', 'localizacao'])
    const idInformado = Number(request.input('idOrganizacao') ?? request.input('id_organizacao')) || null

    // Quem administra uma só organização tem o jardim vinculado a ela automaticamente
    const escolha = escolherOrganizacao(perfilAcesso!.papel, perfilAcesso!.organizacoes, 'jardins.gerenciar', idInformado)
    if ('erro' in escolha) {
      return response.status(escolha.status).send({ message: escolha.erro })
    }

    const organizacao = await this.organizacaoAtiva(escolha.idOrganizacao)
    if (!organizacao) {
      return response.unprocessableEntity({ message: 'Organização não encontrada.' })
    }

    const jardim = await Jardim.create({
      ...data,
      idUsuario: usuarioLogado!.idUsuario,
      idOrganizacao: organizacao.idOrganizacao,
    })

    await jardim.load('organizacao')
    return response.created(jardim)
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    const jardim = await this.jardinsVisiveis(perfilAcesso!)
      .where('id_jardim', params.id)
      .preload('usuario')
      .preload('organizacao')
      .preload('dispositivos', (q) => q.preload('sensores').preload('atuadores'))
      .firstOrFail()
    return response.ok(jardim)
  }

  public async update({ params, request, response, perfilAcesso }: HttpContextContract) {
    const perfil = perfilAcesso!
    const jardim = await this.jardinsVisiveis(perfil).where('id_jardim', params.id).firstOrFail()

    if (!podeNaOrganizacao(perfil.papel, perfil.organizacoes, 'jardins.gerenciar', jardim.idOrganizacao)) {
      return response.forbidden({ message: 'Seu cargo nesta organização não permite alterar o jardim.' })
    }

    jardim.merge(request.only(['nome', 'descricao', 'localizacao']))

    // Só o desenvolvedor move um jardim para outra organização
    const novaOrganizacao = Number(request.input('idOrganizacao') ?? request.input('id_organizacao')) || null
    if (perfil.papel === 'desenvolvedor' && novaOrganizacao && novaOrganizacao !== jardim.idOrganizacao) {
      const organizacao = await this.organizacaoAtiva(novaOrganizacao)
      if (!organizacao) {
        return response.unprocessableEntity({ message: 'Organização não encontrada.' })
      }
      jardim.idOrganizacao = organizacao.idOrganizacao
    }

    await jardim.save()
    await jardim.load('organizacao')
    return response.ok(jardim)
  }

  public async destroy({ params, response, perfilAcesso }: HttpContextContract) {
    const perfil = perfilAcesso!
    const jardim = await this.jardinsVisiveis(perfil).where('id_jardim', params.id).firstOrFail()

    if (!podeNaOrganizacao(perfil.papel, perfil.organizacoes, 'jardins.gerenciar', jardim.idOrganizacao)) {
      return response.forbidden({ message: 'Seu cargo nesta organização não permite remover o jardim.' })
    }

    jardim.deletedAt = DateTime.now()
    await jardim.save()
    return response.noContent()
  }
}
