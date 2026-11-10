/**
 * Config source: https://git.io/JvgAf
 *
 * Usado para enviar os convites. Sem SMTP_HOST no .env, o convite é criado
 * normalmente, mas o e-mail não é enviado (ver ConvitesController).
 */

import Env from '@ioc:Adonis/Core/Env'
import { mailConfig } from '@adonisjs/mail/build/config'

export default mailConfig({
  mailer: 'smtp',

  mailers: {
    smtp: {
      driver: 'smtp',
      host: Env.get('SMTP_HOST', ''),
      port: Env.get('SMTP_PORT', 587),
      // Porta 465 usa TLS direto; 587 negocia STARTTLS
      secure: Env.get('SMTP_PORT', 587) === 465,
      auth: {
        type: 'login',
        user: Env.get('SMTP_USERNAME', ''),
        pass: Env.get('SMTP_PASSWORD', ''),
      },
    },
  },
})
