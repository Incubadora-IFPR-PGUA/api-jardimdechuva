import { BaseCommand, args } from '@adonisjs/core/build/standalone'

/**
 * Liga um ESP32 ao dispositivo cadastrado: grava o MAC como identificador e reescreve os
 * tópicos MQTT do dispositivo, dos seus sensores e atuadores (jci/<org>/<jardim>/<MAC>/...).
 * Também ativa as automações dos sensores desse dispositivo, que passam a valer a partir daí.
 *
 * Uso: node ace dispositivos:vincular-mac 4 A4:CF:12:8B:9C:01
 */
export default class VincularMac extends BaseCommand {
  public static commandName = 'dispositivos:vincular-mac'
  public static description = 'Grava o MAC do ESP32 no dispositivo e atualiza os tópicos MQTT (jci/<org>/<jardim>/<MAC>)'

  public static settings = {
    loadApp: true,
    stayAlive: false,
  }

  @args.string({ description: 'ID do dispositivo (tela Dispositivos)' })
  public idDispositivo: string

  @args.string({ description: 'MAC mostrado no Monitor Serial do ESP32, ex.: A4:CF:12:8B:9C:01' })
  public mac: string

  public async run() {
    const { default: Database } = await import('@ioc:Adonis/Lucid/Database')
    const { normalizarMac, slugAtuador, topicoBase } = await import('App/Utils/TopicosMqtt')

    const mac = normalizarMac(this.mac)
    if (!mac) {
      this.logger.error(`MAC inválido: "${this.mac}". Use o formato A4:CF:12:8B:9C:01`)
      this.exitCode = 1
      return
    }

    const id = Number(this.idDispositivo)
    const dispositivo = await Database.from('dispositivos as d')
      .join('jardins as j', 'j.id_jardim', 'd.id_jardim')
      .where('d.id_dispositivo', id)
      .select('d.id_dispositivo', 'd.nome', 'd.deleted_at', 'd.id_jardim', 'j.id_organizacao')
      .first()

    if (!dispositivo) {
      this.logger.error(`Dispositivo ${this.idDispositivo} não encontrado`)
      this.exitCode = 1
      return
    }
    if (dispositivo.deleted_at) {
      this.logger.error(`O dispositivo ${id} (${dispositivo.nome}) está removido; restaure-o antes de vincular`)
      this.exitCode = 1
      return
    }

    const outro = await Database.from('dispositivos').where('identificador', mac).whereNot('id_dispositivo', id).first()
    if (outro) {
      this.logger.error(`O MAC ${mac} já pertence ao dispositivo ${outro.id_dispositivo} (${outro.nome})`)
      this.exitCode = 1
      return
    }

    const base = topicoBase(dispositivo.id_organizacao, dispositivo.id_jardim, mac)
    const agora = new Date()

    const resumo = await Database.transaction(async (trx) => {
      await trx.from('dispositivos').where('id_dispositivo', id)
        .update({ identificador: mac, mqtt_topico_base: base, updated_at: agora })

      const sensores = await trx.from('sensores').where('id_dispositivo', id).whereNull('deleted_at').select('id_sensor', 'nome')
      if (sensores.length > 0) {
        // Estado zerado: a 1ª leitura da placa vinculada conta como mudança e já dispara as automações
        await trx.from('sensores').where('id_dispositivo', id).whereNull('deleted_at')
          .update({ mqtt_topico_leitura: `${base}/leituras`, estado_atual: null, updated_at: agora })
      }

      const atuadores = await trx.from('atuadores').where('id_dispositivo', id).whereNull('deleted_at').select('id_atuador', 'nome')
      const topicosAtuadores: string[] = []
      for (const atuador of atuadores) {
        const topico = `${base}/atuadores/${slugAtuador(atuador.nome || `atuador_${atuador.id_atuador}`)}/set`
        await trx.from('atuadores').where('id_atuador', atuador.id_atuador).update({ mqtt_topico_comando: topico, updated_at: agora })
        topicosAtuadores.push(`atuador ${atuador.id_atuador} "${atuador.nome}": ${topico}`)
      }

      // Automações dos sensores desta placa passam a valer agora que ela publica nos tópicos novos
      const idsSensores = sensores.map((s) => s.id_sensor)
      const ativadas = idsSensores.length === 0 ? 0 : await trx.from('automacoes')
        .whereIn('id_sensor', idsSensores)
        .whereNull('deleted_at')
        .where('ativa', false)
        .update({ ativa: true })

      return { sensores, topicosAtuadores, ativadas: Array.isArray(ativadas) ? Number(ativadas[0]) : Number(ativadas) }
    })

    this.logger.success(`Dispositivo ${id} (${dispositivo.nome}) vinculado ao MAC ${mac}`)
    this.logger.info(`Tópico base: ${base}`)
    for (const sensor of resumo.sensores) {
      this.logger.info(`sensor ${sensor.id_sensor} "${sensor.nome}": ${base}/leituras`)
    }
    for (const linha of resumo.topicosAtuadores) {
      this.logger.info(linha)
    }
    if (resumo.ativadas > 0) {
      this.logger.info(`${resumo.ativadas} automação(ões) ativada(s)`)
    }
  }
}
