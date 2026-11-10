import { DateTime } from 'luxon'
import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Dispositivo from 'App/Models/Dispositivo'
import type { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import Escopo from 'App/Services/EscopoOrganizacao'

/** Dispositivos das organizações do usuário (desenvolvedor vê todos). */
export default class DispositivoController {
  private visiveis(perfil: PerfilAcesso) {
    const query = Dispositivo.query().whereNull('deleted_at')
    const escopo = Escopo.visiveis(perfil)
    if (escopo !== null) query.whereIn('id_jardim', Escopo.subJardins(escopo))
    return query
  }

  public async index({ response, perfilAcesso }: HttpContextContract) {
    const dispositivos = await this.visiveis(perfilAcesso!)
      .preload('jardim')
      .preload('tipoDispositivo')
    return response.ok(dispositivos)
  }

  public async store({ request, response, perfilAcesso }: HttpContextContract) {
    const data = request.only([
      'idJardim', 'idTipoDispositivo', 'nome', 'identificador',
      'protocolo', 'status', 'firmwareVersao', 'mqttTopicoBase'
    ])

    const idOrganizacao = await Escopo.organizacaoDoJardim(Number(data.idJardim))
    if (idOrganizacao === null) {
      return response.unprocessableEntity({ message: 'Jardim não encontrado.' })
    }
    if (!Escopo.pode(perfilAcesso!, 'dispositivos.gerenciar', idOrganizacao)) {
      return response.forbidden({ message: 'Seu cargo não permite cadastrar dispositivos neste jardim.' })
    }

    const dispositivo = await Dispositivo.create(data)
    return response.created(dispositivo)
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    const dispositivo = await this.visiveis(perfilAcesso!)
      .where('id_dispositivo', params.id)
      .preload('jardim')
      .preload('tipoDispositivo')
      .preload('sensores')
      .preload('atuadores')
      .firstOrFail()
    return response.ok(dispositivo)
  }

  /** Dispositivo visível e que o cargo do usuário permite alterar (ou a resposta de erro já enviada). */
  private async gerenciavel(ctx: HttpContextContract) {
    const dispositivo = await this.visiveis(ctx.perfilAcesso!).where('id_dispositivo', ctx.params.id).firstOrFail()
    const idOrganizacao = await Escopo.organizacaoDoJardim(dispositivo.idJardim)
    if (!Escopo.pode(ctx.perfilAcesso!, 'dispositivos.gerenciar', idOrganizacao)) {
      ctx.response.forbidden({ message: 'Seu cargo nesta organização não permite alterar o dispositivo.' })
      return null
    }
    return dispositivo
  }

  public async update(ctx: HttpContextContract) {
    const dispositivo = await this.gerenciavel(ctx)
    if (!dispositivo) return

    dispositivo.merge(ctx.request.only([
      'nome', 'status', 'firmwareVersao', 'ultimaConexao', 'mqttTopicoBase'
    ]))
    await dispositivo.save()
    return ctx.response.ok(dispositivo)
  }

  public async destroy(ctx: HttpContextContract) {
    const dispositivo = await this.gerenciavel(ctx)
    if (!dispositivo) return

    dispositivo.deletedAt = DateTime.now()
    await dispositivo.save()
    return ctx.response.noContent()
  }
}
