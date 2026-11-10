import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Database from '@ioc:Adonis/Lucid/Database'
import Hash from '@ioc:Adonis/Core/Hash'
import Usuario from 'App/Models/Usuario'
import LogService from 'App/Services/LogService'
import PerfilAcessoService from 'App/Services/PerfilAcessoService'
import { nivelDoPapel, resolverPapel } from 'App/Utils/Permissoes'
import type { PerfilAcesso } from 'App/Services/PerfilAcessoService'
import Escopo, { Escopo as EscopoIds } from 'App/Services/EscopoOrganizacao'
import { DateTime } from 'luxon'

/**
 * Escopo por organização:
 * - desenvolvedor vê e gerencia todos os usuários;
 * - os demais (administrador) só veem usuários com vínculo nas organizações que administram,
 *   e não veem quem tem cargo acima do seu (ex.: desenvolvedor), pelo MAIOR cargo do usuário;
 * - vínculos com outras organizações não aparecem nem são alterados por eles.
 */
export default class UsuarioController {
  /** Organizações em que quem está logado gerencia usuários (null = todas) */
  private escopo(perfil: PerfilAcesso): EscopoIds {
    return Escopo.comPermissao(perfil, 'usuarios.gerenciar')
  }

  /** O usuário-alvo está ao alcance de quem está logado? (vínculo no escopo e cargo não acima) */
  private async alcanca(perfil: PerfilAcesso, idUsuario: number): Promise<boolean> {
    const escopo = this.escopo(perfil)
    if (escopo === null) return true
    const vinculos = await this.consultarVinculos(idUsuario)
    const papel = resolverPapel(vinculos.map((v) => v.cargo_nome).filter(Boolean))
    if (nivelDoPapel(papel) > perfil.nivel) return false
    return vinculos.some((v) => escopo.includes(Number(v.id_organizacao)))
  }

  /** Mensagem de erro se algum vínculo for para organização fora do escopo */
  private vinculosForaDoEscopo(vinculos: any[], escopo: EscopoIds): string | null {
    if (escopo === null) return null
    const fora = vinculos
      .map((v) => Number(v.idOrganizacao || v.id_organizacao))
      .filter((id) => id && !escopo.includes(id))
    return fora.length > 0 ? 'Você só pode vincular usuários às organizações que administra.' : null
  }

  /** Mensagem de erro se algum cargo dos vínculos estiver acima do nível de quem está atribuindo. */
  private async validarCargosDosVinculos(vinculos: any[], nivelMaximo: number): Promise<string | null> {
    const idsCargos = vinculos.map((v) => Number(v.idCargo || v.id_cargo)).filter(Boolean)
    const cargosAcima = await PerfilAcessoService.cargosAcimaDoNivel(idsCargos, nivelMaximo)
    return cargosAcima.length > 0
      ? `Você não pode atribuir o cargo: ${cargosAcima.join(', ')}.`
      : null
  }

  /** Vínculos (organização + cargo) direto da tabela usuario_organizacoes; sem id, de todos os usuários */
  private consultarVinculos(idUsuario?: number) {
    const query = Database.from('usuario_organizacoes as uo')
      .join('organizacoes as o', 'o.id_organizacao', 'uo.id_organizacao')
      .leftJoin('cargos as c', 'c.id_cargo', 'uo.id_cargo')
      .select(
        'uo.id_usuario',
        'uo.id_organizacao',
        'uo.id_cargo',
        'o.nome as organizacao_nome',
        'c.nome as cargo_nome'
      )
    if (idUsuario) query.where('uo.id_usuario', idUsuario)
    return query
  }

  /** Payload estruturado para o frontend: dados do usuário + organizações/cargos + papel/nível */
  private formatarUsuario(user: Usuario, vinculos: any[], escopo: EscopoIds = null) {
    const u = user.toJSON()
    const idUser = u.idUsuario || u.id_usuario

    const vinculosDoUser = vinculos.filter((v) => Number(v.id_usuario) === Number(idUser))
    // O papel considera TODOS os vínculos; a lista mostra só os das organizações do escopo
    const papel = resolverPapel(vinculosDoUser.map((v) => v.cargo_nome).filter(Boolean))

    const orgsDoUser = vinculosDoUser
      .filter((v) => escopo === null || escopo.includes(Number(v.id_organizacao)))
      .map((v) => ({
        id_organizacao: v.id_organizacao,
        idOrganizacao: v.id_organizacao,
        nome: v.organizacao_nome,
        id_cargo: v.id_cargo,
        idCargo: v.id_cargo,
        cargo_nome: v.cargo_nome || 'Usuário'
      }))

    return {
      ...u,
      organizacoes: orgsDoUser,
      papel,
      nivel: nivelDoPapel(papel)
    }
  }

  public async index({ response, perfilAcesso }: HttpContextContract) {
    try {
      const escopo = this.escopo(perfilAcesso!)

      // 1. Usuários ativos (fora do desenvolvedor: só os com vínculo nas organizações dele)
      const query = Usuario.query().whereNull('deleted_at').orderBy('id_usuario', 'asc')
      if (escopo !== null) query.whereIn('id_usuario', Escopo.subUsuarios(escopo))
      const usuarios = await query

      // 2. Vínculos (organização + cargo) de todos, para calcular o papel de cada um
      const vinculos = await this.consultarVinculos()

      // 3. Payload para o front, sem quem tem cargo acima do de quem está logado
      const formatados = usuarios
        .map((user) => this.formatarUsuario(user, vinculos, escopo))
        .filter((u) => escopo === null || u.nivel <= perfilAcesso!.nivel)

      return response.ok(formatados)
    } catch (err) {
      console.error('❌ [UsuarioController.index] Erro:', err)
      let errorMsg = 'Erro desconhecido.'
      if (err && typeof err === 'object' && 'message' in err) {
        errorMsg = (err as any).message
      }
      return response.internalServerError({ message: 'Erro ao listar usuários.', error: errorMsg })
    }
  }

  public async show({ params, response, perfilAcesso }: HttpContextContract) {
    const usuario = await Usuario.query()
      .where('id_usuario', params.id)
      .whereNull('deleted_at')
      .firstOrFail()

    if (!(await this.alcanca(perfilAcesso!, usuario.idUsuario))) {
      return response.notFound({ message: 'Usuário não encontrado.' })
    }

    const vinculos = await this.consultarVinculos(usuario.idUsuario)
    return response.ok(this.formatarUsuario(usuario, vinculos, this.escopo(perfilAcesso!)))
  }

  public async store({ request, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const body = request.all()

    if (!body.nome || !body.email || !body.senha) {
      return response.badRequest({ message: 'Nome, e-mail e senha são obrigatórios.' })
    }

    const vinculos = Array.isArray(body.vinculos) ? body.vinculos : []
    const cargoNegado = await this.validarCargosDosVinculos(vinculos, perfilAcesso!.nivel)
    if (cargoNegado) {
      return response.forbidden({ message: cargoNegado })
    }

    const escopo = this.escopo(perfilAcesso!)
    const foraDoEscopo = this.vinculosForaDoEscopo(vinculos, escopo)
    if (foraDoEscopo) {
      return response.forbidden({ message: foraDoEscopo })
    }
    // Sem vínculo o usuário ficaria invisível para o próprio administrador que o criou
    if (escopo !== null && vinculos.length === 0) {
      return response.unprocessableEntity({ message: 'Vincule o usuário a pelo menos uma organização.' })
    }

    const trx = await Database.transaction()

    try {
      // Criação na tabela usuarios
      const senhaCriptografada = await Hash.make(body.senha)
      const [novoId] = await trx.table('usuarios').insert({
        nome: String(body.nome).trim(),
        email: String(body.email).trim().toLowerCase(),
        senha: senhaCriptografada,
        ativo: body.ativo !== undefined ? (Boolean(body.ativo) ? 1 : 0) : 1,
        created_at: DateTime.now().toSQL({ includeOffset: false }),
        updated_at: DateTime.now().toSQL({ includeOffset: false })
      })

      // Inserção na tabela usuario_organizacoes
      for (const v of vinculos) {
        const idOrg = Number(v.idOrganizacao || v.id_organizacao)
        const idCar = Number(v.idCargo || v.id_cargo)
        if (idOrg && idCar) {
          await trx.table('usuario_organizacoes').insert({
            id_usuario: novoId,
            id_organizacao: idOrg,
            id_cargo: idCar
          })
        }
      }

      // Gravação em logs_sistema
      await LogService.registrar(
        usuarioLogado?.idUsuario,
        `Cadastrou o usuário "${body.nome}" (ID: ${novoId})`,
        trx
      )

      await trx.commit()

      return response.created({ id_usuario: novoId, message: 'Usuário cadastrado com sucesso.' })
    } catch (error) {
      await trx.rollback()
      console.error('❌ [UsuarioController.store] Erro:', error)
      const erro = error as { sqlMessage?: string; message?: string }
      return response.badRequest({ message: erro.sqlMessage || erro.message || 'Erro ao criar usuário.' })
    }
  }

  public async update({ params, request, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    const body = request.all()
    const escopo = this.escopo(perfilAcesso!)

    if (!(await this.alcanca(perfilAcesso!, Number(params.id)))) {
      return response.notFound({ message: 'Usuário não encontrado.' })
    }

    // Ninguém altera usuário com cargo acima do seu, nem atribui cargo acima do seu
    const nivelDoAlvo = await PerfilAcessoService.nivelDoUsuario(Number(params.id))
    if (nivelDoAlvo > perfilAcesso!.nivel) {
      return response.forbidden({ message: 'Você não pode alterar um usuário com cargo acima do seu.' })
    }
    if (Array.isArray(body.vinculos)) {
      const cargoNegado = await this.validarCargosDosVinculos(body.vinculos, perfilAcesso!.nivel)
      if (cargoNegado) {
        return response.forbidden({ message: cargoNegado })
      }
      const foraDoEscopo = this.vinculosForaDoEscopo(body.vinculos, escopo)
      if (foraDoEscopo) {
        return response.forbidden({ message: foraDoEscopo })
      }
    }

    const trx = await Database.transaction()

    try {
      const usuario = await trx.from('usuarios').where('id_usuario', params.id).first()
      if (!usuario) {
        await trx.rollback()
        return response.notFound({ message: 'Usuário não encontrado.' })
      }

      const updateData: any = {
        updated_at: DateTime.now().toSQL({ includeOffset: false })
      }

      if (body.nome) updateData.nome = String(body.nome).trim()
      if (body.email) updateData.email = String(body.email).trim().toLowerCase()
      if (body.ativo !== undefined) updateData.ativo = Boolean(body.ativo) ? 1 : 0
      if (body.senha && String(body.senha).trim()) {
        updateData.senha = await Hash.make(body.senha)
      }

      await trx.from('usuarios').where('id_usuario', params.id).update(updateData)

      // Atualiza vínculos organizacionais
      if (Array.isArray(body.vinculos)) {
        // Só troca os vínculos das organizações do escopo; os de outras organizações ficam como estão
        const remover = trx.from('usuario_organizacoes').where('id_usuario', params.id)
        if (escopo !== null) remover.whereIn('id_organizacao', escopo.length ? escopo : [-1])
        await remover.delete()

        for (const v of body.vinculos) {
          const idOrg = Number(v.idOrganizacao || v.id_organizacao)
          const idCar = Number(v.idCargo || v.id_cargo)
          if (idOrg && idCar) {
            await trx.table('usuario_organizacoes').insert({
              id_usuario: Number(params.id),
              id_organizacao: idOrg,
              id_cargo: idCar
            })
          }
        }
      }

      await LogService.registrar(
        usuarioLogado?.idUsuario,
        `Atualizou os dados do usuário "${body.nome || usuario.nome}" (ID: ${params.id})`,
        trx
      )

      await trx.commit()
      return response.ok({ message: 'Usuário atualizado com sucesso.' })
    } catch (error) {
      await trx.rollback()
      console.error('❌ [UsuarioController.update] Erro:', error)
      const erro = error as { sqlMessage?: string; message?: string }
      return response.badRequest({ message: erro.sqlMessage || erro.message || 'Erro ao atualizar usuário.' })
    }
  }

  public async destroy({ params, response, usuarioLogado, perfilAcesso }: HttpContextContract) {
    if (!(await this.alcanca(perfilAcesso!, Number(params.id)))) {
      return response.notFound({ message: 'Usuário não encontrado.' })
    }

    // Usuário também vinculado a organizações fora do escopo: remove só os vínculos daqui,
    // a conta continua valendo nas outras organizações
    const escopo = this.escopo(perfilAcesso!)
    if (escopo !== null) {
      const vinculos = await this.consultarVinculos(Number(params.id))
      const emOutras = vinculos.some((v) => !escopo.includes(Number(v.id_organizacao)))
      if (emOutras) {
        await Database.from('usuario_organizacoes')
          .where('id_usuario', params.id)
          .whereIn('id_organizacao', escopo.length ? escopo : [-1])
          .delete()
        await LogService.registrar(
          usuarioLogado?.idUsuario,
          `Removeu o usuário ID: ${params.id} das organizações ${escopo.join(', ')} (a conta segue nas outras)`
        )
        return response.noContent()
      }
    }

    const nivelDoAlvo = await PerfilAcessoService.nivelDoUsuario(Number(params.id))
    if (nivelDoAlvo > perfilAcesso!.nivel) {
      return response.forbidden({ message: 'Você não pode remover um usuário com cargo acima do seu.' })
    }

    const trx = await Database.transaction()

    try {
      await trx.from('usuarios').where('id_usuario', params.id).update({
        deleted_at: DateTime.now().toSQL({ includeOffset: false }),
        ativo: 0
      })

      await LogService.registrar(
        usuarioLogado?.idUsuario,
        `Removeu/Desativou o usuário ID: ${params.id}`,
        trx
      )

      await trx.commit()
      return response.noContent()
    } catch (error) {
      await trx.rollback()
      return response.badRequest({ message: 'Erro ao remover usuário.' })
    }
  }
}