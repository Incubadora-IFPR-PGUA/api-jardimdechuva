import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Database, { TransactionClientContract } from '@ioc:Adonis/Lucid/Database'
import { schema, rules } from '@ioc:Adonis/Core/Validator'
import { DateTime } from 'luxon'
import Automacao from 'App/Models/Automacao'
import LogService from 'App/Services/LogService'
import type { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import Escopo from 'App/Services/EscopoOrganizacao'

// Exatamente o que o AutomacaoEngineService sabe avaliar e executar
const OPERADORES = ['>', '>=', '<', '<=', '==', '!=', 'in'] as const
const TIPOS_ACAO = ['acionar_atuador'] as const
const ACOES_ATUADOR = ['ligar', 'desligar'] as const

const condicoesSchema = schema.array.optional().members(
  schema.object().members({
    tipoCondicao: schema.string.optional({ trim: true }, [rules.maxLength(50)]),
    // 'estadoAtual', 'valor' ou um campo do JSON da leitura (ex.: 'pm25', 'humidity')
    parametro: schema.string({ trim: true }, [rules.maxLength(50)]),
    operador: schema.enum(OPERADORES),
    // Para o operador 'in': lista separada por vírgula (ex.: "seco,muito_seco")
    valor: schema.string({ trim: true }, [rules.maxLength(50)]),
  })
)

const acoesSchema = schema.array.optional().members(
  schema.object().members({
    ordemExecucao: schema.number.optional(),
    tipoAcao: schema.enum(TIPOS_ACAO),
    parametros: schema.object().members({
      idAtuador: schema.number([
        rules.exists({ table: 'atuadores', column: 'id_atuador', where: { deleted_at: null } }),
      ]),
      acao: schema.enum(ACOES_ATUADOR),
    }),
  })
)

const sensorExiste = rules.exists({ table: 'sensores', column: 'id_sensor', where: { deleted_at: null } })

const camposEditaveis = {
  condicao: schema.string.optional({ trim: true }, [rules.maxLength(255)]),
  acao: schema.string.optional({ trim: true }, [rules.maxLength(255)]),
  prioridade: schema.number.optional(),
  ativa: schema.boolean.optional(),
  condicoes: condicoesSchema,
  acoes: acoesSchema,
}

const schemaCriacao = schema.create({ idSensor: schema.number([sensorExiste]), ...camposEditaveis })
const schemaAtualizacao = schema.create({ idSensor: schema.number.optional([sensorExiste]), ...camposEditaveis })

const mensagens = {
  'idSensor.required': 'Informe o sensor (idSensor)',
  'idSensor.exists': 'Sensor não encontrado',
  'condicoes.*.parametro.required': 'Informe o parâmetro da condição (ex.: estadoAtual, valor, pm25)',
  'condicoes.*.operador.enum': 'Operador inválido. Use um destes: {{ options.choices }}',
  'condicoes.*.valor.required': 'Informe o valor da condição',
  'acoes.*.tipoAcao.enum': 'Tipo de ação inválido. Use: acionar_atuador',
  'acoes.*.parametros.idAtuador.exists': 'Atuador não encontrado',
  'acoes.*.parametros.acao.enum': 'A ação do atuador deve ser "ligar" ou "desligar"',
}

type CondicaoRecebida = { tipoCondicao?: string; parametro: string; operador: string; valor: string }
type AcaoRecebida = { ordemExecucao?: number; tipoAcao: string; parametros: { idAtuador: number; acao: string } }

// A coluna "valor" é texto: aceita número no corpo e converte
function normalizarCorpo(corpo: Record<string, any>) {
  if (!Array.isArray(corpo.condicoes)) return corpo
  return {
    ...corpo,
    condicoes: corpo.condicoes.map((c: any) =>
      c && typeof c.valor === 'number' ? { ...c, valor: String(c.valor) } : c
    ),
  }
}

export default class AutomacaoController {
  /** Automações de sensores das organizações do usuário (desenvolvedor vê todas). */
  private visiveis(perfil: PerfilAcesso) {
    const query = Automacao.query().whereNull('deleted_at')
    const escopo = Escopo.visiveis(perfil)
    if (escopo !== null) query.whereIn('id_sensor', Escopo.subSensores(escopo))
    return query
  }

  /**
   * Sensor e atuadores das ações precisam estar em organizações em que o cargo dá
   * automacoes.gerenciar — e na MESMA organização (uma regra não aciona aparelho de outra).
   */
  private async validarAlcada(perfil: PerfilAcesso, idSensor: number, acoes?: AcaoRecebida[]): Promise<string | null> {
    const orgSensor = await Escopo.organizacaoDoSensor(idSensor)
    if (orgSensor === null || !Escopo.pode(perfil, 'automacoes.gerenciar', orgSensor)) {
      return 'Sensor não encontrado ou fora da sua organização.'
    }
    for (const acao of acoes ?? []) {
      const orgAtuador = await Escopo.organizacaoDoAtuador(acao.parametros.idAtuador)
      if (orgAtuador !== orgSensor) {
        return `O atuador ${acao.parametros.idAtuador} não pertence à organização do sensor.`
      }
    }
    return null
  }

  public async index({ request, response, perfilAcesso }: HttpContextContract) {
    const { idSensor } = request.qs()
    const query = this.visiveis(perfilAcesso!)
      .preload('sensor')
      .preload('condicoes')
      .preload('acoes', (q) => q.orderBy('ordem_execucao', 'asc'))
      .orderBy('prioridade', 'asc')

    if (idSensor) query.where('id_sensor', idSensor)

    return response.ok(await query)
  }

  public async store({ request, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const dados = await request.validate({
      schema: schemaCriacao,
      data: normalizarCorpo(request.all()),
      messages: mensagens,
    })

    const negado = await this.validarAlcada(perfilAcesso!, dados.idSensor, dados.acoes)
    if (negado) return response.forbidden({ message: negado })

    const idAutomacao = await Database.transaction(async (trx) => {
      const automacao = new Automacao()
      automacao.useTransaction(trx)
      automacao.idSensor = dados.idSensor
      automacao.condicao = dados.condicao ?? null
      automacao.acao = dados.acao ?? null
      automacao.prioridade = dados.prioridade ?? 1
      automacao.ativa = dados.ativa ?? true
      await automacao.save()

      await this.salvarRegras(trx, automacao.idAutomacao, dados.condicoes, dados.acoes)
      return automacao.idAutomacao
    })

    await LogService.registrar(
      usuarioLogado?.idUsuario,
      `Cadastrou a automação ID ${idAutomacao} do sensor #${dados.idSensor}`
    )

    return response.created(await this.buscar(idAutomacao))
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    await this.visiveis(perfilAcesso!).where('id_automacao', params.id).firstOrFail()
    return response.ok(await this.buscar(params.id))
  }

  public async update({ params, request, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const automacao = await this.visiveis(perfilAcesso!)
      .where('id_automacao', params.id)
      .firstOrFail()

    const dados = await request.validate({
      schema: schemaAtualizacao,
      data: normalizarCorpo(request.all()),
      messages: mensagens,
    })

    // Alçada sobre a automação atual e sobre o sensor/atuadores que ela vai usar
    let negado = await this.validarAlcada(perfilAcesso!, automacao.idSensor)
    if (!negado) {
      const acoes = dados.acoes ?? (await automacao.related('acoes').query()).map((a: any) => ({
        tipoAcao: a.tipoAcao,
        parametros: typeof a.parametros === 'string' ? JSON.parse(a.parametros) : a.parametros,
      }))
      negado = await this.validarAlcada(perfilAcesso!, dados.idSensor ?? automacao.idSensor, acoes)
    }
    if (negado) return response.forbidden({ message: negado })

    await Database.transaction(async (trx) => {
      automacao.useTransaction(trx)
      if (dados.idSensor !== undefined) automacao.idSensor = dados.idSensor
      if (dados.condicao !== undefined) automacao.condicao = dados.condicao
      if (dados.acao !== undefined) automacao.acao = dados.acao
      if (dados.prioridade !== undefined) automacao.prioridade = dados.prioridade
      if (dados.ativa !== undefined) automacao.ativa = dados.ativa
      await automacao.save()

      await this.salvarRegras(trx, automacao.idAutomacao, dados.condicoes, dados.acoes)
    })

    await LogService.registrar(usuarioLogado?.idUsuario, `Atualizou a automação ID ${automacao.idAutomacao}`)

    return response.ok(await this.buscar(automacao.idAutomacao))
  }

  public async destroy({ params, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const automacao = await this.visiveis(perfilAcesso!)
      .where('id_automacao', params.id)
      .firstOrFail()

    const negado = await this.validarAlcada(perfilAcesso!, automacao.idSensor)
    if (negado) return response.forbidden({ message: negado })

    automacao.deletedAt = DateTime.now()
    await automacao.save()

    await LogService.registrar(usuarioLogado?.idUsuario, `Removeu a automação ID ${automacao.idAutomacao}`)

    return response.noContent()
  }

  private buscar(idAutomacao: number) {
    return Automacao.query()
      .where('id_automacao', idAutomacao)
      .whereNull('deleted_at')
      .preload('sensor')
      .preload('condicoes')
      .preload('acoes', (q) => q.orderBy('ordem_execucao', 'asc'))
      .firstOrFail()
  }

  // Substitui as condições/ações quando a lista vem no corpo; sem a lista, mantém as atuais
  private async salvarRegras(
    trx: TransactionClientContract,
    idAutomacao: number,
    condicoes?: CondicaoRecebida[],
    acoes?: AcaoRecebida[]
  ) {
    if (condicoes) {
      await trx.from('condicoes_automacao').where('id_automacao', idAutomacao).delete()
      if (condicoes.length > 0) {
        await trx.table('condicoes_automacao').multiInsert(
          condicoes.map((c) => ({
            id_automacao: idAutomacao,
            tipo_condicao: c.tipoCondicao ?? null,
            parametro: c.parametro,
            operador: c.operador,
            valor: c.valor,
          }))
        )
      }
    }

    if (acoes) {
      await trx.from('acoes_automacao').where('id_automacao', idAutomacao).delete()
      if (acoes.length > 0) {
        await trx.table('acoes_automacao').multiInsert(
          acoes.map((a, i) => ({
            id_automacao: idAutomacao,
            ordem_execucao: a.ordemExecucao ?? i + 1,
            tipo_acao: a.tipoAcao,
            parametros: JSON.stringify(a.parametros), // coluna JSON sem "prepare" no model
          }))
        )
      }
    }
  }
}
