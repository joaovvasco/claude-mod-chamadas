export type Tipo = 'mcp' | 'skill' | 'agente'
export type Situacao = 'andamento' | 'ok' | 'erro'
export type Origem = 'voce' | 'claude' | 'subagente' | 'automatica'

/** Uma linha do painel. Os textos longos ficam em `Detalhe`. */
export type Chamada = {
  id: string
  tipo: Tipo
  grupo: string
  nome: string
  resumo: string
  origem: Origem
  situacao: Situacao
  hora: number | null
  duracao: number | null
  /** Existe uma linha desta chamada no chat principal. */
  noChat: boolean
  /** Medidos no agente; estimados pelo tamanho no MCP e na skill. Ausente sem dado. */
  tokens?: number
  /** O subagente que fez esta chamada. */
  agentId?: string
  /** Na linha de um agente, o id dele. */
  filho?: string
  /** O agente roda em segundo plano. */
  fundo?: boolean
}

/** Tokens medidos de um agente. */
export type Consumo = {
  entrada: number
  saida: number
  cacheGravado: number
  cacheLido: number
}

/** Quem enviou o pedido: uma pessoa, ou um aviso, agendamento ou outra sessão. */
export type DeQuem = 'pessoa' | 'automatico'

/** O que cercou a chamada: só fatos registrados e texto já visível no chat. */
export type Contexto = {
  /** A mensagem que deu início à chamada; num subagente, a tarefa que ele recebeu. */
  pedido?: string
  /** Ausente quando não dá para saber. */
  deQuem?: DeQuem
  /** O tipo do subagente. */
  agente?: string
  /** A descrição da própria skill. */
  quandoUsar?: string
  /** O que o Claude escreveu no chat logo antes. */
  mensagem?: string
}

/** `enviado`: parâmetros ou argumentos. `extra`: resposta do MCP ou instruções da skill. */
export type Detalhe = {
  enviado: string
  extra: string
  caminho: string
  consumo?: Consumo
  /** A soma do que os turnos do agente informaram. */
  medido?: Consumo
} & Contexto

export type Vista = {
  aba: Tipo
  filtro: string
  aberta: string
  mostraExtra: boolean
  alternados: string[]
}

declare module 'claude-code' {
  interface PluginState {
    chamadas: {
      lista: Shaped<Chamada[]>
      sessao: Shaped<string>
      mouseNoIcone: Shaped<boolean>
      vista: Shaped<Vista>
      detalhe: StateFamily<Detalhe>
    }
  }
}
