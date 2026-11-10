import Route from '@ioc:Adonis/Core/Route'
import { permissao, permissoesCrud } from 'App/Utils/Permissoes'

Route.group(() => {
  // Ligar/desligar é separado da edição: quem opera o jardim não precisa poder editar o atuador
  Route.post('atuadores/:id/acionar', 'AtuadorController.acionar').middleware(permissao('atuadores.acionar'))

  Route.resource('atuadores', 'AtuadorController')
    .apiOnly()
    .middleware(permissoesCrud('atuadores.ver', 'atuadores.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
