import type { AuthConfig } from '@ioc:Adonis/Addons/Auth'

const authConfig: AuthConfig = {
  guard: 'api',
  guards: {
    api: {
      driver: 'oat',
      tokenProvider: {
        type: 'api',
        driver: 'database',
        table: 'api_tokens',
        foreignKey: 'id_usuario', // era 'user_id'
      },
      provider: {
        driver: 'lucid',
        identifierKey: 'idUsuario', // era 'id'
        uids: ['email'],
        model: () => import('App/Models/Usuario'),
        // O login usa JWT (AuthController + middleware jwtAuth), não este guard.
        // O provider lucid do @adonisjs/auth v8 não tem opção para a coluna de senha ("senha").
      },
    },
  },
}

export default authConfig