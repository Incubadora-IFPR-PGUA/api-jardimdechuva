import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Database from '@ioc:Adonis/Lucid/Database'
import Organizacao from 'App/Models/Organizacao'
import LogService from 'App/Services/LogService'
import Escopo from 'App/Services/EscopoOrganizacao'
import { DateTime } from 'luxon'

/** Valores aceitos pela coluna organizacoes.tipo (enum no banco) */
export const TIPOS_ORGANIZACAO = ['empresa', 'instituicao_ensino', 'ong', 'orgao_publico', 'pessoa_fisica'] as const

/** Campo do model -> [nome no corpo em snake_case, tamanho máximo da coluna] */
const CAMPOS_TEXTO: Record<string, [string, number]> = {
  nome: ['nome', 150],
  documento: ['documento', 18],
  email: ['email', 150],
  telefone: ['telefone', 20],
  endereco: ['endereco', 255],
  cidade: ['cidade', 100],
  estado: ['estado', 2],
  cep: ['cep', 9],
  logoUrl: ['logo_url', 255],
}

type DadosOrganizacao = Partial<{
  nome: string
  documento: string | null
  tipo: string
  email: string | null
  telefone: string | null
  endereco: string | null
  cidade: string | null
  estado: string | null
  cep: string | null
  logoUrl: string | null
  idPlano: number | null
  ativo: boolean
}>

export default class OrganizacaoController {
  /**
   * Lê o corpo (camelCase ou snake_case), troca texto vazio por null — "documento" é UNIQUE,
   * e dois "" colidem — e valida tipo, tamanhos e plano. Só devolve os campos enviados.
   */
  private async lerCorpo(request: HttpContextContract['request'], criando: boolean) {
    const body = request.all()
    const dados: DadosOrganizacao = {}
    const erros: string[] = []

    for (const [campo, [snake, max]] of Object.entries(CAMPOS_TEXTO)) {
      const bruto = body[campo] !== undefined ? body[campo] : body[snake]
      if (bruto === undefined) continue
      const texto = bruto === null ? '' : String(bruto).trim()
      if (texto.length > max) erros.push(`"${campo}" aceita no máximo ${max} caracteres.`)
      dados[campo as keyof DadosOrganizacao] = (texto === '' ? null : texto) as never
    }

    if (dados.estado) dados.estado = dados.estado.toUpperCase()
    if (dados.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) erros.push('E-mail inválido.')

    if (criando || dados.nome !== undefined) {
      if (!dados.nome) erros.push('O nome da organização é obrigatório.')
    } else {
      delete dados.nome
    }

    if (body.tipo !== undefined) {
      if (!TIPOS_ORGANIZACAO.includes(body.tipo)) {
        erros.push(`Tipo inválido. Use: ${TIPOS_ORGANIZACAO.join(', ')}.`)
      } else {
        dados.tipo = body.tipo
      }
    }

    const plano = body.idPlano !== undefined ? body.idPlano : body.id_plano
    if (plano !== undefined) {
      dados.idPlano = plano === null || plano === '' ? null : Number(plano)
      if (dados.idPlano !== null) {
        const existe = await Database.from('planos').where('id_plano', dados.idPlano).first()
        if (!existe) erros.push('Plano não encontrado.')
      }
    }

    if (body.ativo !== undefined) {
      dados.ativo = body.ativo === true || body.ativo === 1 || body.ativo === '1' || body.ativo === 'true'
    }

    return { dados, erros }
  }

  /** Mensagem amigável para documento repetido (coluna UNIQUE) */
  private erroDoBanco(error: any) {
    if (error?.code === 'ER_DUP_ENTRY') return 'Já existe uma organização com este documento (CNPJ/CPF).'
    return null
  }

  public async index({ request, response, perfilAcesso }: HttpContextContract) {
    const page = request.input('page', 1)
    const limit = request.input('limit', 50)

    const query = Organizacao.query().whereNull('deleted_at').preload('plano').orderBy('nome', 'asc')
    const escopo = Escopo.visiveis(perfilAcesso!)
    if (escopo !== null) query.whereIn('id_organizacao', escopo.length ? escopo : [-1])

    const organizacoes = await query.paginate(page, limit)
    return response.ok({ data: organizacoes, message: 'Organizações listadas com sucesso', status: 200 })
  }

  public async store({ request, response, usuarioLogado }: HttpContextContract) {
    const { dados, erros } = await this.lerCorpo(request, true)
    if (erros.length) return response.unprocessableEntity({ message: erros.join(' '), erros })

    try {
      const organizacao = await Organizacao.create(dados)
      await LogService.registrar(usuarioLogado?.idUsuario, `Cadastrou a organização "${organizacao.nome}" (ID: ${organizacao.idOrganizacao})`)
      return response.created({ data: organizacao, message: 'Organização criada com sucesso', status: 201 })
    } catch (error) {
      const msg = this.erroDoBanco(error)
      if (msg) return response.unprocessableEntity({ message: msg })
      throw error
    }
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    const escopo = Escopo.visiveis(perfilAcesso!)
    if (!Escopo.contem(escopo, Number(params.id))) {
      return response.notFound({ message: 'Organização não encontrada.' })
    }

    const organizacao = await Organizacao.query()
      .where('id_organizacao', params.id)
      .whereNull('deleted_at')
      .preload('plano')
      .preload('jardins', (q) => q.whereNull('deleted_at'))
      .firstOrFail()
    return response.ok({ data: organizacao, message: 'Organização encontrada', status: 200 })
  }

  public async update({ params, request, response, usuarioLogado }: HttpContextContract) {
    const organizacao = await Organizacao.query()
      .where('id_organizacao', params.id)
      .whereNull('deleted_at')
      .firstOrFail()

    const { dados, erros } = await this.lerCorpo(request, false)
    if (erros.length) return response.unprocessableEntity({ message: erros.join(' '), erros })

    try {
      organizacao.merge(dados)
      await organizacao.save()
    } catch (error) {
      const msg = this.erroDoBanco(error)
      if (msg) return response.unprocessableEntity({ message: msg })
      throw error
    }

    await LogService.registrar(usuarioLogado?.idUsuario, `Atualizou a organização "${organizacao.nome}" (ID: ${organizacao.idOrganizacao})`)
    await organizacao.load('plano')
    return response.ok({ data: organizacao, message: 'Organização atualizada com sucesso', status: 200 })
  }

  public async destroy({ params, response, usuarioLogado }: HttpContextContract) {
    const organizacao = await Organizacao.query()
      .where('id_organizacao', params.id)
      .whereNull('deleted_at')
      .firstOrFail()
    organizacao.deletedAt = DateTime.now()
    await organizacao.save()

    await LogService.registrar(usuarioLogado?.idUsuario, `Removeu a organização "${organizacao.nome}" (ID: ${organizacao.idOrganizacao})`)
    return response.ok({ data: null, message: 'Organização removida com sucesso', status: 200 })
  }

  /** Vincula (ou troca o cargo, se já vinculado) um usuário à organização */
  public async vincularUsuario({ params, request, response }: HttpContextContract) {
    const organizacao = await Organizacao.query()
      .where('id_organizacao', params.id)
      .whereNull('deleted_at')
      .firstOrFail()

    const idUsuario = Number(request.input('idUsuario') ?? request.input('id_usuario'))
    const idCargo = Number(request.input('idCargo') ?? request.input('id_cargo'))
    if (!idUsuario || !idCargo) {
      return response.unprocessableEntity({ message: 'Informe idUsuario e idCargo.' })
    }

    const [usuario, cargo] = await Promise.all([
      Database.from('usuarios').where('id_usuario', idUsuario).whereNull('deleted_at').first(),
      Database.from('cargos').where('id_cargo', idCargo).first(),
    ])
    if (!usuario) return response.unprocessableEntity({ message: 'Usuário não encontrado.' })
    if (!cargo) return response.unprocessableEntity({ message: 'Cargo não encontrado.' })

    // A chave da tabela é (id_usuario, id_organizacao): um attach repetido dava ER_DUP_ENTRY
    const vinculo = { id_usuario: idUsuario, id_organizacao: organizacao.idOrganizacao }
    const existe = await Database.from('usuario_organizacoes').where(vinculo).first()
    if (existe) {
      await Database.from('usuario_organizacoes').where(vinculo).update({ id_cargo: idCargo })
    } else {
      await Database.table('usuario_organizacoes').insert({ ...vinculo, id_cargo: idCargo })
    }

    return response.created({ data: null, message: 'Usuário vinculado com sucesso', status: 201 })
  }

  public async desvincularUsuario({ params, response }: HttpContextContract) {
    const organizacao = await Organizacao.findOrFail(params.id)
    await organizacao.related('usuarios').detach([params.idUsuario])

    return response.ok({ data: null, message: 'Usuário desvinculado com sucesso', status: 200 })
  }
}
