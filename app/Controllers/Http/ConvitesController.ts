import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Convite from 'App/Models/Convite'
import Organizacao from 'App/Models/Organizacao'
import { string } from '@ioc:Adonis/Core/Helpers'
import Mail from '@ioc:Adonis/Addons/Mail'
import Env from '@ioc:Adonis/Core/Env'
import { DateTime } from 'luxon'
import Usuario from 'App/Models/Usuario'
import PerfilAcessoService from 'App/Services/PerfilAcessoService'
import Database from '@ioc:Adonis/Lucid/Database'
import Escopo from 'App/Services/EscopoOrganizacao'

export default class ConvitesController {
  public async store({ request, response, perfilAcesso }: HttpContextContract) {
    const { id_organizacao, id_cargo, email } = request.only(['id_organizacao', 'id_cargo', 'email'])

    // O convite concede o cargo a quem aceitar: ninguém convida para um cargo acima do seu
    const cargosAcima = await PerfilAcessoService.cargosAcimaDoNivel([Number(id_cargo)], perfilAcesso!.nivel)
    if (cargosAcima.length > 0) {
      return response.forbidden({ message: `Você não pode convidar para o cargo: ${cargosAcima.join(', ')}.`, status: 403 })
    }

    // Só convida para organização em que o cargo dá convites.enviar (desenvolvedor: qualquer uma)
    if (!Escopo.pode(perfilAcesso!, 'convites.enviar', Number(id_organizacao))) {
      return response.forbidden({ message: 'Você só pode convidar para organizações que administra.', status: 403 })
    }

    const organizacao = await Organizacao.query()
      .where('id_organizacao', id_organizacao)
      .whereNull('deleted_at')
      .firstOrFail()

    const token = string.generateRandom(32)
    const expiraEm = DateTime.now().plus({ days: 7 })

    const convite = await Convite.create({
      idOrganizacao: organizacao.idOrganizacao,
      idCargo: id_cargo,
      email,
      token,
      expiraEm
    })

    // Sem SMTP configurado no .env o convite fica só registrado (o token volta na resposta)
    let emailEnviado = false
    if (Env.get('SMTP_HOST')) {
      try {
        await Mail.send((message) => {
          message
            .from(Env.get('MAIL_FROM', 'nao-responda@jardimdechuva.com'))
            .to(email)
            .subject(`Convite para participar da organização ${organizacao.nome}`)
            //.htmlView('emails/convite', { convite, organizacao }) // Comentado temporariamente caso a view nao exista
            .text(`Você foi convidado. Token: ${token}`)
        })
        emailEnviado = true
      } catch (error) {
        console.log('Erro ao enviar email de convite', error)
      }
    } else {
      console.warn('⚠️ [Convites] SMTP_HOST não configurado: convite criado sem envio de e-mail')
    }

    return response.created({
      data: convite,
      emailEnviado,
      message: emailEnviado ? 'Convite enviado com sucesso' : 'Convite criado, mas o e-mail não foi enviado',
      status: 201,
    })
  }

  public async aceitar({ params, response }: HttpContextContract) {
    const convite = await Convite.query().where('token', params.token).where('aceito', false).firstOrFail()
    
    if (convite.expiraEm < DateTime.now()) {
      return response.badRequest({ message: 'Convite expirado', status: 400 })
    }

    const usuario = await Usuario.findByOrFail('email', convite.email)
    
    // Já vinculado à organização: só troca o cargo (um attach repetido dava ER_DUP_ENTRY)
    const vinculo = { id_usuario: usuario.idUsuario, id_organizacao: convite.idOrganizacao }
    const existe = await Database.from('usuario_organizacoes').where(vinculo).first()
    if (existe) {
      await Database.from('usuario_organizacoes').where(vinculo).update({ id_cargo: convite.idCargo })
    } else {
      await Database.table('usuario_organizacoes').insert({ ...vinculo, id_cargo: convite.idCargo })
    }

    convite.aceito = true
    await convite.save()

    return response.ok({ data: null, message: 'Convite aceito com sucesso', status: 200 })
  }
}
