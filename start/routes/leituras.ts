import Route from '@ioc:Adonis/Core/Route'
import { permissao, permissoesCrud } from 'App/Utils/Permissoes'

// O ESP32 envia leituras pelo MQTT; os POST abaixo são para testes/simulação manual
Route.group(() => {
  Route.post('leituras/chuva', 'LeituraSensorController.registrarChuva').middleware(permissao('leituras.gerenciar'))
  Route.get('leituras/chuva', 'LeituraSensorController.obterChuva').middleware(permissao('leituras.ver'))
  Route.post('leituras/clima', 'LeituraSensorController.registrarClima').middleware(permissao('leituras.gerenciar'))
  Route.get('leituras/clima', 'LeituraSensorController.obterClima').middleware(permissao('leituras.ver'))
  Route.post('leituras/ar', 'LeituraSensorController.registrarAr').middleware(permissao('leituras.gerenciar'))
  Route.get('leituras/ar', 'LeituraSensorController.obterAr').middleware(permissao('leituras.ver'))
  Route.resource('leituras', 'LeituraSensorController')
    .apiOnly()
    .middleware(permissoesCrud('leituras.ver', 'leituras.gerenciar'))
})
  .prefix('/api/v1')
  .middleware('jwtAuth')
