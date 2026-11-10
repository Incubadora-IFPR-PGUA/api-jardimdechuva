/*
|--------------------------------------------------------------------------
| Padrão de tópicos MQTT dos dispositivos
|--------------------------------------------------------------------------
|
|   jci/<organização>/<jardim>/<MAC>/leituras                 sensores publicam
|   jci/<organização>/<jardim>/<MAC>/status                   online/offline (LWT)
|   jci/<organização>/<jardim>/<MAC>/atuadores/<nome>/set     atuador recebe "1"/"0"
|   jci/<organização>/<jardim>/<MAC>/atuadores/<nome>/status  atuador confirma "1"/"0"
|
| O firmware monta os mesmos tópicos a partir do próprio MAC.
|
*/

/** MAC no formato de WiFi.macAddress() do ESP32: AA:BB:CC:DD:EE:FF (aceita - ou sem separador) */
export function normalizarMac(mac: string): string | null {
  const hex = mac.trim().toUpperCase()
  if (!/^[0-9A-F]{2}([:-]?[0-9A-F]{2}){5}$/.test(hex)) return null
  return hex.replace(/[:-]/g, '').match(/.{2}/g)!.join(':')
}

/** Mesmo slug da tela de Atuadores, escrever o nome do atuador com espaço, insere um underline no lugar do espaço e remove acentos */
export function slugAtuador(nome: string): string {
  return nome
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function topicoBase(idOrganizacao: number, idJardim: number, mac: string): string {
  return `jci/${idOrganizacao}/${idJardim}/${mac}`
}
