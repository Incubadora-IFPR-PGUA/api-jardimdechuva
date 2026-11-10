export type TipoLeitura = 'solo' | 'chuva' | 'clima' | 'ar' | 'generico'

export type LeituraParseada = {
  tipo: TipoLeitura
  valor: number | null
  estadoAtual: string | null
  valorJson: Record<string, unknown>
}

function num(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// Mesmas faixas do firmware do sensor de umidade; só usadas se o ESP32 não mandar o estado
function classificarSolo(umidade: number | null): string | null {
  if (umidade === null) return null
  if (umidade < 20) return 'seco'
  if (umidade <= 60) return 'umido'
  return 'encharcado'
}

/**
 * Interpreta JSON do ESP32 ou da API.
 * - Solo: { tipo: 'solo', umidade, estado, bruto }
 * - Chuva: { status, deltaV }
 * - Clima: { humidity, temperature }
 */
export function parseSensorPayload(
  payload: Record<string, unknown>,
  origem: 'mqtt' | 'api',
  topico?: string
): LeituraParseada {
  const base = { origem, topico, recebidoEm: new Date().toISOString() }

  // Umidade do solo: o ESP32 já envia o estado classificado (seco / umido / encharcado).
  // A porcentagem vai na chave "solo" do JSON, que é como o front reconhece o gráfico de solo.
  if (payload.tipo === 'solo' || payload.umidade_solo !== undefined) {
    const umidade = num(payload.umidade ?? payload.umidade_solo ?? payload.valor)
    const estado = typeof payload.estado === 'string' ? payload.estado.trim().toLowerCase() : null
    const estadoAtual = estado || classificarSolo(umidade)

    return {
      tipo: 'solo',
      valor: umidade,
      estadoAtual,
      valorJson: {
        ...base,
        tipo: 'solo',
        solo: umidade,
        estado: estadoAtual,
        // Firmware antigo mandava a leitura bruta do ADC em "valor" e a porcentagem em "umidade"
        bruto: num(payload.bruto ?? payload.raw ?? (payload.umidade !== undefined ? payload.valor : undefined)),
      },
    }
  }

  const humidity = num(payload.humidity ?? payload.umidade)
  const temperature = num(payload.temperature ?? payload.temperatura)

  if (humidity !== null && temperature !== null) {
    return {
      tipo: 'clima',
      valor: temperature,
      estadoAtual: `${temperature}°C / ${humidity}%`,
      valorJson: {
        ...base,
        tipo: 'clima',
        humidity,
        temperature,
      },
    }
  }

  // Qualidade do ar: pm25 e/ou pm10
  const pm25 = num(payload.pm25 ?? payload.pm2_5 ?? payload['pm2.5'])
  const pm10 = num(payload.pm10)

  if (pm25 !== null || pm10 !== null) {
    const iaqPrincipal = pm25 ?? pm10!
    let estadoQualidade: string
    if (iaqPrincipal <= 12) estadoQualidade = 'bom'
    else if (iaqPrincipal <= 35.4) estadoQualidade = 'moderado'
    else if (iaqPrincipal <= 55.4) estadoQualidade = 'insalubre_grupos_sensiveis'
    else if (iaqPrincipal <= 150.4) estadoQualidade = 'insalubre'
    else if (iaqPrincipal <= 250.4) estadoQualidade = 'muito_insalubre'
    else estadoQualidade = 'perigoso'

    return {
      tipo: 'ar',
      valor: iaqPrincipal,
      estadoAtual: estadoQualidade,
      valorJson: {
        ...base,
        tipo: 'ar',
        pm25,
        pm10,
      },
    }
  }

  const deltaV = num(payload.deltaV ?? payload.delta_v)
  const valorChuva = deltaV ?? num(payload.mm) ?? num(payload.raw)

  if (payload.status !== undefined || deltaV !== null) {
    let estadoAtual: string | null = null
    if (typeof payload.status === 'string') {
      estadoAtual = payload.status
    } else if (valorChuva !== null && valorChuva > 0) {
      estadoAtual = 'chovendo'
    } else {
      estadoAtual = 'seco'
    }

    return {
      tipo: 'chuva',
      valor: valorChuva,
      estadoAtual,
      valorJson: {
        ...base,
        ...payload,
        tipo: 'chuva',
      },
    }
  }

  return {
    tipo: 'generico',
    valor: num(payload.valor) ?? temperature ?? valorChuva,
    estadoAtual: typeof payload.status === 'string' ? payload.status : null,
    valorJson: { ...base, ...payload, tipo: 'generico' },
  }
}
