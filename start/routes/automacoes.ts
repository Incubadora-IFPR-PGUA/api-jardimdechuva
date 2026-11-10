import Route from '@ioc:Adonis/Core/Route'
import { permissoesCrud } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.resource('automacoes', 'AutomacaoController')
    .apiOnly()
    .middleware(permissoesCrud('automacoes.ver', 'automacoes.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
