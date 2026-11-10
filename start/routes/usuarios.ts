import Route from '@ioc:Adonis/Core/Route'
import { permissoesCrud } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.resource('usuarios', 'UsuarioController')
    .apiOnly()
    .middleware(permissoesCrud('usuarios.ver', 'usuarios.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
