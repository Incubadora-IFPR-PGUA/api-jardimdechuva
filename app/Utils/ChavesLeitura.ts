/*
|--------------------------------------------------------------------------
| Chave de cada sensor no JSON de leituras
|--------------------------------------------------------------------------
|
| Uma placa publica em jci/<org>/<jardim>/<MAC>/leituras UM objeto com uma
| chave por sensor:
|
|   { "solo": { "umidade": 35, "estado": "umido" }, "luz": 523 }
|
| A API decide qual chave pertence a cada sensor cadastrado na placa pelo nome
| do TIPO do sensor (e, se não reconhecer, pelo nome do sensor). A primeira
| regra que casar vence. Padrão documentado em docs/PAYLOAD-SENSORES.md.
|
*/

export type ChaveLeitura = {
  /** Chave padrão no JSON */
  chave: string
  /** Outras chaves aceitas (firmwares antigos), na ordem de preferência */
  alternativas: string[]
  /** Palavras no nome do tipo/sensor (sem acento, minúsculas) que levam a esta chave */
  reconhece: RegExp
}

// Ordem importa: "Umidade do Solo" é solo antes de ser umidade/clima; chuva antes de nível (FD10)
export const CHAVES_LEITURA: ChaveLeitura[] = [
  { chave: 'solo', alternativas: ['umidade_solo', 'umidade'], reconhece: /\bsolo\b/ },
  { chave: 'clima', alternativas: [], reconhece: /\b(clima|dht\d*|temperatura)\b/ },
  { chave: 'luz', alternativas: ['luminosidade'], reconhece: /\b(luz|luminosidade|temt\d*|lux)\b/ },
  { chave: 'ph', alternativas: [], reconhece: /\b(ph|phmetro|ph\d+\w*)\b/ },
  { chave: 'chuva', alternativas: ['nivel_chuva'], reconhece: /\b(chuva|pluviometro|fd\d+)\b/ },
  { chave: 'nivel', alternativas: ['nivel_agua'], reconhece: /\bnivel\b/ },
  { chave: 'ar', alternativas: ['qualidade_ar'], reconhece: /\b(ar|particulas?|pm2\.?5|pm10)\b/ },
]

/**
 * Chaves cujo valor pode vir como número simples: nome do campo gravado no valor_json
 * (é o nome que o gráfico do Histórico reconhece).
 */
export const CAMPO_DO_VALOR: Record<string, string> = {
  luz: 'lux',
  ph: 'ph',
  nivel: 'nivel',
  chuva: 'mm',
}

export function normalizarNome(nome: string | null | undefined): string {
  return String(nome || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

/** Regra de chave do sensor, pelo nome do tipo e depois pelo nome do sensor (null = nenhuma) */
export function regraDoSensor(nomeTipo: string | null | undefined, nomeSensor: string | null | undefined) {
  for (const nome of [normalizarNome(nomeTipo), normalizarNome(nomeSensor)]) {
    if (!nome) continue
    const regra = CHAVES_LEITURA.find((r) => r.reconhece.test(nome))
    if (regra) return regra
  }
  return null
}

/**
 * Valor deste sensor dentro do JSON publicado pela placa (undefined = não veio).
 * Sem regra reconhecida, usa a chave com o nome do sensor em minúsculas.
 */
export function valorDoSensor(
  payload: Record<string, unknown>,
  nomeTipo: string | null | undefined,
  nomeSensor: string | null | undefined
): { chave: string | null; valor: unknown } {
  const regra = regraDoSensor(nomeTipo, nomeSensor)
  if (regra) {
    for (const chave of [regra.chave, ...regra.alternativas]) {
      if (payload[chave] !== undefined) return { chave: regra.chave, valor: payload[chave] }
    }
    return { chave: regra.chave, valor: undefined }
  }

  const nome = String(nomeSensor || '').toLowerCase()
  return { chave: null, valor: nome ? payload[nome] : undefined }
}
