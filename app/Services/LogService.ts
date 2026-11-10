import Database, { TransactionClientContract } from '@ioc:Adonis/Lucid/Database'
import { DateTime } from 'luxon'

export default class LogService {
  /**
   * Regista uma ação de auditoria na tabela logs_sistema
   * @param idUsuario ID do utilizador que realizou a ação (ou null para ações do sistema/falhas)
   * @param acao Descrição objetiva da operação realizada
   * @param trx Transação Lucid opcional (se a ação fizer parte de uma operação atómica)
   */
  public static async registrar(
    idUsuario: number | null | undefined,
    acao: string,
    trx?: TransactionClientContract
  ): Promise<void> {
    try {
      const client = trx || Database

      await client.table('logs_sistema').insert({
        id_usuario: idUsuario || null,
        acao: acao.slice(0, 255), // Garante que cabe no VARCHAR(255) do banco
        data_hora: DateTime.now().toSQL({ includeOffset: false })
      })
    } catch (err) {
      // Não bloqueia a transação principal caso ocorra um erro pontual na tabela de logs
      console.error('⚠️ [LogService] Falha ao gravar registo de auditoria:', err)
    }
  }
}