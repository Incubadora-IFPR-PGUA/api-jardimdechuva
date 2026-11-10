import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Database from '@ioc:Adonis/Lucid/Database'
import Alerta from 'App/Models/Alerta'
import LogService from 'App/Services/LogService'
import type { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import Escopo from 'App/Services/EscopoOrganizacao'
import { escolherOrganizacao } from 'App/Utils/Permissoes'

const NIVEIS = ['baixo', 'medio', 'alto']

/**
 * Cada alerta pertence a uma organização e só os usuários dela o veem (Notificações e sino).
 * - Desenvolvedor: escolhe a organização (obrigatória se não houver sensor) e vê todos.
 * - Demais: o alerta vai para a organização do sensor ou para a que ele gerencia.
 */
export default class AlertaController {
  private visiveis(perfil: PerfilAcesso) {
    const query = Alerta.query()
    const escopo = Escopo.visiveis(perfil)
    if (escopo !== null) query.whereIn('id_organizacao', escopo.length ? escopo : [-1])
    return query
  }

  public async index({ request, response, perfilAcesso }: HttpContextContract) {
    const query = this.visiveis(perfilAcesso!)
      .preload('sensor')
      .preload('organizacao')
      .orderBy('criado_em', 'desc')

    // Filtro opcional (útil para o desenvolvedor, que vê todas as organizações)
    const idOrganizacao = Number(request.input('idOrganizacao') ?? request.input('id_organizacao'))
    if (idOrganizacao) query.where('id_organizacao', idOrganizacao)

    return response.ok(await query)
  }

  public async store({ request, response, perfilAcesso, usuarioLogado }: HttpContextContract) {
    const perfil = perfilAcesso!
    const mensagem = String(request.input('mensagem') ?? '').trim()
    const nivel = String(request.input('nivel') ?? 'medio').trim().toLowerCase()
    const idSensor = Number(request.input('idSensor') ?? request.input('id_sensor')) || null
    const idInformado = Number(request.input('idOrganizacao') ?? request.input('id_organizacao')) || null

    if (!mensagem) return response.unprocessableEntity({ message: 'Informe a mensagem do alerta.' })
    if (mensagem.length > 255) return response.unprocessableEntity({ message: 'A mensagem aceita no máximo 255 caracteres.' })
    if (!NIVEIS.includes(nivel)) return response.unprocessableEntity({ message: `Nível inválido. Use: ${NIVEIS.join(', ')}.` })

    // Sensor informado: o alerta é da organização dele
    let idOrganizacao: number | null = null
    if (idSensor) {
      idOrganizacao = await Escopo.organizacaoDoSensor(idSensor)
      if (idOrganizacao === null) return response.unprocessableEntity({ message: 'Sensor não encontrado.' })
      if (idInformado && idInformado !== idOrganizacao) {
        return response.unprocessableEntity({ message: 'O sensor escolhido não pertence a essa organização.' })
      }
      if (!Escopo.pode(perfil, 'alertas.gerenciar', idOrganizacao)) {
        return response.forbidden({ message: 'Seu cargo não permite lançar alertas para a organização deste sensor.' })
      }
    } else if (Escopo.ehDesenvolvedor(perfil)) {
      if (!idInformado) return response.unprocessableEntity({ message: 'Escolha a organização que vai receber o alerta.' })
      idOrganizacao = idInformado
    } else {
      // Gerencia alertas em uma só organização: vai para ela; em várias, precisa informar qual
      const escolha = escolherOrganizacao(perfil.papel, perfil.organizacoes, 'alertas.gerenciar', idInformado)
      if ('erro' in escolha) return response.status(escolha.status).send({ message: escolha.erro })
      idOrganizacao = escolha.idOrganizacao
    }

    const organizacao = await Database.from('organizacoes')
      .where('id_organizacao', idOrganizacao)
      .whereNull('deleted_at')
      .first()
    if (!organizacao) return response.unprocessableEntity({ message: 'Organização não encontrada.' })

    const alerta = await Alerta.create({ idOrganizacao, idSensor, mensagem, nivel })
    await LogService.registrar(
      usuarioLogado?.idUsuario,
      `Lançou o alerta ${alerta.idAlerta} (${nivel}) para a organização "${organizacao.nome}"`
    )

    await alerta.load('organizacao')
    if (idSensor) await alerta.load('sensor')
    return response.created(alerta)
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    const alerta = await this.visiveis(perfilAcesso!)
      .where('id_alerta', params.id)
      .preload('sensor')
      .preload('organizacao')
      .firstOrFail()
    return response.ok(alerta)
  }

  /** Alerta visível que o cargo permite gerenciar; senão já responde 403 e devolve null */
  private async gerenciavel(ctx: HttpContextContract) {
    const alerta = await this.visiveis(ctx.perfilAcesso!).where('id_alerta', ctx.params.id).firstOrFail()
    if (!Escopo.pode(ctx.perfilAcesso!, 'alertas.gerenciar', alerta.idOrganizacao)) {
      ctx.response.forbidden({ message: 'Seu cargo nesta organização não permite alterar o alerta.' })
      return null
    }
    return alerta
  }

  public async update(ctx: HttpContextContract) {
    const alerta = await this.gerenciavel(ctx)
    if (!alerta) return

    const dados = ctx.request.only(['mensagem', 'nivel'])
    if (dados.nivel !== undefined && !NIVEIS.includes(String(dados.nivel).toLowerCase())) {
      return ctx.response.unprocessableEntity({ message: `Nível inválido. Use: ${NIVEIS.join(', ')}.` })
    }
    alerta.merge(dados)
    await alerta.save()
    return ctx.response.ok(alerta)
  }

  /** "Marcar como resolvido": apaga o alerta para toda a organização */
  public async destroy(ctx: HttpContextContract) {
    const alerta = await this.gerenciavel(ctx)
    if (!alerta) return

    await alerta.delete()
    return ctx.response.noContent()
  }
}
