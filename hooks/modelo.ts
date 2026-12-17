import type { SessionMessage } from 'claude-code'

import type { Chamada, Contexto, DeQuem, Detalhe, Origem } from '../types'

export const INTERNOS = 'Internos do app'
export const LIMITE_TEXTO = 30_000
export const LIMITE_LISTA = 500
/** Pedido, mensagem e descrição aparecem só no começo, para não tomar o painel. */
export const LIMITE_TRECHO = 600
const MASCARA = '••••••'
const SEM_ARGUMENTOS = '(nenhum argumento enviado)'
const ABRE_SKILL = 'Base directory for this skill:'

export type Registro = { chamada: Chamada; detalhe: Detalhe }
type Classe = { tipo: 'mcp'; grupo: string; nome: string } | { tipo: 'skill' }
type Mensagem = Pick<SessionMessage, 'role' | 'text' | 'toolUses'>

export function classificar(tool: string): Classe | null {
  if (tool === 'Skill') return { tipo: 'skill' }
  const partes = /^mcp__(.+?)__(.+)$/.exec(tool)
  const servidor = partes?.[1]
  const ferramenta = partes?.[2]
  if (servidor === undefined || ferramenta === undefined) return null

  return servidor.startsWith('ccd_')
    ? { tipo: 'mcp', grupo: INTERNOS, nome: `${servidor} › ${ferramenta}` }
    : { tipo: 'mcp', grupo: servidor, nome: ferramenta }
}

const PALAVRAS = new Set([
  'senha', 'password', 'passwd', 'pwd', 'passphrase', 'token', 'secret', 'segredo', 'authorization',
  'credential', 'credentials', 'credencial', 'credenciais', 'cookie', 'apikey',
])

function ehSegredo(campo: string): boolean {
  const palavras = campo
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
  if (palavras.some(uma => PALAVRAS.has(uma))) return true

  return /\b(api|access|private|secret|chave) (key|api)\b|\bchave (de )?(api|acesso)\b/.test(
    palavras.join(' '),
  )
}

const SOLTOS: [RegExp, string][] = [
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${MASCARA}`],
  [/(:\/\/[^\s:/@]+:)[^\s@/]+@/g, `$1${MASCARA}@`],
  [
    /\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|AKIA[A-Z0-9]{16})/g,
    MASCARA,
  ],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, MASCARA],
  [
    /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|passwd|senha|client[_-]?secret|secret)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s"',&}]+)/gi,
    `$1${MASCARA}`,
  ],
]

export function mascararTexto(texto: string): string {
  return SOLTOS.reduce((feito, [busca, troca]) => feito.replace(busca, troca), texto)
}

function mascararValor(valor: unknown, campo = ''): unknown {
  if (campo !== '' && ehSegredo(campo) && valor !== null && typeof valor !== 'boolean') return MASCARA
  if (typeof valor === 'string') return mascararTexto(valor)
  if (Array.isArray(valor)) return valor.map(um => mascararValor(um))
  if (valor !== null && typeof valor === 'object')
    return Object.fromEntries(
      Object.entries(valor).map(([nome, um]) => [nome, mascararValor(um, nome)]),
    )

  return valor
}

/** Só tab e nova linha como controle, nenhum par partido, tamanho limitado. */
export function limpar(texto: string): string {
  const curto =
    texto.length > LIMITE_TEXTO
      ? `${texto.slice(0, LIMITE_TEXTO)}\n… (cortado: ${texto.length} caracteres no total)`
      : texto

  return curto
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
}

export function seguro(texto: string): string {
  return limpar(mascararTexto(texto))
}

/** O começo de um texto: mascara antes de cortar, para meio segredo não escapar. */
export function trecho(texto: string): string {
  const inteiro = seguro(texto).trim()

  return inteiro.length > LIMITE_TRECHO ? `${limpar(inteiro.slice(0, LIMITE_TRECHO))}…` : inteiro
}

export type Pedido = { texto: string; deQuem?: DeQuem }

const AUTOMATICO =
  /^(?:<(?:task-notification|cross-session-message|ci-monitor-event|side-sessions-event)\b|Another Claude session sent a message)/
const NAO_E_PEDIDO =
  /^(?:Base directory for this skill:|This session is being continued from a previous conversation|\[Image: source:|\[Request interrupted|Tool loaded\.$|<local-command-)/

/** O pedido de uma mensagem do lado da pessoa; `null` quando ela só carrega avisos do motor. */
export function pedidoDe(mensagem: string): Pedido | null {
  const texto = mensagem.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
  const comando = /<command-name>\/?([^<]+)<\/command-name>/.exec(texto)?.[1]?.trim()
  if (comando !== undefined) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(texto)?.[1]?.trim() ?? ''

    return { texto: trecho(`/${comando} ${args}`), deQuem: 'pessoa' }
  }
  if (texto === '' || NAO_E_PEDIDO.test(texto)) return null

  return { texto: trecho(texto), deQuem: AUTOMATICO.test(texto) ? 'automatico' : 'pessoa' }
}

/** Só os campos que têm valor: um campo vazio não apaga o que já se sabia. */
export function comValor(contexto: Contexto): Contexto {
  return Object.fromEntries(
    Object.entries(contexto).filter(([, valor]) => valor !== undefined && valor !== ''),
  )
}

/** A parte de contexto de um detalhe, sem o que foi enviado nem a resposta. */
export function contextoDe(um: Detalhe): Contexto {
  const { pedido, deQuem, agente, quandoUsar, mensagem } = um

  return comValor({ pedido, deQuem, agente, quandoUsar, mensagem } as Contexto)
}

export function paraTexto(args: Record<string, unknown>): string {
  return limpar(JSON.stringify(mascararValor(args), null, 2))
}

function argumentos(valor: unknown): string {
  if (valor === undefined || valor === null || valor === '') return SEM_ARGUMENTOS

  return typeof valor === 'string' ? seguro(valor) : limpar(JSON.stringify(mascararValor(valor), null, 2))
}

function umaLinha(texto: string): string {
  const linha = limpar(texto.slice(0, 400)).replace(/\s+/g, ' ').trim()

  return linha.length > 80 ? `${limpar(linha.slice(0, 79))}…` : linha
}

export function resumir(args: Record<string, unknown>): string {
  const simples = Object.entries(args)
    .filter(([, valor]) => ['string', 'number', 'boolean'].includes(typeof valor))
    .map(([campo, valor]) => String(mascararValor(valor, campo)))
  const usados =
    simples.length > 0 ? simples.slice(0, 3).join(' · ') : Object.keys(args).slice(0, 3).join(', ')

  return umaLinha(usados)
}

/** `superpowers:brainstorming` e `brainstorming` são a mesma skill. */
export function mesmaSkill(uma: string, outra: string): boolean {
  const fim = (nome: string) => nome.replace(/^\//, '').split(':').at(-1) ?? nome

  return fim(uma) === fim(outra)
}

type Base = { id: string; origem: Origem; hora: number | null; noChat: boolean }

export function novaSkill(base: Base, skill: string, args: unknown): Registro {
  const nome = umaLinha(skill.replace(/^\//, '')) || 'skill'
  const enviado = argumentos(args)

  return {
    chamada: {
      ...base,
      tipo: 'skill',
      grupo: nome,
      nome,
      resumo: enviado === SEM_ARGUMENTOS ? 'sem argumentos' : umaLinha(enviado),
      situacao: 'andamento',
      duracao: null,
      tokens: enviado === SEM_ARGUMENTOS ? 0 : estimar(enviado),
    },
    detalhe: { enviado, extra: '', caminho: '' },
  }
}

/** Estimativa: cerca de 4 caracteres por token. */
export function estimar(texto: string): number {
  return Math.ceil(texto.length / 4)
}

type Tarefa = {
  tipo: string
  descricao: string
  prompt: string
  fundo: boolean
  filho: string | undefined
}

export function novoAgente(base: Base, tarefa: Tarefa): Registro {
  const nome = umaLinha(tarefa.descricao) || 'agente'

  return {
    chamada: {
      ...base,
      tipo: 'agente',
      grupo: umaLinha(tarefa.tipo) || 'agente',
      nome,
      resumo: nome,
      situacao: 'andamento',
      duracao: null,
      ...(tarefa.filho === undefined ? {} : { filho: tarefa.filho }),
      ...(tarefa.fundo ? { fundo: true } : {}),
    },
    detalhe: { enviado: seguro(tarefa.prompt), extra: '', caminho: '' },
  }
}

/** Da ferramenta para o registro; `null` quando não é MCP nem skill. */
export function daFerramenta(
  tool: string,
  args: Record<string, unknown>,
  base: Base,
): Registro | null {
  const classe = classificar(tool)
  if (classe === null) return null
  if (classe.tipo === 'skill') return novaSkill(base, String(args.skill ?? ''), args.args)

  return {
    chamada: {
      ...base,
      tipo: 'mcp',
      grupo: classe.grupo,
      nome: classe.nome,
      resumo: resumir(args),
      situacao: 'andamento',
      duracao: null,
      tokens: estimar(JSON.stringify(args)),
    },
    detalhe: { enviado: paraTexto(args), extra: '', caminho: '' },
  }
}

/** Segue a conversa e diz, a cada ponto, qual era o pedido e a mensagem de logo antes. */
function acompanhar(ehSubagente: boolean, agente: string) {
  let pedido: Pedido | null = null
  let mensagemAntes = ''

  return {
    ver(mensagem: Mensagem) {
      if (mensagem.role === 'user') {
        mensagemAntes = ''
        pedido = pedidoDe(mensagem.text) ?? pedido
      } else if (!['', '(no content)'].includes(mensagem.text.trim()))
        mensagemAntes = trecho(mensagem.text)
    },
    contexto: (): Contexto =>
      comValor({
        pedido: pedido?.texto,
        deQuem: ehSubagente ? undefined : pedido?.deQuem,
        agente: ehSubagente ? agente : undefined,
        mensagem: mensagemAntes,
      } as Contexto),
  }
}

/** O contexto de uma chamada só, sem ler parâmetros nem respostas das outras. */
export function contextoNaConversa(
  mensagens: readonly Mensagem[],
  ehSubagente: boolean,
  id: string,
): Contexto {
  const conversa = acompanhar(ehSubagente, '')
  for (const mensagem of mensagens) {
    conversa.ver(mensagem)
    if (mensagem.toolUses.some(uso => uso.tool_use_id === id)) return conversa.contexto()
  }

  return {}
}

export function doHistorico(
  mensagens: readonly Mensagem[],
  ehSubagente: boolean,
  agente = '',
): Registro[] {
  const lidas: Registro[] = []
  const esperando: Registro[] = []
  let barra: { nome: string; args: string } | null = null
  const conversa = acompanhar(ehSubagente, agente)

  mensagens.forEach((mensagem, indice) => {
    conversa.ver(mensagem)
    if (mensagem.role === 'user' && mensagem.text.startsWith(ABRE_SKILL)) {
      const caminho = limpar(mensagem.text.slice(ABRE_SKILL.length).split('\n')[0]?.trim() ?? '')
      let alvo: Registro | undefined
      if (barra === null) alvo = esperando.shift()
      else {
        alvo = novaSkill(
          { id: `historico-${indice}`, origem: 'voce', hora: null, noChat: false },
          barra.nome,
          barra.args,
        )
        alvo.chamada.situacao = 'ok'
        Object.assign(alvo.detalhe, conversa.contexto())
        lidas.push(alvo)
      }
      if (alvo !== undefined) {
        alvo.detalhe = { ...alvo.detalhe, extra: seguro(mensagem.text), caminho }
        alvo.chamada.tokens = (alvo.chamada.tokens ?? 0) + estimar(mensagem.text)
      }
    }
    if (mensagem.role === 'user') {
      const comando = /<command-name>\/?([^<]+)<\/command-name>/.exec(mensagem.text)?.[1]?.trim()
      const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(mensagem.text)?.[1]?.trim() ?? ''
      barra = comando === undefined ? null : { nome: comando, args }
    }
    for (const uso of mensagem.toolUses) {
      const base: Base = {
        id: uso.tool_use_id,
        origem: ehSubagente ? 'subagente' : 'claude',
        hora: null,
        noChat: !ehSubagente,
      }
      if (uso.tool === 'Agent') {
        const fundo = uso.input.run_in_background === true
        const agenteLido = novoAgente(base, {
          tipo: String(uso.input.subagent_type ?? 'general-purpose'),
          descricao: String(uso.input.description ?? ''),
          prompt: String(uso.input.prompt ?? ''),
          fundo,
          filho: uso.agentId,
        })
        Object.assign(agenteLido.detalhe, conversa.contexto())
        agenteLido.chamada.situacao = uso.isError
          ? 'erro'
          : uso.text === undefined
            ? 'andamento'
            : 'ok'
        // Em segundo plano, o texto da ferramenta é só o aviso de início.
        if (!fundo) agenteLido.detalhe.extra = seguro(uso.text ?? '')
        lidas.push(agenteLido)
        continue
      }
      const registro = daFerramenta(uso.tool, uso.input, base)
      if (registro === null) continue
      Object.assign(registro.detalhe, conversa.contexto())
      registro.chamada.situacao = uso.isError ? 'erro' : uso.text === undefined ? 'andamento' : 'ok'
      if (registro.chamada.tipo === 'mcp') {
        registro.detalhe.extra = seguro(uso.text ?? '')
        registro.chamada.tokens = (registro.chamada.tokens ?? 0) + estimar(uso.text ?? '')
      } else if (!uso.isError) esperando.push(registro)
      lidas.push(registro)
    }
  })

  return lidas
}

/** O que já estava na lista vence: tem horário e duração. */
export function juntar(atuais: readonly Chamada[], novas: readonly Chamada[]): Chamada[] {
  const vistos = new Set(atuais.map(uma => uma.id))

  return [...novas.filter(uma => !vistos.has(uma.id)), ...atuais].slice(-LIMITE_LISTA)
}
