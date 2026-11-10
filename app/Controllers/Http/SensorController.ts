import { DateTime } from 'luxon'
import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Database from '@ioc:Adonis/Lucid/Database'
import Sensor from 'App/Models/Sensor'
import TipoSensor from 'App/Models/TipoSensor'
import ConfiguracaoSensor from 'App/Models/ConfiguracaoSensor'
import LogService from 'App/Services/LogService'
import type { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import Escopo from 'App/Services/EscopoOrganizacao'

/** Sensores das organizações do usuário (desenvolvedor vê todos). */
export default class SensorController {
  private visiveis(perfil: PerfilAcesso) {
    const query = Sensor.query().whereNull('deleted_at')
    const escopo = Escopo.visiveis(perfil)
    if (escopo !== null) query.whereIn('id_dispositivo', Escopo.subDispositivos(escopo))
    return query
  }

  /** O cargo permite gerenciar sensores no dispositivo informado? */
  private async podeNoDispositivo(perfil: PerfilAcesso, idDispositivo: number) {
    const idOrganizacao = await Escopo.organizacaoDoDispositivo(idDispositivo)
    return idOrganizacao !== null && Escopo.pode(perfil, 'sensores.gerenciar', idOrganizacao)
  }

  public async index({ response, perfilAcesso }: HttpContextContract) {
    const sensores = await this.visiveis(perfilAcesso!)
      // jardim.id_organizacao: o front filtra sensores por organização (ex.: lançar alerta)
      .preload('dispositivo', (q) => q.preload('jardim'))
      .preload('tipoSensor')
      .preload('configuracao')

    return response.ok(sensores)
  }

  public async store({ request, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const body = request.all()
    const adminLogado = usuarioLogado

    if (!(await this.podeNoDispositivo(perfilAcesso!, Number(body.idDispositivo || body.id_dispositivo)))) {
      return response.forbidden({ message: 'Dispositivo não encontrado ou fora da sua organização.' })
    }

    const trx = await Database.transaction()

    try {
      // 1. Criação do registro na tabela 'sensores'
      const sensor = new Sensor()
      sensor.useTransaction(trx)
      sensor.idDispositivo = Number(body.idDispositivo || body.id_dispositivo)
      sensor.idTipoSensor = Number(body.idTipoSensor || body.id_tipo_sensor)
      sensor.nome = String(body.nome).trim()
      sensor.mqttTopicoLeitura = String(body.mqttTopicoLeitura || body.mqtt_topico_leitura).trim()
      sensor.imagemUrl = body.imagemUrl || body.imagem_url || null
      sensor.localizacao = body.localizacao || null

      // Modo de leitura e timeout de conexão: o que vier no corpo, senão o padrão do tipo de sensor
      const tipo = await TipoSensor.find(sensor.idTipoSensor, { client: trx })
      const modoLeitura = body.modoLeitura ?? body.modo_leitura
      const timeout = body.timeoutConexaoSegundos ?? body.timeout_conexao_segundos
      sensor.modoLeitura = modoLeitura ?? tipo?.modoLeituraPadrao ?? 'rotineiro'
      sensor.timeoutConexaoSegundos = timeout !== undefined && timeout !== null && timeout !== ''
        ? Number(timeout)
        : tipo?.timeoutConexaoPadraoSegundos ?? null
      await sensor.save()

      // 2. Extração segura dos campos de configuracoes_sensores
      const parseNum = (v: any) => {
        if (v === '' || v === null || v === undefined) return null
        const n = Number(String(v).replace(',', '.'))
        return isNaN(n) ? null : n
      }

      const intervalo = body.intervaloLeitura ?? body.intervalo_leitura
      const valorMin = parseNum(body.valorMin ?? body.valor_min)
      const valorMax = parseNum(body.valorMax ?? body.valor_max)
      const alerta = body.alertaAtivo ?? body.alerta_ativo

      const config = new ConfiguracaoSensor()
      config.useTransaction(trx)
      config.idSensor = sensor.idSensor
      config.intervaloLeitura = intervalo !== undefined && intervalo !== '' && intervalo !== null ? Number(intervalo) : 60
      config.valorMin = valorMin
      config.valorMax = valorMax
      config.alertaAtivo = alerta !== undefined ? Boolean(Number(alerta)) : true
      await config.save()

      // 3. Registro de auditoria em logs_sistema
      await LogService.registrar(
        adminLogado?.idUsuario || adminLogado?.idUsuario,
        `Cadastrou o sensor "${sensor.nome}" (ID: ${sensor.idSensor}) vinculado à placa #${sensor.idDispositivo}`,
        trx
      )

      await trx.commit()

      await sensor.load('configuracao')
      await sensor.load('dispositivo')
      await sensor.load('tipoSensor')

      return response.created(sensor)
    } catch (error) {
      await trx.rollback()
      console.error('❌ [SensorController.store] Erro ao criar sensor:', error)
      return response.badRequest({
        message: 'Erro ao criar sensor e configurações.',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    const sensor = await this.visiveis(perfilAcesso!)
      .where('id_sensor', params.id)
      .preload('dispositivo')
      .preload('tipoSensor')
      .preload('configuracao')
      .preload('automacoes')
      .preload('alertas')
      .firstOrFail()

    return response.ok(sensor)
  }

  public async update({ params, request, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const sensor = await this.visiveis(perfilAcesso!)
      .where('id_sensor', params.id)
      .preload('configuracao')
      .firstOrFail()

    const body = request.all()

    // Precisa poder gerenciar no dispositivo atual e, se trocar, também no novo
    const destino = Number(body.idDispositivo || body.id_dispositivo) || sensor.idDispositivo
    if (
      !(await this.podeNoDispositivo(perfilAcesso!, sensor.idDispositivo)) ||
      !(await this.podeNoDispositivo(perfilAcesso!, destino))
    ) {
      return response.forbidden({ message: 'Seu cargo nesta organização não permite alterar o sensor.' })
    }
    const adminLogado = usuarioLogado
    const trx = await Database.transaction()

    try {
      sensor.useTransaction(trx)
      const alteracoes: string[] = []

      // ── 1. Campos da tabela 'sensores' ──────────────────────────
      if (body.nome !== undefined && body.nome.trim() !== sensor.nome) {
        alteracoes.push(`nome de "${sensor.nome}" para "${body.nome.trim()}"`)
        sensor.nome = String(body.nome).trim()
      }

      const novoLocal = body.localizacao?.trim() || null
      if (body.localizacao !== undefined && novoLocal !== sensor.localizacao) {
        alteracoes.push(`localização de "${sensor.localizacao || 'não definida'}" para "${novoLocal || 'vazia'}"`)
        sensor.localizacao = novoLocal
      }

      const novoDispositivo = Number(body.idDispositivo || body.id_dispositivo)
      if (novoDispositivo && novoDispositivo !== sensor.idDispositivo) {
        alteracoes.push(`dispositivo vinculado para #${novoDispositivo}`)
        sensor.idDispositivo = novoDispositivo
      }

      const novoTipo = Number(body.idTipoSensor || body.id_tipo_sensor)
      if (novoTipo && novoTipo !== sensor.idTipoSensor) {
        alteracoes.push(`tipo de sensor para #${novoTipo}`)
        sensor.idTipoSensor = novoTipo
      }

      if (body.mqttTopicoLeitura && body.mqttTopicoLeitura.trim() !== sensor.mqttTopicoLeitura) {
        alteracoes.push(`tópico MQTT para "${body.mqttTopicoLeitura.trim()}"`)
        sensor.mqttTopicoLeitura = String(body.mqttTopicoLeitura).trim()
      }

      if (body.imagemUrl !== undefined) sensor.imagemUrl = body.imagemUrl || null
      if (body.estadoAtual !== undefined) sensor.estadoAtual = body.estadoAtual
      if (body.valorAtual !== undefined) sensor.valorAtual = body.valorAtual

      const novoModo = body.modoLeitura ?? body.modo_leitura
      if (novoModo !== undefined && novoModo !== sensor.modoLeitura) {
        alteracoes.push(`modo de leitura para "${novoModo}"`)
        sensor.modoLeitura = novoModo
      }

      const novoTimeout = body.timeoutConexaoSegundos ?? body.timeout_conexao_segundos
      if (novoTimeout !== undefined) {
        const timeout = novoTimeout === null || novoTimeout === '' ? null : Number(novoTimeout)
        if (timeout !== sensor.timeoutConexaoSegundos) {
          alteracoes.push(`timeout de conexão para ${timeout ?? 'o padrão do tipo'}`)
          sensor.timeoutConexaoSegundos = timeout
        }
      }

      await sensor.save()

      // ── 2. Campos da tabela 'configuracoes_sensores' ────────────
      const parseNum = (v: any) => {
        if (v === '' || v === null || v === undefined) return null
        const n = Number(String(v).replace(',', '.'))
        return isNaN(n) ? null : n
      }

      const cfgAtual = sensor.configuracao
      const novoIntervalo = body.intervaloLeitura !== undefined 
        ? (body.intervaloLeitura !== '' ? Number(body.intervaloLeitura) : 60)
        : (cfgAtual?.intervaloLeitura ?? 60)

      const novoMin = body.valorMin !== undefined ? parseNum(body.valorMin) : (cfgAtual?.valorMin ?? null)
      const novoMax = body.valorMax !== undefined ? parseNum(body.valorMax) : (cfgAtual?.valorMax ?? null)
      const novoAlerta = body.alertaAtivo !== undefined 
        ? Boolean(Number(body.alertaAtivo)) 
        : (cfgAtual?.alertaAtivo ?? true)

      // Compara se houve alteração real nas configurações
      const alterouConfig = !cfgAtual ||
        Number(cfgAtual.intervaloLeitura) !== Number(novoIntervalo) ||
        Number(cfgAtual.valorMin) !== Number(novoMin) ||
        Number(cfgAtual.valorMax) !== Number(novoMax) ||
        Boolean(cfgAtual.alertaAtivo) !== Boolean(novoAlerta)

      if (alterouConfig) {
        await ConfiguracaoSensor.updateOrCreate(
          { idSensor: sensor.idSensor },
          {
            intervaloLeitura: novoIntervalo,
            valorMin: novoMin,
            valorMax: novoMax,
            alertaAtivo: novoAlerta,
          },
          { client: trx }
        )

        alteracoes.push(`configurações [min: ${novoMin ?? 'n/d'}, max: ${novoMax ?? 'n/d'}, intervalo: ${novoIntervalo}s]`)
      }

      // ── 3. Gravação do Log apenas se houve mudanças ─────────────
      if (alteracoes.length > 0) {
        await LogService.registrar(
          adminLogado?.idUsuario || adminLogado?.idUsuario,
          `Atualizou o sensor "${sensor.nome}" (ID: ${sensor.idSensor}). Alterou: ${alteracoes.join(', ')}`,
          trx
        )
      }

      await trx.commit()

      await sensor.load('configuracao')
      await sensor.load('dispositivo')
      await sensor.load('tipoSensor')

      return response.ok(sensor)
    } catch (error) {
      await trx.rollback()
      console.error('❌ [SensorController.update] Erro ao atualizar sensor:', error)
      return response.badRequest({
        message: 'Erro ao atualizar sensor e configurações.',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  public async destroy({ params, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const sensor = await this.visiveis(perfilAcesso!).where('id_sensor', params.id).firstOrFail()
    if (!(await this.podeNoDispositivo(perfilAcesso!, sensor.idDispositivo))) {
      return response.forbidden({ message: 'Seu cargo nesta organização não permite remover o sensor.' })
    }
    const adminLogado = usuarioLogado
    const trx = await Database.transaction()

    try {
      sensor.useTransaction(trx)
      sensor.deletedAt = DateTime.now()
      await sensor.save()

      // Registro de auditoria em logs_sistema
      await LogService.registrar(
        adminLogado?.idUsuario || adminLogado?.idUsuario,
        `Removeu/Desativou o sensor "${sensor.nome}" (ID: ${sensor.idSensor})`,
        trx
      )

      await trx.commit()
      return response.noContent()
    } catch (error) {
      await trx.rollback()
      console.error('❌ [SensorController.destroy] Erro ao remover sensor:', error)
      return response.badRequest({
        message: 'Erro ao remover sensor.',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
}