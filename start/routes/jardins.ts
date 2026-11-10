import Route from '@ioc:Adonis/Core/Route'
import { permissoesCrud } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.resource('jardins', 'JardimController')
    .apiOnly()
    .middleware(permissoesCrud('jardins.ver', 'jardins.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
