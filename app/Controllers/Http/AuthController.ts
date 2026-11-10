import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Usuario from 'App/Models/Usuario'
import Hash from '@ioc:Adonis/Core/Hash'
import RefreshToken from 'App/Models/RefreshToken'
import { string } from '@ioc:Adonis/Core/Helpers'
import { DateTime } from 'luxon'
import jwt from 'jsonwebtoken'
import Env from '@ioc:Adonis/Core/Env'
import PerfilAcessoService from 'App/Services/PerfilAcessoService'

export default class AuthController {
  public async login({ request, response }: HttpContextContract) {
    const { email, senha } = request.only(['email', 'senha'])

    // Busca já com organizações e cargos
    const usuario = await Usuario.query()
      .where('email', email)
      .whereNull('deleted_at')
      .preload('organizacoes', (orgQuery) => {
        orgQuery.preload('plano')
      })
      .preload('cargos')
      .first()

    if (!usuario) {
      return response.unauthorized({ message: 'Credenciais inválidas', status: 401 })
    }

    const isValid = await Hash.verify(usuario.senha, senha)
    if (!isValid) {
      return response.unauthorized({ message: 'Credenciais inválidas', status: 401 })
    }

    if (!(usuario.ativo ?? true)) {
      return response.forbidden({ message: 'Usuário desativado. Procure um administrador.', status: 403 })
    }

    const tokenPayload = { idUsuario: usuario.idUsuario, email: usuario.email }
    const accessToken = jwt.sign(tokenPayload, Env.get('APP_KEY'), { expiresIn: '15m' })

    const refreshTokenString = string.generateRandom(64)
    await RefreshToken.create({
      idUsuario: usuario.idUsuario,
      token: refreshTokenString,
      expiraEm: DateTime.now().plus({ days: 30 }),
    })

    const perfil = await PerfilAcessoService.carregar(usuario.idUsuario)

    return response.ok({
      data: {
        access_token: accessToken,
        refresh_token: refreshTokenString,
        usuario: { ...usuario.serialize(), perfil },
      },
      message: 'Login realizado',
      status: 200,
    })
  }

  public async refresh({ request, response }: HttpContextContract) {
    const { refresh_token } = request.only(['refresh_token'])

    const refreshToken = await RefreshToken.query()
      .where('token', refresh_token)
      .where('revogado', false)
      .first()

    if (!refreshToken || refreshToken.expiraEm < DateTime.now()) {
      return response.unauthorized({ message: 'Refresh token inválido ou expirado', status: 401 })
    }

    const usuario = await Usuario.query()
      .where('id_usuario', refreshToken.idUsuario)
      .whereNull('deleted_at')
      .first()

    if (!usuario || !(usuario.ativo ?? true)) {
      return response.unauthorized({ message: 'Usuário inativo ou removido', status: 401 })
    }

    const tokenPayload = { idUsuario: usuario.idUsuario, email: usuario.email }
    const newAccessToken = jwt.sign(tokenPayload, Env.get('APP_KEY'), { expiresIn: '15m' })

    return response.ok({
      data: { access_token: newAccessToken },
      message: 'Token renovado',
      status: 200
    })
  }

  public async logout({ request, response }: HttpContextContract) {
    const { refresh_token } = request.only(['refresh_token'])
    if (refresh_token) {
      const token = await RefreshToken.findBy('token', refresh_token)
      if (token) {
        token.revogado = true
        await token.save()
      }
    }
    return response.ok({ data: null, message: 'Logout realizado', status: 200 })
  }

  // A rota passa pelo jwtAuth, que já validou o token e carregou o usuário e o perfil
  public async me({ usuarioLogado, perfilAcesso, response }: HttpContextContract) {
    const usuario = await Usuario.query()
      .where('id_usuario', usuarioLogado!.idUsuario)
      .preload('organizacoes')
      .preload('cargos')
      .firstOrFail()

    return response.ok({
      data: { ...usuario.serialize(), perfil: perfilAcesso },
      message: 'Usuário logado',
      status: 200,
    })
  }
}