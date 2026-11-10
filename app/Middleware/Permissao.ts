import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import { ehPermissao, pode } from 'App/Utils/Permissoes'

/**
 * Bloqueia a rota para quem não tem a permissão (403). Deve vir depois do jwtAuth.
 * Uso: `.middleware(permissao('sensores.gerenciar'))` — ver App/Utils/Permissoes.
 */
export default class Permissao {
  public async handle(ctx: HttpContextContract, next: () => Promise<void>, permissoes: string[]) {
    const perfil = ctx.perfilAcesso
    if (!perfil) {
      throw new Error('O middleware "permissao" precisa ser usado depois do "jwtAuth"')
    }

    if (permissoes.length === 0) {
      throw new Error('O middleware "permissao" precisa de ao menos uma permissão')
    }
    const desconhecida = permissoes.find((p) => !ehPermissao(p))
    if (desconhecida) {
      throw new Error(`Permissão desconhecida na rota: "${desconhecida}"`)
    }

    const autorizado = permissoes.some((p) => ehPermissao(p) && pode(perfil.papel, p))
    if (!autorizado) {
      return ctx.response.forbidden({
        message: perfil.papel
          ? 'Seu cargo não tem permissão para esta ação.'
          : 'Seu usuário não possui cargo em nenhuma organização.',
        permissao: permissoes.join(','),
        status: 403,
      })
    }

    await next()
  }
}
