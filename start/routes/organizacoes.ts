import Route from '@ioc:Adonis/Core/Route'
import { permissao } from 'App/Utils/Permissoes'

Route.group(() => {
  Route.get('/', 'OrganizacaoController.index').middleware(permissao('organizacoes.ver'))
  Route.post('/', 'OrganizacaoController.store').middleware(permissao('organizacoes.gerenciar'))
  Route.get('/:id', 'OrganizacaoController.show').middleware(permissao('organizacoes.ver'))
  Route.put('/:id', 'OrganizacaoController.update').middleware(permissao('organizacoes.gerenciar'))
  Route.delete('/:id', 'OrganizacaoController.destroy').middleware(permissao('organizacoes.gerenciar'))

  Route.post('/:id/usuarios', 'OrganizacaoController.vincularUsuario').middleware(permissao('organizacoes.gerenciar'))
  Route.delete('/:id/usuarios/:idUsuario', 'OrganizacaoController.desvincularUsuario').middleware(permissao('organizacoes.gerenciar'))
})
  .prefix('/api/v1/organizacoes')
  .middleware('jwtAuth')
