import Route from '@ioc:Adonis/Core/Route'
import { permissao } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.post('/', 'ConvitesController.store').middleware(['jwtAuth', permissao('convites.enviar')])
  // Público: quem recebe o convite pode não ter login ainda; o token do convite é a credencial
  Route.get('/:token/aceitar', 'ConvitesController.aceitar')
}).prefix('/api/v1/convites')
