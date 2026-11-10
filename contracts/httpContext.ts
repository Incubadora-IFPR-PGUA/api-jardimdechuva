import Usuario from 'App/Models/Usuario'
import { PerfilAcesso } from 'App/Services/PerfilAcessoService'

declare module '@ioc:Adonis/Core/HttpContext' {
  interface HttpContextContract {
    /** Preenchido pelo middleware jwtAuth */
    usuarioLogado?: Usuario
    /** Preenchido pelo middleware jwtAuth; usado pelo middleware permissao */
    perfilAcesso?: PerfilAcesso
  }
}
