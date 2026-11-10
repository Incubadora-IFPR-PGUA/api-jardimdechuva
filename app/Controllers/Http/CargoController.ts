import type { HttpContextContract } from '@ioc:Adonis/Core/HttpContext'
import Database from '@ioc:Adonis/Lucid/Database'
import Cargo from 'App/Models/Cargo'
import LogService from 'App/Services/LogService'
import { nivelDoCargo, papelDoCargo } from 'App/Utils/Permissoes'

export default class CargoController {
  public async index({ response }: HttpContextContract) {
    const cargos = await Cargo.query().orderBy('id_cargo', 'asc')

    // papel/nivel permitem ao front esconder os cargos acima do nível de quem está logado
    return response.ok(
      cargos.map((cargo) => ({
        ...cargo.serialize(),
        papel: papelDoCargo(cargo.nome),
        nivel: nivelDoCargo(cargo.nome),
      }))
    )
  }

  public async store({ request, response, usuarioLogado }: HttpContextContract) {
    const body = request.all()
    const adminLogado = usuarioLogado
    const trx = await Database.transaction()

    try {
      const cargo = new Cargo()
      cargo.useTransaction(trx)
      cargo.nome = String(body.nome).trim()
      cargo.descricao = body.descricao?.trim() || null
      await cargo.save()

      await LogService.registrar(
        adminLogado?.idUsuario || adminLogado?.idUsuario,
        `Cadastrou o cargo "${cargo.nome}" (ID: ${cargo.idCargo || cargo.idCargo})`,
        trx
      )

      await trx.commit()
      return response.created(cargo)
    } catch (error) {
      await trx.rollback()
      console.error('❌ [CargoController.store] Erro ao criar cargo:', error)
      return response.badRequest({
        message: 'Erro ao cadastrar cargo.',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  public async show({ params, response }: HttpContextContract) {
    const cargo = await Cargo.findOrFail(params.id)
    return response.ok(cargo)
  }

  public async update({ params, request, response, usuarioLogado }: HttpContextContract) {
    const cargo = await Cargo.findOrFail(params.id)
    const body = request.all()
    const adminLogado = usuarioLogado
    const trx = await Database.transaction()

    try {
      cargo.useTransaction(trx)
      const alteracoes: string[] = []

      if (body.nome && body.nome.trim() !== cargo.nome) {
        alteracoes.push(`nome para "${body.nome.trim()}"`)
        cargo.nome = body.nome.trim()
      }
      if (body.descricao !== undefined && body.descricao !== cargo.descricao) {
        alteracoes.push(`descrição`)
        cargo.descricao = body.descricao?.trim() || null
      }

      await cargo.save()

      if (alteracoes.length > 0) {
        await LogService.registrar(
          adminLogado?.idUsuario || adminLogado?.idUsuario,
          `Atualizou o cargo "${cargo.nome}" (ID: ${cargo.idCargo || cargo.idCargo}). Alterou: ${alteracoes.join(', ')}`,
          trx
        )
      }

      await trx.commit()
      return response.ok(cargo)
    } catch (error) {
      await trx.rollback()
      console.error('❌ [CargoController.update] Erro ao atualizar cargo:', error)
      return response.badRequest({
        message: 'Erro ao atualizar cargo.',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  public async destroy({ params, response, usuarioLogado }: HttpContextContract) {
    const cargo = await Cargo.findOrFail(params.id)
    const adminLogado = usuarioLogado
    const trx = await Database.transaction()

    try {
      // Impede remoção dos cargos vitais do sistema
      //if (cargo.idCargo <= 2) {
        //return response.forbidden({ message: 'Cargos padrão do sistema não podem ser removidos.' })
      //}

      cargo.useTransaction(trx)
      await cargo.delete()

      await LogService.registrar(
        adminLogado?.idUsuario || adminLogado?.idUsuario,
        `Removeu o cargo "${cargo.nome}" (ID: ${cargo.idCargo || cargo.idCargo})`,
        trx
      )

      await trx.commit()
      return response.noContent()
    } catch (error) {
      await trx.rollback()
      console.error('❌ [CargoController.destroy] Erro ao remover cargo:', error)
      return response.badRequest({
        message: 'Não foi possível excluir o cargo. Verifique se há usuários vinculados a ele.',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
}