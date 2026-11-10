/*
|--------------------------------------------------------------------------
| Controle de acesso por cargo
|--------------------------------------------------------------------------
|
| O cargo do usuário vem da tabela `usuario_organizacoes` (um cargo por
| organização). Vale o MAIOR papel entre todos os vínculos do usuário; quem
| não tem nenhum vínculo não tem acesso às rotas protegidas.
|
| O papel é reconhecido pelo NOME do cargo, sem acento e sem diferenciar
| maiúsculas ("Usuário" → usuario). Renomear um cargo muda o acesso de quem o
| possui, e cargos com nome desconhecido valem como "visitante".
|
| Para mudar quem pode fazer o quê, ajuste apenas a tabela PERMISSOES. O
| front-end recebe a lista de permissões pronta no login e em /auth/me.
|
*/

export type Papel = 'visitante' | 'usuario' | 'administrador' | 'desenvolvedor'

/** Hierarquia: cada papel tem também todas as permissões dos papéis abaixo dele. */
export const NIVEL_PAPEL: Record<Papel, number> = {
  visitante: 1,
  usuario: 2,
  administrador: 3,
  desenvolvedor: 4,
}

/** Nome do cargo no banco → papel. Acrescente apelidos aqui se precisar. */
const PAPEL_POR_CARGO: Record<string, Papel> = {
  desenvolvedor: 'desenvolvedor',
  administrador: 'administrador',
  admin: 'administrador',
  usuario: 'usuario',
  visitante: 'visitante',
}

function definirPermissoes<T extends Record<string, Papel>>(permissoes: T): T {
  return permissoes
}

/** Papel mínimo exigido por cada permissão. */
export const PERMISSOES = definirPermissoes({
  // Operação do jardim
  'jardins.ver': 'visitante',
  'jardins.gerenciar': 'administrador',
  'dispositivos.ver': 'visitante',
  'dispositivos.gerenciar': 'administrador',
  'sensores.ver': 'visitante',
  'sensores.gerenciar': 'administrador',
  'atuadores.ver': 'visitante',
  'atuadores.acionar': 'usuario',
  'atuadores.gerenciar': 'administrador',
  'automacoes.ver': 'visitante',
  'automacoes.gerenciar': 'administrador',
  'leituras.ver': 'visitante',
  'leituras.gerenciar': 'desenvolvedor', 
  'alertas.ver': 'visitante',
  'alertas.gerenciar': 'usuario',
  'tipos.ver': 'visitante',
  'tipos.gerenciar': 'desenvolvedor',

  // Administração
  'usuarios.ver': 'administrador',
  'usuarios.gerenciar': 'administrador',
  'convites.enviar': 'administrador',
  'cargos.ver': 'administrador',
  'cargos.gerenciar': 'desenvolvedor',
  'organizacoes.ver': 'administrador',
  'organizacoes.gerenciar': 'desenvolvedor',
  'planos.gerenciar': 'desenvolvedor',
})

export type Permissao = keyof typeof PERMISSOES

export function normalizarNomeCargo(nome: string): string {
  return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
}

/** Papel correspondente ao nome do cargo, ou null se o nome não for reconhecido. */
export function papelDoCargo(nomeCargo: string | null | undefined): Papel | null {
  if (!nomeCargo) return null
  return PAPEL_POR_CARGO[normalizarNomeCargo(nomeCargo)] ?? null
}

/** Nível de acesso que um cargo concede (nome desconhecido = visitante). */
export function nivelDoCargo(nomeCargo: string | null | undefined): number {
  return NIVEL_PAPEL[papelDoCargo(nomeCargo) ?? 'visitante']
}

/** Maior papel entre os cargos do usuário, ou null se ele não tem nenhum vínculo. */
export function resolverPapel(nomesCargos: string[]): Papel | null {
  let maior: Papel | null = null
  for (const nome of nomesCargos) {
    const papel = papelDoCargo(nome) ?? 'visitante'
    if (!maior || NIVEL_PAPEL[papel] > NIVEL_PAPEL[maior]) maior = papel
  }
  return maior
}

/** 0 = sem acesso. */
export function nivelDoPapel(papel: Papel | null): number {
  return papel ? NIVEL_PAPEL[papel] : 0
}

export function ehPermissao(valor: string): valor is Permissao {
  return Object.prototype.hasOwnProperty.call(PERMISSOES, valor)
}

export function pode(papel: Papel | null, permissao: Permissao): boolean {
  return nivelDoPapel(papel) >= NIVEL_PAPEL[PERMISSOES[permissao]]
}

export function permissoesDoPapel(papel: Papel | null): Permissao[] {
  return (Object.keys(PERMISSOES) as Permissao[]).filter((permissao) => pode(papel, permissao))
}

/*
|--------------------------------------------------------------------------
| Permissões dentro de cada organização
|--------------------------------------------------------------------------
|
| O papel global (acima) libera as rotas. Para registros que pertencem a uma
| organização (ex.: jardins), vale o cargo do usuário NAQUELA organização. O
| desenvolvedor vale para todas.
|
*/

/** Organização do usuário e o papel do cargo dele nela */
export type VinculoOrganizacao = { idOrganizacao: number; papel: Papel }

/** Ids das organizações em que o cargo do usuário dá a permissão. */
export function organizacoesComPermissao(vinculos: VinculoOrganizacao[], permissao: Permissao): number[] {
  return vinculos.filter((v) => pode(v.papel, permissao)).map((v) => v.idOrganizacao)
}

export function podeNaOrganizacao(
  papelGlobal: Papel | null,
  vinculos: VinculoOrganizacao[],
  permissao: Permissao,
  idOrganizacao: number
): boolean {
  if (papelGlobal === 'desenvolvedor') return true
  return organizacoesComPermissao(vinculos, permissao).includes(Number(idOrganizacao))
}

export type EscolhaDeOrganizacao = { idOrganizacao: number } | { erro: string; status: 403 | 422 }

/**
 * Organização em que um registro novo (ex.: jardim) é criado:
 * - desenvolvedor: a informada (sem informar, segue a regra abaixo);
 * - demais: se o cargo dá a permissão em uma única organização, é ela, automaticamente
 *   (o valor enviado é ignorado); em mais de uma, a informada precisa ser uma delas.
 */
export function escolherOrganizacao(
  papelGlobal: Papel | null,
  vinculos: VinculoOrganizacao[],
  permissao: Permissao,
  idInformado?: number | null
): EscolhaDeOrganizacao {
  if (papelGlobal === 'desenvolvedor' && idInformado) return { idOrganizacao: idInformado }

  const permitidas = organizacoesComPermissao(vinculos, permissao)
  if (permitidas.length === 0) {
    return { erro: 'Seu cargo não permite isso em nenhuma organização.', status: 403 }
  }
  if (permitidas.length === 1) return { idOrganizacao: permitidas[0] }
  if (idInformado && permitidas.includes(idInformado)) return { idOrganizacao: idInformado }

  return {
    erro: 'Você administra mais de uma organização: informe em qual delas (idOrganizacao).',
    status: 422,
  }
}

/**
 * Middleware de rota (exige jwtAuth antes). Com mais de uma permissão, basta ter uma delas.
 * Ex.: `Route.post(...).middleware(permissao('atuadores.acionar'))`
 */
export function permissao(...permissoes: Permissao[]): string {
  return `permissao:${permissoes.join(',')}`
}

/** Middleware de um Route.resource: leitura exige `ver`, escrita exige `gerenciar`. */
export function permissoesCrud(ver: Permissao, gerenciar: Permissao) {
  return {
    index: [permissao(ver)],
    show: [permissao(ver)],
    store: [permissao(gerenciar)],
    update: [permissao(gerenciar)],
    destroy: [permissao(gerenciar)],
  }
}
