import Route from '@ioc:Adonis/Core/Route'
import { permissao } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.get('/', 'PlanosController.index')
  Route.post('/', 'PlanosController.store')
  Route.put('/:id', 'PlanosController.update')
})
  .prefix('/api/v1/planos')
  .middleware(['jwtAuth', permissao('planos.gerenciar')])
