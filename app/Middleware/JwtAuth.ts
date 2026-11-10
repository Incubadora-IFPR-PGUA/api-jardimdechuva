import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import jwt from 'jsonwebtoken'
import Env from '@ioc:Adonis/Core/Env'
import Usuario from 'App/Models/Usuario'
import PerfilAcessoService from 'App/Services/PerfilAcessoService'

export default class JwtAuth {
  public async handle(ctx: HttpContextContract, next: () => Promise<void>) {
    const authHeader = ctx.request.header('authorization')
    if (!authHeader) {
      return ctx.response.unauthorized({ message: 'Token não fornecido' })
    }

    const token = authHeader.replace('Bearer ', '')
    let idUsuario: number
    try {
      const payload = jwt.verify(token, Env.get('APP_KEY'), { algorithms: ['HS256'] }) as { idUsuario?: number }
      if (!payload.idUsuario) throw new Error('token sem idUsuario')
      idUsuario = payload.idUsuario
    } catch (e) {
      console.error('[JwtAuth] erro:', e.message)
      return ctx.response.unauthorized({ message: 'Token inválido ou expirado' })
    }

    // Daqui em diante, fora do try: erros da rota (404, 422, 500...) não podem virar 401,
    // senão o front tenta renovar o token e acaba deslogando o usuário.
    const usuario = await Usuario.query()
      .where('id_usuario', idUsuario)
      .whereNull('deleted_at')
      .first()

    if (!usuario || !(usuario.ativo ?? true)) {
      return ctx.response.unauthorized({ message: 'Usuário inativo ou removido' })
    }

    ctx.usuarioLogado = usuario
    ctx.perfilAcesso = await PerfilAcessoService.carregar(usuario.idUsuario)
    await next()
  }
}
