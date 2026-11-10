import Route from '@ioc:Adonis/Core/Route'
import { permissoesCrud } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.resource('sensores', 'SensorController')
    .apiOnly()
    .middleware(permissoesCrud('sensores.ver', 'sensores.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
