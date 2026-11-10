import Route from '@ioc:Adonis/Core/Route'
import { permissoesCrud } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.resource('alertas', 'AlertaController')
    .apiOnly()
    .middleware(permissoesCrud('alertas.ver', 'alertas.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
