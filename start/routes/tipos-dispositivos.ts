import Route from '@ioc:Adonis/Core/Route'
import { permissoesCrud } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.resource('tipos-dispositivos', 'TipoDispositivoController')
    .apiOnly()
    .middleware(permissoesCrud('tipos.ver', 'tipos.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
