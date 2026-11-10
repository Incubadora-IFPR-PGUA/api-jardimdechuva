import Server from '@ioc:Adonis/Core/Server'

Server.middleware.register([
  () => import('@ioc:Adonis/Core/BodyParser'),
])

Server.middleware.registerNamed({
  auth: () => import('App/Middleware/Auth'),
  jwtAuth: () => import('App/Middleware/JwtAuth'),
  permissao: () => import('App/Middleware/Permissao'),
})
