import type { ApplicationContract } from '@ioc:Adonis/Core/Application'

export default class AppProvider {
  constructor (protected app: ApplicationContract) {
  }

  public register () {
    // Register your own bindings
  }

  public async boot () {
    // IoC container is ready
  }

  public async ready () {
    if (this.app.environment !== 'web') {
      return
    }

    // Único ponto que conecta ao broker. Liga sempre que houver MQTT_BROKER_URL;
    // só MQTT_ENABLED=false (explícito) desliga.
    const Env = this.app.container.use('Adonis/Core/Env')
    if (Env.get('MQTT_ENABLED') === false) {
      console.log('ℹ️  [MQTT] Desligado (MQTT_ENABLED=false)')
    } else if (!Env.get('MQTT_BROKER_URL')) {
      console.warn('⚠️  [MQTT] MQTT_BROKER_URL não está no .env; MQTT desligado')
    } else {
      const { default: MqttService } = await import('App/Services/MqttService')
      MqttService.connect()
    }

    const { default: printStartupBanner } = await import('App/Utils/StartupBanner')
    await printStartupBanner()
  }

  public async shutdown () {
    // Cleanup, since app is going down
  }
}