import Database from '@ioc:Adonis/Lucid/Database'
import Automacao from 'App/Models/Automacao'
import type { LeituraParseada } from 'App/Utils/SensorPayloadParser'

export type { LeituraParseada }

class AutomacaoEngineService {
  private cacheEstado: Map<number, string> = new Map()

  /**
   * Dispara as automações do sensor quando o estado da leitura MUDA (ex.: umido -> seco).
   * `estadoAnteriorSalvo` é o estado gravado no banco antes desta leitura: com o cache vazio
   * (API reiniciada) é ele que diz se houve mudança. Sem ele, a 1ª leitura só é memorizada.
   */
  public async avaliarLeitura(idSensor: number, leitura: LeituraParseada, estadoAnteriorSalvo?: string | null) {
    if (leitura.estadoAtual === null) {
      return
    }

    const automacoes = await Automacao.query()
      .where('id_sensor', idSensor)
      .where('ativa', true)
      .whereNull('deleted_at')
      .orderBy('prioridade', 'asc')
      .preload('condicoes')
      .preload('acoes', (acoesQuery) => {
        acoesQuery.orderBy('ordem_execucao', 'asc')
      })

    // Sem automação ativa não há o que disparar, e o estado não é memorizado: quando uma
    // automação for ativada, a próxima leitura é avaliada do zero.
    if (automacoes.length === 0) {
      this.cacheEstado.delete(idSensor)
      return
    }

    const estadoAnterior = this.cacheEstado.has(idSensor)
      ? this.cacheEstado.get(idSensor)
      : estadoAnteriorSalvo

    this.cacheEstado.set(idSensor, leitura.estadoAtual)

    // Sem referência alguma (nem cache nem banco): apenas memoriza
    if (estadoAnterior === undefined) {
      return
    }

    // Só prossegue se houver mudança de estado (mudança de patamar)
    if (estadoAnterior === leitura.estadoAtual) {
      return
    }

    await this.executarAutomacoes(idSensor, automacoes, leitura)
  }

  private async executarAutomacoes(idSensor: number, automacoes: Automacao[], leitura: LeituraParseada) {
    for (const automacao of automacoes) {
      const satisfeita = this.avaliarCondicoes(automacao.condicoes, leitura)
      if (satisfeita) {
        const idAutomacao = (automacao as any).$attributes?.id_automacao || (automacao as any).id_automacao || (automacao as any).id
        console.log(`🤖 [Automacao] Automação ${idAutomacao} satisfeita para sensor ${idSensor}. Executando ações...`)
        await this.executarAcoes(automacao, leitura)
      }
    }
  }

  private avaliarCondicoes(condicoes: any[], leitura: LeituraParseada): boolean {
    if (!condicoes || condicoes.length === 0) {
      return false
    }

    for (const condicao of condicoes) {
      let valorReferencia: any

      if (condicao.parametro === 'estadoAtual') {
        valorReferencia = leitura.estadoAtual
      } else if (condicao.parametro === 'valor') {
        valorReferencia = leitura.valor
      } else {
        valorReferencia = leitura.valorJson[condicao.parametro]
      }

      const operador = condicao.operador
      let valorComparacao = condicao.valor

      if (operador !== 'in' && !isNaN(Number(valorComparacao))) {
        valorComparacao = Number(valorComparacao)
        if (!isNaN(Number(valorReferencia))) {
          valorReferencia = Number(valorReferencia)
        }
      }

      let condicaoSatisfeita = false

      switch (operador) {
        case '>':
          condicaoSatisfeita = valorReferencia > valorComparacao
          break
        case '>=':
          condicaoSatisfeita = valorReferencia >= valorComparacao
          break
        case '<':
          condicaoSatisfeita = valorReferencia < valorComparacao
          break
        case '<=':
          condicaoSatisfeita = valorReferencia <= valorComparacao
          break
        case '==':
          // eslint-disable-next-line eqeqeq
          condicaoSatisfeita = valorReferencia == valorComparacao
          break
        case '!=':
          // eslint-disable-next-line eqeqeq
          condicaoSatisfeita = valorReferencia != valorComparacao
          break
        case 'in':
          if (typeof valorComparacao === 'string') {
            const lista = valorComparacao.split(',').map((item: string) => item.trim())
            condicaoSatisfeita = lista.includes(String(valorReferencia))
          }
          break
        default:
          condicaoSatisfeita = false
      }

      if (!condicaoSatisfeita) {
        return false // Lógica AND, falha na primeira condição não satisfeita
      }
    }

    return true
  }

  private async executarAcoes(automacao: any, leitura: LeituraParseada) {
    for (const acao of automacao.acoes) {
      // Suporta camelCase do model AdonisJS ou snake_case direto
      const tipoAcao = acao.tipoAcao || acao.tipo_acao
      if (tipoAcao === 'acionar_atuador') {
        const parametros = typeof acao.parametros === 'string' ? JSON.parse(acao.parametros) : acao.parametros
        
        if (parametros && parametros.idAtuador && parametros.acao) {
          const idAutomacao = (automacao as any).$attributes?.id_automacao || (automacao as any).id_automacao || (automacao as any).id
          const payloadExtra = {
            motivo: `Automação ${idAutomacao} disparada`,
            leitura: {
              tipo: leitura.tipo,
              estadoAtual: leitura.estadoAtual,
              valor: leitura.valor
            }
          }
          await this.acionarAtuador(parametros.idAtuador, parametros.acao, payloadExtra)
        }
      }
    }
  }

  private async acionarAtuador(idAtuador: number, acao: string, payloadExtra: Record<string, any>) {
    if (acao !== 'ligar' && acao !== 'desligar') {
      console.warn(`⚠️ [Automacao] Ação "${acao}" inválida para o atuador ${idAtuador} (use ligar/desligar). Ignorada.`)
      return
    }

    const atuador = await Database.from('atuadores').where('id_atuador', idAtuador).whereNull('deleted_at').first()

    if (!atuador) {
      console.warn(`⚠️ [Automacao] Atuador ${idAtuador} não encontrado. Ação ignorada.`)
      return
    }

    if (!atuador.mqtt_topico_comando) {
      console.warn(`⚠️ [Automacao] Atuador ${idAtuador} sem 'mqtt_topico_comando' configurado.`)
      return
    }

    const MqttService = (await import('App/Services/MqttService')).default
    const ligar = acao === 'ligar'

    // Mesmo formato do comando manual (POST /atuadores/:id/acionar): o firmware espera '1' / '0'
    if (!MqttService.publish(atuador.mqtt_topico_comando, ligar ? '1' : '0')) {
      console.warn(`⚠️ [Automacao] Broker desconectado: comando '${acao}' do atuador ${idAtuador} não foi enviado.`)
      return
    }

    await Database.table('comandos_atuadores').insert({
      id_atuador: idAtuador,
      comando: JSON.stringify({ acao, valor: ligar ? 1 : 0, origem: 'automacao', ...payloadExtra }),
      enviado_em: new Date()
    })

    // O ESP32 confirma em .../status; até lá a tela já mostra o comando enviado
    await Database.from('atuadores').where('id_atuador', idAtuador).update({
      estado_atual: ligar ? 'LIGADO' : 'DESLIGADO',
      updated_at: new Date(),
    })

    console.log(`✅ [Automacao] Comando '${acao}' enviado ao atuador ${idAtuador}`)
  }
}

export default new AutomacaoEngineService()
