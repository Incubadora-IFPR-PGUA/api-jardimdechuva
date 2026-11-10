import mqtt, { IClientOptions } from 'mqtt'
import Env from '@ioc:Adonis/Core/Env'
import { DateTime } from 'luxon'
import Database from '@ioc:Adonis/Lucid/Database'
import Dispositivo from 'App/Models/Dispositivo'
import Sensor from 'App/Models/Sensor'
import Atuador from 'App/Models/Atuador'
import LeituraSensor from 'App/Models/LeituraSensor'
import LeituraSensorService from 'App/Services/LeituraSensorService'
import AutomacaoEngineService from 'App/Services/AutomacaoEngineService'
import { parseSensorPayload } from 'App/Utils/SensorPayloadParser'
import { CAMPO_DO_VALOR, valorDoSensor } from 'App/Utils/ChavesLeitura'

// =======================================================================
// 🧠 VARIÁVEIS DE CONTROLE GLOBAL (Evitam conflitos de concorrência)
// =======================================================================
let ultimoEstadoLampada: string | null = null
let ultimoEstadoSolenoide: string | null = null

class MqttService {
  private client: mqtt.MqttClient

  /** Há conexão ativa com o broker? Sem ela, nenhum comando chega aos dispositivos. */
  public get conectado(): boolean {
    return Boolean(this.client?.connected)
  }

  // ── Publicação Genérica ───────────────────────────────────────────────────
  // Retorna false quando não há conexão (a mensagem não é enviada)
  public publish(topico: string, payload: Record<string, unknown> | string, options?: mqtt.IClientPublishOptions): boolean {
    if (!this.client || !this.client.connected) {
      console.warn(`⚠️ [MQTT] Tentativa de publicar em "${topico}" sem conexão ativa.`)
      return false
    }

    const payloadString = typeof payload === 'string' ? payload : JSON.stringify(payload)
    this.client.publish(topico, payloadString, options ?? {}, (err) => {
      if (err) console.error(`❌ [MQTT] Falha ao publicar em ${topico}:`, err)
      else console.log(`📤 [MQTT] [${topico}]:`, payloadString)
    })
    return true
  }

  public publicar(topico: string, payload: string) {
    return this.publish(topico, payload)
  }

  public publicarComando(topico: string, payload: Record<string, unknown>, options?: mqtt.IClientPublishOptions) {
    return this.publish(topico, payload, options)
  }

  // ── Conexão e Inscrição no Broker ─────────────────────────────────────────
  public connect() {
    const brokerUrl = Env.get('MQTT_BROKER_URL', '') as string
    const username = Env.get('MQTT_USER', '') as string
    const password = Env.get('MQTT_PASSWORD', '') as string

    const options: IClientOptions = {
      username: username || undefined,
      password: password || undefined,
      clientId: `adonis_backend_${Math.random().toString(16).substring(2, 10)}`,
      reconnectPeriod: 5000,
      // verificar certificado: o certificado TLS do Mosquitto (porta 8883) venceu em 05/10/2026
      // (o do site, porta 443, foi renovado em 29/09). Por isso a validação vem DESLIGADA por padrão.
      // Depois de renovar o certificado do broker, defina MQTT_TLS_REJECT_UNAUTHORIZED=true no .env
      // ou troque o padrão abaixo para true.
      rejectUnauthorized: Env.get('MQTT_TLS_REJECT_UNAUTHORIZED', false),
    }

    console.log(`🔌 [MQTT] Conectando em ${brokerUrl} ...`)
    this.client = mqtt.connect(brokerUrl, options)

    this.client.on('connect', () => {
      console.log('✅ [MQTT] Conectado ao broker Mosquitto')

      // Inscrições + Tópicos Legados
      const topicosInscricao = [
        'jci/+/+/+/leituras',            // Leituras de qualquer sensor.
        'jci/+/+/+/status',              // Status online/offline de todas as placas
        'jci/+/+/+/atuadores/+/status',  // Confirmação de acionamento real do ESP32 (lâmpada, solenoide, etc)
        'atuador/lampada',               // Retrocompatibilidade
        'atuador/lampada/status',        // Retrocompatibilidade (status do firmware antigo da lâmpada)
        'atuador/solenoide',             // Retrocompatibilidade
        'atuador/solenoide/status',      // Retrocompatibilidade
        'sensor/solo',                   // Retrocompatibilidade
        'sensor_esp',                    // Retrocompatibilidade
        'sensor_clima',                  // Retrocompatibilidade
        'sensor/data'                    // Só gravação (antes feita pelo start/mqtt.ts)
      ]

      topicosInscricao.forEach((topico) => {
        this.client.subscribe(topico, (err) => {
          if (err) console.error(`❌ [MQTT] Falha ao subscrever ${topico}:`, err)
          else console.log(`📡 [MQTT] Escutando tópico: ${topico}`)
        })
      })
    })

    this.client.on('message', async (topic, message) => {
      try {
        const payloadString = message.toString().trim()
        console.log(`📥 [MQTT] [${topic}]:`, payloadString)

        // 1. Status / LWT (jci/org/jardim/disp/status)
        if (topic.startsWith('jci/') && topic.endsWith('/status') && !topic.includes('/atuadores/')) {
          await this.handleDispositivoStatus(topic, payloadString)
          return
        }

        // 2. Feedback de confirmação de atuador (jci/org/jardim/disp/atuadores/nome/status)
        //    e dos firmwares antigos (atuador/lampada/status, atuador/solenoide/status)
        if (topic.endsWith('/status') && (topic.includes('/atuadores/') || topic.startsWith('atuador/'))) {
          await this.handleAtuadorStatusFeedback(topic, payloadString)
          return
        }

        // 3. Sincronização Legada de Botão Manual da Lâmpada
        if (topic === 'atuador/lampada') {
          if (payloadString !== ultimoEstadoLampada) {
            console.log(`🔌 [MQTT Sync] Estado da lâmpada alterado via interface: ${payloadString}`)
            ultimoEstadoLampada = payloadString
          }
          return
        }

        // 4. Sincronização Legada da Válvula Solenoide
        if (topic === 'atuador/solenoide') {
          if (payloadString !== ultimoEstadoSolenoide) {
            console.log(`🚰 [MQTT Sync] Estado da Válvula Solenoide: ${payloadString}`)
            ultimoEstadoSolenoide = payloadString
          }
          return
        }

        // 5. sensor/data: apenas grava a leitura, sem regras automáticas (como o antigo start/mqtt.ts)
        if (topic === 'sensor/data') {
          await this.handleSensorData(topic, payloadString)
          return
        }

        // 6. Processamento de Leituras de Sensores
        let payloadJson: Record<string, unknown> = {}
        try {
          payloadJson = JSON.parse(payloadString)
        } catch {
          payloadJson = { valor: payloadString }
        }

        if (topic.startsWith('jci/') && topic.endsWith('/leituras')) {
          await this.handleLeiturasPadronizadas(topic, payloadJson)
        } else {
          await this.handleSensorDataLegado(topic, payloadJson)
        }
      } catch (err) {
        console.error('❌ [MQTT] Erro ao processar mensagem recebida:', err)
      }
    })

    this.client.on('error', (err) => {
      console.error('❌ [MQTT] Erro na conexão:', err)
    })
  }

  // ── Acionamento da Lâmpada e Gravação de Auditoria ─────────────────────────
  public async acionarLampada(idAtuador: number, ligar: boolean) {
    const atuador = await Atuador.query()
      .where('id_atuador', idAtuador)
      .preload('dispositivo')
      .firstOrFail()

    const disp = atuador.dispositivo
    // Tópico padronizado: jci/[org]/[jardim]/[identificador]/atuadores/lampada/set
    const topico = atuador.mqttTopicoComando || `${disp.mqttTopicoBase}/atuadores/lampada/set`

    const payload = {
      acao: ligar ? 'ligar' : 'desligar',
      valor: ligar ? 1 : 0,
      timestamp: new Date().toISOString()
    }

    // Publica no broker
    this.publish(topico, payload)

    // Mantém retrocompatibilidade se houver receptor escutando no canal antigo
    this.publicar('atuador/lampada', ligar ? '1' : '0')
    ultimoEstadoLampada = ligar ? '1' : '0'

    // Grava histórico de comando na tabela comandos_atuadores
    await Database.table('comandos_atuadores').insert({
      id_atuador: atuador.idAtuador,
      comando: JSON.stringify(payload),
      enviado_em: new Date()
    })

    console.log(`💡 [Comando Enviado] Lâmpada ${idAtuador} -> ${ligar ? 'LIGAR' : 'DESLIGAR'}`)
  }

  // ── Feedback do ESP32: Atualiza estado_atual na tabela atuadores ───────────
  // Aceita "1"/"0", "on"/"off", "ligado"/"desligado" e JSON com "estado" ou "valor"
  private interpretarEstadoAtuador(payloadString: string): 'LIGADO' | 'DESLIGADO' | null {
    let valor: unknown = payloadString
    try {
      const json = JSON.parse(payloadString)
      valor = typeof json === 'object' && json !== null ? json.estado ?? json.valor : json
    } catch {
      // Não é JSON: usa o texto como veio
    }

    const texto = String(valor).trim().toLowerCase()
    if (['1', 'true', 'on', 'ligado', 'ligada', 'ligar'].includes(texto)) return 'LIGADO'
    if (['0', 'false', 'off', 'desligado', 'desligada', 'desligar'].includes(texto)) return 'DESLIGADO'
    return null
  }

  private async handleAtuadorStatusFeedback(topic: string, payloadString: string) {
    try {
      const estado = this.interpretarEstadoAtuador(payloadString)
      if (!estado) {
        console.warn(`⚠️ [MQTT] Status de atuador não reconhecido em ${topic}: ${payloadString}`)
        return
      }

      // O status chega no tópico de comando trocando /set por /status
      // (firmware antigo: atuador/lampada -> atuador/lampada/status)
      const base = topic.replace(/\/status$/, '')
      const resultado = await Database.from('atuadores')
        .whereIn('mqtt_topico_comando', [`${base}/set`, base])
        .whereNull('deleted_at')
        .update({ estado_atual: estado, updated_at: new Date() })
      const atualizados = Array.isArray(resultado) ? Number(resultado[0]) : Number(resultado)

      // Atuadores com tópico fora do padrão: procura pelo MAC + nome no tópico
      if (!atualizados && topic.startsWith('jci/')) {
        const parts = topic.split('/')
        await Database.rawQuery(`
          UPDATE atuadores a
          INNER JOIN dispositivos d ON a.id_dispositivo = d.id_dispositivo
          SET a.estado_atual = ?, a.updated_at = NOW()
          WHERE d.identificador = ? AND LOWER(a.nome) LIKE ? AND a.deleted_at IS NULL
        `, [estado, parts[3], `%${parts[5]}%`])
      }

      console.log(`💡 [Atuador Status] ${base} -> ${estado}`)
    } catch (err) {
      console.error('❌ [MQTT] Erro ao atualizar status do atuador:', err)
    }
  }

  // ── Atualização do Ciclo de Vida do Dispositivo (Online / Offline / LWT) ───
  private async handleDispositivoStatus(topic: string, status: string) {
    try {
      const parts = topic.split('/')
      const identificador = parts[3] // jci/[org]/[jardim]/[identificador]/status

      const dispositivo = await Dispositivo.query()
        .where('identificador', identificador)
        .whereNull('deleted_at')
        .first()

      if (dispositivo) {
        dispositivo.status = status.toLowerCase()
        dispositivo.ultimaConexao = DateTime.now()
        await dispositivo.save()
        console.log(`📡 [Dispositivo] ${dispositivo.identificador} agora está ${dispositivo.status.toUpperCase()}`)
      }
    } catch (err) {
      console.error('❌ [MQTT] Erro ao atualizar status do dispositivo:', err)
    }
  }

  // ── Leituras Padronizadas (jci/+/+/+/leituras) ──────────────────────────────
  private async handleLeiturasPadronizadas(topic: string, payload: Record<string, unknown>) {
    try {
      const parts = topic.split('/')
      const identificador = parts[3]

      const dispositivo = await Dispositivo.query()
        .where('identificador', identificador)
        .whereNull('deleted_at')
        .preload('sensores', (q) => q.whereNull('deleted_at').preload('tipoSensor'))
        .first()

      if (!dispositivo) {
        console.warn(`⚠️ [MQTT] Dispositivo com identificador "${identificador}" não encontrado.`)
        return
      }

      dispositivo.status = 'online'
      dispositivo.ultimaConexao = DateTime.now()
      await dispositivo.save()

      for (const sensor of dispositivo.sensores) {
        // Chave do sensor no JSON (solo, clima, luz, ph, chuva, nivel, ar), pelo nome do tipo.
        // Padrão: docs/PAYLOAD-SENSORES.md
        const { chave, valor: valorSensor } = valorDoSensor(payload, sensor.tipoSensor?.nome, sensor.nome)
        const ehSolo = chave === 'solo'

        if (valorSensor !== undefined) {
          const subPayload: Record<string, unknown> = typeof valorSensor === 'object' && valorSensor !== null
            ? { ...(valorSensor as Record<string, unknown>) }
            : { valor: valorSensor }

          // Número simples ("luz": 523) também vai com o nome do campo que o Histórico reconhece
          // (lux, ph, nivel, mm); objeto sem "valor" usa esse campo como valor numérico
          const campo = chave ? CAMPO_DO_VALOR[chave] : undefined
          if (campo) {
            if (subPayload[campo] === undefined) subPayload[campo] = subPayload.valor
            if (subPayload.valor === undefined) subPayload.valor = subPayload[campo]
          }
          // O parser reconhece a leitura de solo pelo campo "tipo"
          if (ehSolo) subPayload.tipo = 'solo'

          const parsed = parseSensorPayload(subPayload, 'mqtt', topic)
          const estadoAnterior = sensor.estadoAtual

          // 1. Grava na base de dados
          await LeituraSensorService.registrar({
            idSensor: sensor.idSensor,
            valor: parsed.valor,
            estadoAtual: parsed.estadoAtual,
            valorJson: parsed.valorJson,
          })
          console.log(`✅ [MQTT] Leitura salva para o sensor "${sensor.nome}" (ID ${sensor.idSensor})`)

          // 2. Avalia o motor de automação (as regras ficam na tabela automacoes)
          await AutomacaoEngineService.avaliarLeitura(sensor.idSensor, parsed, estadoAnterior)
        }
      }
    } catch (err) {
      console.error('❌ [MQTT] Erro ao processar leitura consolidada:', err)
    }
  }

  // ── sensor/data: grava a leitura do jeito que o antigo start/mqtt.ts gravava ──
  // Sem idSensor no JSON, a leitura vai para o sensor 1 (comportamento mantido).
  private async handleSensorData(topic: string, payloadString: string) {
    try {
      const dadosSensor = JSON.parse(payloadString)
      const parsed = parseSensorPayload(dadosSensor, 'mqtt', topic)

      await LeituraSensor.create({
        idSensor: dadosSensor.idSensor || 1,
        valor: parsed.valor,
        valorJson: {
          ...parsed.valorJson,
          estadoAtualTexto: parsed.estadoAtual,
        },
      })

      console.log('✅ [MQTT] Leitura de sensor/data gravada no banco')
    } catch (err) {
      console.error('❌ [MQTT] Erro ao gravar leitura de sensor/data:', err)
    }
  }

  // ── Tratamento de Tópicos Legados ──────────────────────────────────────────
  private async handleSensorDataLegado(topic: string, payload: Record<string, unknown>) {
    try {
      const parsed = parseSensorPayload(payload, 'mqtt', topic)

      const sensor = await Sensor.query()
        .whereNull('deleted_at')
        .where('mqtt_topico_leitura', topic)
        .first()

      if (!sensor) return

      const estadoAnterior = sensor.estadoAtual
      await LeituraSensorService.registrar({
        idSensor: sensor.idSensor,
        valor: parsed.valor,
        estadoAtual: parsed.estadoAtual,
        valorJson: parsed.valorJson,
      })

      await AutomacaoEngineService.avaliarLeitura(sensor.idSensor, parsed, estadoAnterior)
    } catch (err) {
      console.error('❌ [MQTT] Erro ao tratar leitura legada:', err)
    }
  }
}

export default new MqttService()