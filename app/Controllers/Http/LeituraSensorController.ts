import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import { schema, rules } from '@ioc:Adonis/Core/Validator'
import LeituraSensor from 'App/Models/LeituraSensor'
import LeituraSensorService from 'App/Services/LeituraSensorService'
import { parseSensorPayload } from 'App/Utils/SensorPayloadParser'
import type { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import Escopo from 'App/Services/EscopoOrganizacao'

export default class LeituraSensorController {
  /** Leituras de sensores das organizações do usuário (desenvolvedor vê todas). */
  private visiveis(perfil: PerfilAcesso) {
    const query = LeituraSensor.query()
    const escopo = Escopo.visiveis(perfil)
    if (escopo !== null) query.whereIn('id_sensor', Escopo.subSensores(escopo))
    return query
  }

  public async index({ request, response, perfilAcesso }: HttpContextContract) {
    const { idSensor, limit = 100 } = request.qs()
    const query = this.visiveis(perfilAcesso!)
      .preload('sensor', (q) => q.preload('tipoSensor'))
      .orderBy('data_hora', 'desc')
      .limit(Number(limit) || 100)

    if (idSensor) query.where('id_sensor', idSensor)

    return response.ok(await query)
  }

  public async store({ request, response }: HttpContextContract) {
    const { idSensor, valor, valorJson } = await request.validate({
      schema: schema.create({
        idSensor: schema.number([rules.exists({ table: 'sensores', column: 'id_sensor' })]),
        valor: schema.number.optional(),
        valorJson: schema.object.optional().anyMembers(),
      }),
    })

    const leitura = await LeituraSensorService.registrar({ idSensor, valor, valorJson })
    return response.created(leitura)
  }

  /**
   * Registra leitura do sensor de chuva (testes via API / front).
   * POST /api/v1/leituras/chuva
   */
  public async registrarChuva({ request, response }: HttpContextContract) {
    const body = await request.validate({
      schema: schema.create({
        idSensor: schema.number([rules.exists({ table: 'sensores', column: 'id_sensor' })]),
        valor: schema.number.optional(),
        mm: schema.number.optional(),
        chovendo: schema.boolean.optional(),
        raw: schema.number.optional(),
      }),
      messages: {
        'idSensor.required': 'Informe o id do sensor de chuva (idSensor)',
        'idSensor.exists': 'Sensor não encontrado',
      },
    })

    const valor = body.valor ?? body.mm ?? body.raw ?? null
    const chovendo = body.chovendo ?? (valor !== null && valor > 0)

    const leitura = await LeituraSensorService.registrar({
      idSensor: body.idSensor,
      valor,
      estadoAtual: chovendo ? 'chovendo' : 'seco',
      valorJson: {
        tipo: 'chuva',
        chovendo,
        mm: valor,
        raw: body.raw ?? valor,
        origem: 'api',
        recebidoEm: new Date().toISOString(),
      },
    })

    return response.created({
      mensagem: 'Leitura de chuva registrada',
      leitura,
    })
  }

  /**
   * Registra leitura de umidade + temperatura (testes via API).
   * POST /api/v1/leituras/clima
   */
  public async registrarClima({ request, response }: HttpContextContract) {
    const body = await request.validate({
      schema: schema.create({
        idSensor: schema.number([rules.exists({ table: 'sensores', column: 'id_sensor' })]),
        humidity: schema.number(),
        temperature: schema.number(),
      }),
      messages: {
        'humidity.required': 'Informe humidity (umidade %)',
        'temperature.required': 'Informe temperature (°C)',
      },
    })

    const parsed = parseSensorPayload(
      { humidity: body.humidity, temperature: body.temperature },
      'api'
    )

    const leitura = await LeituraSensorService.registrar({
      idSensor: body.idSensor,
      valor: parsed.valor,
      estadoAtual: parsed.estadoAtual,
      valorJson: parsed.valorJson,
    })

    return response.created({
      mensagem: 'Leitura de umidade/temperatura registrada',
      leitura,
    })
  }

  /**
   * Obtém leituras formatadas de sensores de chuva para visualização/gráficos.
   * GET /api/v1/leituras/chuva
   */
  public async obterChuva({ request, response, perfilAcesso }: HttpContextContract) {
    const { idSensor, dataInicio, dataFim, limit = 100 } = request.qs()

    const query = this.visiveis(perfilAcesso!)
      .preload('sensor', (q) => q.preload('tipoSensor'))
      .where((q) => {
        q.whereRaw("JSON_UNQUOTE(JSON_EXTRACT(valor_json, '$.tipo')) = ?", ['chuva'])
          .orWhereHas('sensor', (sensorQuery) => {
            sensorQuery.whereHas('tipoSensor', (tipoQuery) => {
              tipoQuery.where('nome', 'like', '%chuva%')
            })
          })
      })
      .orderBy('data_hora', 'desc')
      .limit(Number(limit) || 100)

    if (idSensor) {
      query.where('id_sensor', idSensor)
    }

    if (dataInicio) {
      query.where('data_hora', '>=', dataInicio)
    }

    if (dataFim) {
      query.where('data_hora', '<=', dataFim)
    }

    const leituras = await query

    const formatadas = leituras.map((leitura) => {
      const json = (leitura.valorJson as Record<string, any>) || {}
      return {
        idLeitura: leitura.idLeitura,
        idSensor: leitura.idSensor,
        sensorNome: leitura.sensor?.nome || null,
        valor: leitura.valor,
        deltaV: json.deltaV ?? json.delta_v ?? json.raw ?? leitura.valor,
        status: json.status ?? (json.chovendo ? 'chovendo' : 'seco'),
        chovendo: json.chovendo ?? (json.status === 'chuva' || (leitura.valor !== null && leitura.valor > 0)),
        dataHora: leitura.dataHora,
      }
    })

    return response.ok(formatadas)
  }

  /**
   * Obtém leituras formatadas de clima (temperatura e umidade) para visualização/gráficos.
   * GET /api/v1/leituras/clima
   */
  public async obterClima({ request, response, perfilAcesso }: HttpContextContract) {
    const { idSensor, dataInicio, dataFim, limit = 100 } = request.qs()

    const query = this.visiveis(perfilAcesso!)
      .preload('sensor', (q) => q.preload('tipoSensor'))
      .where((q) => {
        q.whereRaw("JSON_UNQUOTE(JSON_EXTRACT(valor_json, '$.tipo')) = ?", ['clima'])
          .orWhereHas('sensor', (sensorQuery) => {
            sensorQuery.whereHas('tipoSensor', (tipoQuery) => {
              tipoQuery.where('nome', 'like', '%clima%')
                .orWhere('nome', 'like', '%dht%')
                .orWhere('nome', 'like', '%temperatura%')
                .orWhere('nome', 'like', '%umidade%')
            })
          })
      })
      .orderBy('data_hora', 'desc')
      .limit(Number(limit) || 100)

    if (idSensor) {
      query.where('id_sensor', idSensor)
    }

    if (dataInicio) {
      query.where('data_hora', '>=', dataInicio)
    }

    if (dataFim) {
      query.where('data_hora', '<=', dataFim)
    }

    const leituras = await query

    const formatadas = leituras.map((leitura) => {
      const json = (leitura.valorJson as Record<string, any>) || {}
      return {
        idLeitura: leitura.idLeitura,
        idSensor: leitura.idSensor,
        sensorNome: leitura.sensor?.nome || null,
        temperature: json.temperature ?? json.temperatura ?? leitura.valor,
        humidity: json.humidity ?? json.umidade ?? null,
        dataHora: leitura.dataHora,
      }
    })

    return response.ok(formatadas)
  }

  /**
   * Registra leitura de qualidade do ar (pm25 e/ou pm10).
   * POST /api/v1/leituras/ar
   */
  public async registrarAr({ request, response }: HttpContextContract) {
    const body = await request.validate({
      schema: schema.create({
        idSensor: schema.number([rules.exists({ table: 'sensores', column: 'id_sensor' })]),
        pm25: schema.number.optional(),
        pm10: schema.number.optional(),
      }),
      messages: {
        'idSensor.required': 'Informe o id do sensor de ar (idSensor)',
        'idSensor.exists': 'Sensor não encontrado',
      },
    })

    const parsed = parseSensorPayload(
      { pm25: body.pm25, pm10: body.pm10 },
      'api'
    )

    const leitura = await LeituraSensorService.registrar({
      idSensor: body.idSensor,
      valor: parsed.valor,
      estadoAtual: parsed.estadoAtual,
      valorJson: parsed.valorJson,
    })

    return response.created({
      mensagem: 'Leitura de qualidade do ar registrada',
      leitura,
    })
  }

  /**
   * Obtém leituras formatadas de qualidade do ar para visualização/gráficos.
   * GET /api/v1/leituras/ar
   */
  public async obterAr({ request, response, perfilAcesso }: HttpContextContract) {
    const { idSensor, dataInicio, dataFim, limit = 100 } = request.qs()

    const query = this.visiveis(perfilAcesso!)
      .preload('sensor', (q) => q.preload('tipoSensor'))
      .where((q) => {
        // Dados novos: campo tipo = 'ar' gravado pelo parser
        q.whereRaw("JSON_UNQUOTE(JSON_EXTRACT(valor_json, '$.tipo')) = ?", ['ar'])
          // Dados legados do ESP32: JSON com pm25 ou pm10 mas sem campo tipo
          .orWhereRaw("JSON_EXTRACT(valor_json, '$.pm25') IS NOT NULL")
          .orWhereRaw("JSON_EXTRACT(valor_json, '$.pm10') IS NOT NULL")
          // Fallback por tipo de sensor cadastrado
          .orWhereHas('sensor', (sensorQuery) => {
            sensorQuery.whereHas('tipoSensor', (tipoQuery) => {
              tipoQuery
                .where('nome', 'like', '%pm25%')
                .orWhere('nome', 'like', '%pm10%')
                .orWhere('nome', 'like', '%qualidade%')
                .orWhere('nome', 'like', '%partícula%')
            })
          })
      })
      .orderBy('data_hora', 'desc')
      .limit(Number(limit) || 100)


    if (idSensor) {
      query.where('id_sensor', idSensor)
    }

    if (dataInicio) {
      query.where('data_hora', '>=', dataInicio)
    }

    if (dataFim) {
      query.where('data_hora', '<=', dataFim)
    }

    const leituras = await query

    const formatadas = leituras.map((leitura) => {
      const json = (leitura.valorJson as Record<string, any>) || {}
      const pm25Val: number | null = json.pm25 ?? json.pm2_5 ?? null
      const pm10Val: number | null = json.pm10 ?? null
      const iaq = pm25Val ?? pm10Val

      let qualidade: string | null = null
      if (iaq !== null) {
        if (iaq <= 12) qualidade = 'bom'
        else if (iaq <= 35.4) qualidade = 'moderado'
        else if (iaq <= 55.4) qualidade = 'insalubre_grupos_sensiveis'
        else if (iaq <= 150.4) qualidade = 'insalubre'
        else if (iaq <= 250.4) qualidade = 'muito_insalubre'
        else qualidade = 'perigoso'
      }

      return {
        idLeitura: leitura.idLeitura,
        idSensor: leitura.idSensor,
        sensorNome: leitura.sensor?.nome || null,
        pm25: pm25Val,
        pm10: pm10Val,
        qualidade,
        dataHora: leitura.dataHora,
      }
    })

    return response.ok(formatadas)
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    const leitura = await this.visiveis(perfilAcesso!)
      .where('id_leitura', params.id)
      .preload('sensor', (q) => q.preload('tipoSensor'))
      .firstOrFail()
    return response.ok(leitura)
  }

  public async update({ params, request, response }: HttpContextContract) {
    const leitura = await LeituraSensor.findOrFail(params.id)
    leitura.merge(request.only(['valor', 'valorJson']))
    await leitura.save()
    return response.ok(leitura)
  }

  public async destroy({ params, response }: HttpContextContract) {
    const leitura = await LeituraSensor.findOrFail(params.id)
    await leitura.delete()
    return response.noContent()
  }
}
