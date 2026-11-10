import Route from '@ioc:Adonis/Core/Route'
import { permissoesCrud } from 'App/Utils/Permissoes'

// Escrita só para desenvolvedor: o nome do cargo define o nível de acesso de quem o possui
Route.group(() => {
  Route.resource('cargos', 'CargoController')
    .apiOnly()
    .middleware(permissoesCrud('cargos.ver', 'cargos.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
