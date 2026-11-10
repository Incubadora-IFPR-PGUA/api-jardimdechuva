import { DateTime } from 'luxon'
import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Database from '@ioc:Adonis/Lucid/Database'
import Atuador from 'App/Models/Atuador'
import MqttService from 'App/Services/MqttService'
import LogService from 'App/Services/LogService'
import type { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import Escopo from 'App/Services/EscopoOrganizacao'
import type { Permissao } from 'App/Utils/Permissoes'

/** Atuadores das organizações do usuário (desenvolvedor vê todos). */
export default class AtuadorController {
  private visiveis(perfil: PerfilAcesso) {
    const query = Atuador.query().whereNull('deleted_at')
    const escopo = Escopo.visiveis(perfil)
    if (escopo !== null) query.whereIn('id_dispositivo', Escopo.subDispositivos(escopo))
    return query
  }

  /** Atuador visível em que o cargo dá a permissão; senão já responde 403 e devolve null. */
  private async comPermissao(ctx: HttpContextContract, permissao: Permissao) {
    const atuador = await this.visiveis(ctx.perfilAcesso!).where('id_atuador', ctx.params.id).firstOrFail()
    const idOrganizacao = await Escopo.organizacaoDoAtuador(atuador.idAtuador)
    if (!Escopo.pode(ctx.perfilAcesso!, permissao, idOrganizacao)) {
      ctx.response.forbidden({ message: 'Seu cargo nesta organização não permite esta ação no atuador.' })
      return null
    }
    return atuador
  }

  public async index({ response, perfilAcesso }: HttpContextContract) {
    const atuadores = await this.visiveis(perfilAcesso!).preload('dispositivo')
    return response.ok(atuadores)
  }

  public async store({ request, response, perfilAcesso }: HttpContextContract) {
    const data = request.only([
      'idDispositivo', 'nome', 'mqttTopicoComando', 'estadoAtual', 'localizacao'
    ])

    const idOrganizacao = await Escopo.organizacaoDoDispositivo(Number(data.idDispositivo))
    if (idOrganizacao === null) {
      return response.unprocessableEntity({ message: 'Dispositivo não encontrado.' })
    }
    if (!Escopo.pode(perfilAcesso!, 'atuadores.gerenciar', idOrganizacao)) {
      return response.forbidden({ message: 'Seu cargo não permite cadastrar atuadores neste dispositivo.' })
    }

    const atuador = await Atuador.create(data)
    return response.created(atuador)
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    const atuador = await this.visiveis(perfilAcesso!)
      .where('id_atuador', params.id)
      .preload('dispositivo')
      .preload('comandos')
      .firstOrFail()
    return response.ok(atuador)
  }

  public async update(ctx: HttpContextContract) {
    const atuador = await this.comPermissao(ctx, 'atuadores.gerenciar')
    if (!atuador) return

    atuador.merge(ctx.request.only(['nome', 'estadoAtual', 'mqttTopicoComando', 'localizacao']))
    await atuador.save()

    const ligar = String(atuador.estadoAtual).toUpperCase() === 'LIGADO'
    MqttService.publicar(atuador.mqttTopicoComando, ligar ? '1' : '0')

    return ctx.response.ok(atuador)
  }

  /**
   * Liga/desliga o atuador pelo painel.
   * POST /api/v1/atuadores/:id/acionar — body: { "acao": "ligar" | "desligar" }
   */
  public async acionar(ctx: HttpContextContract) {
    const { request, response, usuarioLogado } = ctx
    const atuador = await this.comPermissao(ctx, 'atuadores.acionar')
    if (!atuador) return

    const acao = request.input('acao')
    if (acao !== 'ligar' && acao !== 'desligar') {
      return response.badRequest({ message: 'Informe "acao": "ligar" ou "desligar".' })
    }
    const ligar = acao === 'ligar'

    // Sem broker o comando não chega ao dispositivo: não grava um estado que não aconteceu
    if (!MqttService.conectado) {
      return response.serviceUnavailable({ message: 'Broker MQTT desconectado: o comando não foi enviado. Tente novamente em instantes.' })
    }

    atuador.estadoAtual = ligar ? 'LIGADO' : 'DESLIGADO'
    await atuador.save()

    // Mesmo formato do update: o firmware espera '1' / '0' no tópico de comando
    MqttService.publicar(atuador.mqttTopicoComando, ligar ? '1' : '0')

    try {
      await Database.table('comandos_atuadores').insert({
        id_atuador: atuador.idAtuador,
        comando: JSON.stringify({ acao, valor: ligar ? 1 : 0, origem: 'painel', idUsuario: usuarioLogado?.idUsuario ?? null }),
        enviado_em: new Date(),
      })
    } catch (error) {
      console.error('⚠️ [AtuadorController.acionar] Comando enviado, mas não gravado no histórico:', error)
    }

    await LogService.registrar(
      usuarioLogado?.idUsuario,
      `${ligar ? 'Ligou' : 'Desligou'} o atuador "${atuador.nome}" (ID: ${atuador.idAtuador})`
    )

    return response.ok(atuador)
  }

  public async destroy(ctx: HttpContextContract) {
    const atuador = await this.comPermissao(ctx, 'atuadores.gerenciar')
    if (!atuador) return

    atuador.deletedAt = DateTime.now()
    await atuador.save()
    return ctx.response.noContent()
  }
}
