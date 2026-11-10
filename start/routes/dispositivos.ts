import Route from '@ioc:Adonis/Core/Route'
import { permissoesCrud } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.resource('dispositivos', 'DispositivoController')
    .apiOnly()
    .middleware(permissoesCrud('dispositivos.ver', 'dispositivos.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
