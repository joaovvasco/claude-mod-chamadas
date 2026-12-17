import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Chamada, Consumo, Contexto, DeQuem, Detalhe, Origem, Vista } from '../types'
import { CIRCULO, CIRCULO_REALCE, ICONES } from './icones'
import {
  classificar,
  comValor,
  contextoDe,
  contextoNaConversa,
  daFerramenta,
  doHistorico,
  estimar,
  INTERNOS,
  juntar,
  LIMITE_LISTA,
  mesmaSkill,
  novaSkill,
  novoAgente,
  pedidoDe,
  seguro,
  trecho,
} from './modelo'
import type { Pedido, Registro } from './modelo'

const PAINEL = 'chamadas'
const TITULO = 'Chamadas'
const LINHAS_DESENHADAS = 200
const VISTA_INICIAL: Vista = {
  aba: 'mcp',
  filtro: '',
  aberta: '',
  mostraExtra: false,
  alternados: [],
}
const ORIGENS: Record<Origem, string> = {
  voce: 'Você, com /',
  claude: 'Claude',
  subagente: 'Subagente',
  automatica: 'Automática',
}

/** De onde veio um pedido, nas palavras do motor; o que não está aqui fica sem identificar. */
const DE_QUEM: Record<string, DeQuem> = {
  composer: 'pessoa',
  bridge: 'pessoa',
  sdk: 'pessoa',
  'slack-ping': 'pessoa',
  'auto-continuation': 'pessoa',
  'task-notification': 'automatico',
  'scheduled-trigger': 'automatico',
  peer: 'automatico',
  'peer-send-message': 'automatico',
  'projects-relay': 'automatico',
  channel: 'automatico',
  coordinator: 'automatico',
  observer: 'automatico',
  'observer-activity': 'automatico',
  plugin: 'automatico',
}
/** Quantas linhas do fim da conversa bastam para achar a mensagem de logo antes. */
const LINHAS_PERTO = 40

const SITUACOES: Record<Chamada['situacao'], string> = {
  andamento: 'em andamento',
  ok: 'concluída',
  erro: 'erro',
}
const LADO_CIRCULO = 36
const CONTORNO = '#8080804d'
const CARTAO = '#80808024'
const FUNDOS: Record<Vista['aba'], string> = {
  mcp: '#7f77dd40',
  skill: '#1d9e7540',
  agente: '#d85a3040',
}
const TINTAS: Record<Vista['aba'], string> = {
  mcp: 'autoAccept',
  skill: 'planMode',
  agente: '#d85a30',
}

const lista = atom({ plugin: 'chamadas', key: 'lista' } as const, [], { shape: 'lista-1' })
const sessao = atom({ plugin: 'chamadas', key: 'sessao' } as const, '', { shape: 'sessao-1' })
const mouseNoIcone = atom({ plugin: 'chamadas', key: 'mouseNoIcone' } as const, false, {
  shape: 'mouse-1',
})
const vista = atom({ plugin: 'chamadas', key: 'vista' } as const, VISTA_INICIAL, {
  shape: 'vista-2',
})
const detalhe = { plugin: 'chamadas', key: 'detalhe' } as const

type Motor = EngineInterface

/** Skills em execução pela ferramenta Skill: a expansão do texto pertence a elas. */
let emCurso: { id: string; skill: string }[] = []
/** A última barra digitada: diz que a skill foi pedida por você, e com quais argumentos. */
let barra: { nome: string; args: string } | null = null
let contagem = 0
/** Pedidos enviados que ainda não começaram um turno. */
let fila: { pedido: Pedido | null; parada: boolean }[] = []
/** O pedido do turno em curso: `null` se começou sem pedido, `undefined` se não foi visto começar. */
let pedidoAtual: Pedido | null | undefined
/** A tarefa de cada subagente, pelo id dele. */
const tarefas = new Map<string, string>()
/** Onde o painel foi desenhado por último: como cartão, ou inteiro. */
let minimizado = false
let preparando: Promise<void> = Promise.resolve()

async function guardarDetalhes($: Motor, registros: readonly Registro[]) {
  for (const { chamada, detalhe: texto } of registros)
    await $.state.set({ ...detalhe, id: chamada.id }, texto)
}

async function historico($: Motor): Promise<Registro[]> {
  const principal = await $.session.messages()
  if ('deny' in principal) return []
  const lidas = doHistorico(principal, false)
  for (const mensagem of principal)
    for (const uso of mensagem.toolUses) {
      if (uso.agentId === undefined) continue
      const doAgente = await $.session.messages({ agentId: uso.agentId })
      const tipo = seguro(String(uso.input.subagent_type ?? ''))
      if ('deny' in doAgente) continue
      for (const um of doHistorico(doAgente, true, tipo)) {
        um.chamada.agentId = uso.agentId
        lidas.push(um)
      }
    }

  return lidas
}

/** Garante que a lista é da sessão corrente; noutra sessão, recomeça do histórico dela. */
async function conferir($: Motor, releitura: boolean) {
  const id = await $.session.id()
  const mesma = (await read($, sessao)) === id
  if (mesma && !releitura) return
  if (!mesma) {
    await update($, sessao, () => id)
    await update($, lista, () => [])
    await update($, vista, antes => ({ ...antes, filtro: '', aberta: '', mostraExtra: false }))
    emCurso = []
    barra = null
    tarefas.clear()
    fila = []
    pedidoAtual = undefined
  }
  const conhecidos = new Set((await read($, lista)).map(uma => uma.id))
  const lidas = await historico($)
  // Quem já estava na lista ganha só o contexto que faltava.
  for (const { chamada, detalhe: texto } of lidas)
    if (conhecidos.has(chamada.id)) await situar($, chamada.id, contextoDe(texto))
  const novas = lidas
    .filter(um => !conhecidos.has(um.chamada.id))
    // A barra já foi vista ao vivo nesta sessão, sob outro id.
    .filter(um => !mesma || !um.chamada.id.startsWith('historico-'))
  await guardarDetalhes($, novas)
  await update($, lista, antes => juntar(antes, novas.map(um => um.chamada)))
}

/** Uma conferência por vez; uma falha aqui nunca derruba a chamada em andamento. */
function preparar($: Motor, releitura = false): Promise<void> {
  preparando = preparando
    .then(() => conferir($, releitura))
    .catch((falha: unknown) => $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' }))

  return preparando
}

async function anotar($: Motor, registro: Registro) {
  try {
    await $.state.set({ ...detalhe, id: registro.chamada.id }, registro.detalhe)
    await update($, lista, antes =>
      [...antes.filter(uma => uma.id !== registro.chamada.id), registro.chamada].slice(-LIMITE_LISTA),
    )
  } catch (falha) {
    $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' })
  }
}

async function concluir(
  $: Motor,
  id: string,
  situacao: Chamada['situacao'],
  extra: string | null,
  tokens = 0,
) {
  try {
    const agora = await $.clock.now()
    if (extra !== null) await completar($, id, { extra })
    await update($, lista, antes =>
      antes.map(uma =>
        uma.id === id
          ? {
              ...uma,
              situacao,
              duracao: uma.hora === null ? null : Math.max(0, agora - uma.hora),
              ...(tokens > 0 ? { tokens: (uma.tokens ?? 0) + tokens } : {}),
            }
          : uma,
      ),
    )
  } catch (falha) {
    $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' })
  }
}

async function completar($: Motor, id: string, parte: Partial<Detalhe>) {
  const { value } = await $.state.get({ ...detalhe, id })
  await $.state.set({ ...detalhe, id }, { enviado: '', extra: '', caminho: '', ...value, ...parte })
}

/** Junta o contexto de uma chamada: o que já se sabia vence. */
async function situar($: Motor, id: string, contexto: Contexto) {
  const { value } = await $.state.get({ ...detalhe, id })
  if (value === undefined) return
  // Quem enviou só vale junto com o pedido: um pedido já visto ao vivo não ganha outro autor.
  const { deQuem, ...resto } = contexto
  const novo: Contexto = 'pedido' in value || deQuem === undefined ? resto : { ...resto, deQuem }
  const faltava = Object.keys(novo).some(campo => !(campo in value))
  if (faltava) await $.state.set({ ...detalhe, id }, { ...novo, ...value })
}

function pedidoVisto(pedido: Pedido | null): Contexto {
  return comValor({ pedido: pedido?.texto, deQuem: pedido?.deQuem } as Contexto)
}

/** O que se sabe do pedido no momento da chamada. */
async function contextoAoVivo($: Motor, agentId: string | undefined): Promise<Contexto> {
  if (agentId === undefined)
    return pedidoAtual === undefined ? {} : { pedido: '', ...pedidoVisto(pedidoAtual) }
  const agentes = await $.agent.list().catch(() => [])

  return comValor({
    pedido: tarefas.get(agentId),
    agente: agentes.find(um => um.id === agentId)?.type,
  } as Contexto)
}

function totalDe(consumo: Consumo | undefined): number {
  if (consumo === undefined) return 0

  return consumo.entrada + consumo.saida + consumo.cacheGravado + consumo.cacheLido
}

type Uso = {
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens: number
  cache_read_input_tokens: number
}

function somar(usos: readonly Uso[], antes?: Consumo): Consumo {
  return usos.reduce<Consumo>(
    (soma, uso) => ({
      entrada: soma.entrada + uso.input_tokens,
      saida: soma.saida + uso.output_tokens,
      cacheGravado: soma.cacheGravado + uso.cache_creation_input_tokens,
      cacheLido: soma.cacheLido + uso.cache_read_input_tokens,
    }),
    antes ?? { entrada: 0, saida: 0, cacheGravado: 0, cacheLido: 0 },
  )
}

async function linhaDoAgente($: Motor, agentId: string): Promise<Chamada | undefined> {
  return (await read($, lista)).find(uma => uma.filho === agentId)
}

/** Atualiza o consumo do agente: o que o motor acumula dele, ou a soma dos turnos. */
async function medir($: Motor, agentId: string, uso?: Uso) {
  try {
    const linha = await linhaDoAgente($, agentId)
    if (linha === undefined) return
    const { value } = await $.state.get({ ...detalhe, id: linha.id })
    const agentes = await $.agent.list().catch(() => [])
    const usos = agentes.find(um => um.id === agentId)?.usage
    const vivo = usos === undefined ? undefined : somar(usos)
    const medido = uso === undefined ? value?.medido : somar([uso], value?.medido)
    const consumo = [value?.consumo, vivo, medido].reduce((maior, um) =>
      totalDe(um) > totalDe(maior) ? um : maior,
    )
    if (consumo === undefined) return
    await completar($, linha.id, { consumo, ...(medido === undefined ? {} : { medido }) })
    await update($, lista, antes =>
      antes.map(uma => (uma.id === linha.id ? { ...uma, tokens: totalDe(consumo) } : uma)),
    )
  } catch (falha) {
    $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' })
  }
}

/** Da conversa: a mensagem do Claude logo antes da chamada e, se não foi visto, o pedido. */
async function lerConversa($: Motor, id: string, agentId: string | undefined) {
  try {
    const perto = await $.session.messages({
      last: LINHAS_PERTO,
      ...(agentId === undefined ? {} : { agentId }),
    })
    if ('deny' in perto) return
    await situar($, id, contextoNaConversa(perto, agentId !== undefined, id))
  } catch (falha) {
    $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' })
  }
}

/** O que o painel escreve em Tipo. */
function tipoDe(uma: Chamada, texto: Detalhe | undefined): string {
  if (uma.origem === 'voce') return 'Pedido explícito'
  if (uma.origem === 'automatica') return 'Automática'
  if (uma.origem === 'subagente')
    return texto?.agente === undefined ? 'Subagente' : `Subagente (${texto.agente})`
  if (texto?.deQuem === undefined) return 'Não identificado'

  return texto.deQuem === 'pessoa' ? 'Escolha do Claude' : 'Automática'
}

/** As linhas da Requisição; a que não tem dado não aparece. */
function linhasDe(uma: Chamada, texto: Detalhe | undefined): [string, string][] {
  const todas: [string, string | undefined][] = [
    ['Tipo', tipoDe(uma, texto)],
    ['Pedido', texto?.pedido],
    ['Quando usar', uma.tipo === 'skill' ? texto?.quandoUsar : undefined],
    ['Mensagem do Claude', texto?.mensagem],
  ]

  return todas.filter((um): um is [string, string] => um[1] !== undefined && um[1] !== '')
}

/** Só a pedido da pessoa. Fecha antes, porque abrir um cartão minimizado não o expande. */
async function abrirPainel($: Motor) {
  await $.ui.close({ id: PAINEL })
  minimizado = false
  await $.ui.open({ id: PAINEL, title: TITULO })
}

/** O ícone: fecha o painel que está à vista; fechado, coberto ou minimizado, abre. */
async function alternarPainel($: Motor) {
  const painel = (await $.ui.panes()).find(um => um.id === PAINEL)
  const aVista = painel !== undefined && painel.isShown && painel.isPlaced && !minimizado
  if (aVista) await $.ui.close({ id: PAINEL })
  else await abrirPainel($)
}

/** Grupos e chamadas de um tipo, como em `3|20`. */
function gruposEChamadas(todas: readonly Chamada[], tipo: Vista['aba']): string {
  const doTipo = todas.filter(uma => uma.tipo === tipo)

  return `${new Set(doTipo.map(uma => uma.grupo)).size}|${doTipo.length}`
}

function milhar(numero: number): string {
  return String(numero).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function curto(numero: number): string {
  return numero < 1000 ? String(numero) : `${(numero / 1000).toFixed(1).replace('.', ',')} mil`
}

/** Na linha: `48,2 mil tokens`; o `≈` marca o que é estimado. */
function tokensDe(tipo: Chamada['tipo'], tokens: number | undefined): string {
  if (tokens === undefined || tokens === 0) return ''

  return `${tipo === 'agente' ? '' : '≈ '}${curto(tokens)} tokens`
}

/** Na linha aberta, com as partes medidas do agente. */
function tokensAbertos(uma: Chamada, texto: Detalhe | undefined): string {
  if (uma.tokens === undefined || uma.tokens === 0) return ''
  if (uma.tipo !== 'agente') return `≈ ${milhar(uma.tokens)} (estimado)`
  const c = texto?.consumo
  if (c === undefined) return milhar(uma.tokens)

  return `${milhar(uma.tokens)} (entrada ${milhar(c.entrada)} · saída ${milhar(c.saida)} · cache ${milhar(c.cacheGravado + c.cacheLido)})`
}

/** O que o agente chamou, como em `2 MCPs · 1 Skills`. */
function usouDe(uma: Chamada, todas: readonly Chamada[]): string {
  if (uma.filho === undefined) return ''
  const dele = todas.filter(um => um.agentId === uma.filho)
  const mcps = dele.filter(um => um.tipo === 'mcp').length
  const skills = dele.filter(um => um.tipo === 'skill').length

  return mcps + skills === 0 ? '' : `${mcps} MCPs · ${skills} Skills`
}

function relogio(hora: number | null): string {
  if (hora === null) return '--:--'
  const quando = new Date(hora)
  const dois = (numero: number) => String(numero).padStart(2, '0')

  return `${dois(quando.getHours())}:${dois(quando.getMinutes())}`
}

function tempo(duracao: number | null): string {
  return duracao === null ? '' : `${(duracao / 1000).toFixed(1).replace('.', ',')} s`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'chamadas',
      description: 'Mostra os MCPs, as Skills e os agentes chamados nesta sessão',
    })
    const saiu = await next(e)
    await preparar($, true)

    return saiu
  })

  on('command.run', { command: 'chamadas' }, async $ => {
    await preparar($, true)
    await abrirPainel($)

    return { text: 'Painel de chamadas aberto.', isTextDisplayOnly: true }
  })

  on('command.run', ($, e, next) => {
    barra = { nome: e.command, args: e.args }

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const digitado = /^\/([\w:.-]+)\s*([\s\S]*)$/.exec(e.text.trim())
    barra = digitado === null ? null : { nome: digitado[1] ?? '', args: digitado[2] ?? '' }
    const lido = pedidoDe(e.text)
    const deQuem = DE_QUEM[e.origin.kind]
    const pedido =
      lido === null ? null : { texto: lido.texto, ...(deQuem === undefined ? {} : { deQuem }) }
    await preparar($)
    fila = [...fila, { pedido, parada: e.turnId === undefined }].slice(-20)

    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const id = e.tool_use_id === '' ? '' : e.tool_use_id
    let registro: Registro | null = null
    try {
      await preparar($)
      const hora = await $.clock.now()
      registro = novoAgente(
        {
          id: id === '' ? `agente-${hora}-${(contagem += 1)}` : id,
          origem: e.parentAgentId === undefined ? 'claude' : 'subagente',
          hora,
          noChat: id !== '' && e.parentAgentId === undefined,
        },
        {
          tipo: e.subagentType,
          descricao: e.description,
          prompt: e.prompt,
          fundo: e.background,
          filho: undefined,
        },
      )
      if (e.parentAgentId !== undefined) registro.chamada.agentId = e.parentAgentId
      Object.assign(registro.detalhe, await contextoAoVivo($, e.parentAgentId))
      // Um fluxo de trabalho usa a mesma chamada em vários agentes.
      const repetida = (await read($, lista)).some(uma => uma.id === registro?.chamada.id)
      if (repetida) registro.chamada.id = `agente-${hora}-${(contagem += 1)}`
      await anotar($, registro)
    } catch (falha) {
      $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' })
    }
    const saiu = await next(e)
    if (registro === null) return saiu
    const { id: linha } = registro.chamada
    if (saiu.deny !== undefined) await concluir($, linha, 'erro', seguro(saiu.deny))
    else if (saiu.agentId !== undefined) {
      const filho = saiu.agentId
      await update($, lista, antes =>
        antes.map(uma => (uma.id === linha ? { ...uma, filho } : uma)),
      )
    }
    await lerConversa($, linha, e.parentAgentId)

    return saiu
  })

  on('turn.complete', async ($, e, next) => {
    const { agentId } = e
    if (agentId === undefined) return next(e)
    try {
      const linha = await linhaDoAgente($, agentId)
      if (linha !== undefined) {
        const situacao = e.reason === 'answer' ? 'ok' : 'erro'
        await concluir($, linha.id, situacao, seguro(e.answer))
        await medir($, agentId, e.usage)
      }
    } catch (falha) {
      $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' })
    }

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      await preparar($)
      const lido = pedidoDe(e.text)
      const igual = fila.findIndex(um => lido !== null && um.pedido?.texto === lido.texto)
      // Enviado com a sessão parada, começa o turno mesmo que o texto chegue reescrito.
      const naFila = igual >= 0 ? igual : fila.findLastIndex(um => um.parada)
      // Sem origem conhecida, o texto aparece e o tipo fica sem identificar.
      const daFila = naFila >= 0 ? fila[naFila]?.pedido : undefined
      pedidoAtual = daFila ?? (lido === null ? null : { texto: lido.texto })
      if (naFila >= 0) fila = fila.slice(naFila + 1)
    } else {
      await update($, lista, antes =>
        antes.map(uma =>
          uma.filho === e.agentId ? { ...uma, situacao: 'andamento' as const } : uma,
        ),
      )
      const tarefa = trecho(e.text)
      if (tarefa !== '') tarefas.set(e.agentId, tarefa)
    }

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    const saiu = await next(e)
    if (e.reason === 'clear' || e.reason === 'resume') $.clock.after(300, () => void preparar($))

    return saiu
  })

  on('tool.call', async ($, e, next) => {
    if (classificar(e.tool) === null) return next(e)

    await preparar($)
    const { tool, tool_use_id: id, agentId, requestMeta, ...args } = e as typeof e &
      Record<string, unknown>
    let registro: Registro | null = null
    try {
      registro = daFerramenta(tool, args, {
        id,
        origem: agentId === undefined ? 'claude' : 'subagente',
        hora: await $.clock.now(),
        noChat: agentId === undefined,
      })
      if (registro !== null) {
        if (agentId !== undefined) {
          registro.chamada.agentId = agentId
          await medir($, agentId)
        }
        Object.assign(registro.detalhe, await contextoAoVivo($, agentId))
        await anotar($, registro)
      }
    } catch (falha) {
      $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' })
    }
    const ehSkill = registro?.chamada.tipo === 'skill'
    if (registro !== null && ehSkill) emCurso = [...emCurso, { id, skill: registro.chamada.nome }]
    try {
      const saiu = await next(e)
      const recusa = saiu.deny
      const resposta = seguro(recusa ?? saiu.text ?? '')
      const falhou = recusa !== undefined || saiu.isError === true
      // Na skill, o extra são as instruções; só a falha ocupa o lugar delas.
      // Na skill, o que pesa são as instruções, somadas quando elas carregam.
      const peso = ehSkill ? 0 : estimar(recusa ?? saiu.text ?? '')
      await concluir($, id, falhou ? 'erro' : 'ok', ehSkill && !falhou ? null : resposta, peso)

      return saiu
    } catch (falha) {
      await concluir($, id, 'erro', seguro(String(falha)))
      throw falha
    } finally {
      emCurso = emCurso.filter(uma => uma.id !== id)
      await lerConversa($, id, agentId)
    }
  })

  on('skill.prompt', async ($, e, next) => {
    const saiu = await next(e)
    try {
      const extra = seguro(saiu.text)
      const caminho = seguro(e.path ?? '')
      const quando = [e.frontmatter.description, e.frontmatter.when_to_use]
        .filter(um => typeof um === 'string')
        .join(' ')
      const quandoUsar = trecho(quando)
      const dona = emCurso.find(uma => mesmaSkill(uma.skill, e.skill))
      if (dona !== undefined) {
        await completar($, dona.id, { extra, caminho, ...comValor({ quandoUsar }) })
        const peso = estimar(saiu.text)
        await update($, lista, antes =>
          antes.map(uma =>
            uma.id === dona.id ? { ...uma, tokens: (uma.tokens ?? 0) + peso } : uma,
          ),
        )

        return saiu
      }
      await preparar($)
      const sua = barra !== null && mesmaSkill(barra.nome, e.skill) ? barra : null
      barra = sua === null ? barra : null
      const hora = await $.clock.now()
      const registro = novaSkill(
        {
          id: `ao-vivo-${hora}-${(contagem += 1)}`,
          origem: sua === null ? 'automatica' : 'voce',
          hora,
          noChat: false,
        },
        e.skill,
        sua?.args ?? '',
      )
      registro.chamada.situacao = 'ok'
      registro.chamada.tokens = (registro.chamada.tokens ?? 0) + estimar(saiu.text)
      const digitado = sua === null ? '' : trecho(`/${sua.nome} ${sua.args}`)
      registro.detalhe = {
        ...registro.detalhe,
        extra,
        caminho,
        ...comValor({ quandoUsar, pedido: digitado }),
      }
      await anotar($, registro)
    } catch (falha) {
      $.ui.log(`chamadas: ${String(falha)}`, { to: 'debug' })
    }

    return saiu
  })

  on('ui.message', { element: 'alvo' }, async ($, e, next) => {
    if (e.data === 'abrir') await alternarPainel($)
    else await update($, mouseNoIcone, () => e.data === 'entrou')

    return next(e)
  })

  // Um ícone sempre à vista, à direita, logo acima do campo de mensagem, abre o painel inteiro.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const desktop = e.surface === 'desktop' ? $.ui.resolve(e) : undefined
    const todas = await read($, lista)

    return (
      <Box justifyContent="flex-end" alignItems="center" gap={1}>
        <Text dimColor>
          {`${gruposEChamadas(todas, 'mcp')} MCPs · ${gruposEChamadas(todas, 'skill')} Skills · ${gruposEChamadas(todas, 'agente')} Agentes`}
        </Text>
        {desktop === undefined ? (
          <Button key="abrir-painel" plain label="Chamadas" onPress={() => alternarPainel($)} />
        ) : (
          // Nesta barra o app põe margem e moldura em todo botão: a área de clique é um Client.
          <Box flexShrink={0}>
            <desktop.Svg
              source={(await read($, mouseNoIcone)) ? CIRCULO_REALCE : CIRCULO}
              alt="Abrir ou fechar o painel de chamadas"
              width={LADO_CIRCULO}
              height={LADO_CIRCULO}
            />
            <Box position="absolute" top={0} left={0} right={0} bottom={0} alignItems="stretch">
              <desktop.Client key="alvo" module="./alvo.tsx" width="100%" height="100%" />
            </Box>
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const { Box, Text, Button, Input, Code } = $.ui.resolve(e)
    // No app desktop um botão mostra só o texto do rótulo: cores e ícones ficam fora dele.
    const Svg = e.surface === 'desktop' ? $.ui.resolve(e).Svg : undefined
    const todas = await read($, lista)
    const v = await read($, vista)

    minimizado = e.props.placement === 'widget'
    if (minimizado) {
      const ultima = todas.at(-1)
      const doTipo = (tipo: Vista['aba']) => todas.filter(uma => uma.tipo === tipo).length
      const resumoDe = (tipo: Vista['aba'], nome: string) => (
        <Box alignItems="center" gap="sm">
          {Svg !== undefined && <Svg source={ICONES[tipo]} alt={nome} width={16} height={16} />}
          <Text>{`${doTipo(tipo)} ${nome}`}</Text>
        </Box>
      )

      return (
        <Box flexDirection="column" gap="sm">
          <Box alignItems="center" gap="md">
            {resumoDe('mcp', 'MCPs')}
            {resumoDe('skill', 'Skills')}
            {resumoDe('agente', 'Agentes')}
          </Box>
          {ultima !== undefined && (
            <Text size="caption" dimColor wrap="truncate-end">
              {`Última: ${ultima.nome}`}
            </Text>
          )}
          <Button key="expandir" label="Abrir painel" onPress={() => abrirPainel($)} />
        </Box>
      )
    }
    const ehMcp = v.aba === 'mcp'
    const ehAgente = v.aba === 'agente'
    const daAba = todas.filter(uma => uma.tipo === v.aba)
    const busca = v.filtro.trim().toLowerCase()
    const enviados =
      busca === ''
        ? []
        : await Promise.all(
            daAba.map(async uma => (await $.state.get({ ...detalhe, id: uma.id })).value?.enviado ?? ''),
          )
    const achadas = daAba.filter((uma, indice) =>
      `${uma.grupo} ${uma.nome} ${uma.resumo} ${enviados[indice] ?? ''}`.toLowerCase().includes(busca),
    )
    const visiveis = achadas.slice(-LINHAS_DESENHADAS)
    const erros = achadas.filter(uma => uma.situacao === 'erro').length
    const grupos = [...new Set(visiveis.map(uma => uma.grupo))].sort(
      (a, b) => Number(a === INTERNOS) - Number(b === INTERNOS),
    )
    const aberta = v.aberta === '' ? undefined : visiveis.find(uma => uma.id === v.aberta)
    const { value: texto } =
      aberta === undefined ? { value: undefined } : await $.state.get({ ...detalhe, id: aberta.id })
    const quantas = (tipo: Vista['aba']) => todas.filter(uma => uma.tipo === tipo).length
    const mudar = (parte: Partial<Vista>) => update($, vista, antes => ({ ...antes, ...parte }))
    const filtrar = (valor: string) => mudar({ filtro: valor })
    const abrirAba = (aba: Vista['aba']) =>
      mudar({ aba, filtro: '', aberta: '', mostraExtra: false })

    const botoes = (uma: Chamada) => (
      <Box flexDirection="row" flexWrap="wrap" gap={1} marginTop={1}>
        <Button
          key="extra"
          label={`${v.mostraExtra ? 'Ocultar' : 'Mostrar'} resposta`}
          onPress={() => update($, vista, antes => ({ ...antes, mostraExtra: !antes.mostraExtra }))}
        />
        <Button
          key="copiar"
          label="Copiar"
          onPress={async toque => {
            const enviado = texto?.enviado ?? ''
            const copia = v.mostraExtra ? `${enviado}\n\n${texto?.extra ?? ''}` : enviado
            const { isCopied } = await $.ui.copy({ text: copia, surface: toque.surface })
            $.ui.toast(isCopied ? 'Copiado' : 'Não foi possível copiar aqui')
          }}
        />
        {uma.noChat && (
          <Button
            key="ver"
            label="Ver no chat"
            onPress={async () => {
              const foi = await $.ui
                .scroll({ to: { requestId: uma.id }, block: 'center' })
                .catch((falha: unknown) => ({ deny: String(falha) }))
              if (foi.deny !== undefined) $.ui.toast('Não foi possível ir até a chamada')
            }}
          />
        )}
      </Box>
    )
    const campo = (
      <Input
        key={`filtro-${v.aba}`}
        placeholder="Filtrar por nome ou conteúdo"
        submitLabel="filtrar"
        onInput={filtrar}
        onSubmit={filtrar}
      />
    )

    const nomeDoEnviado = ehMcp ? 'Parâmetros' : ehAgente ? 'Prompt enviado' : 'Argumentos'
    const comTokens = (uma: Chamada): [string, string][] => {
      const linhasDele = linhasDe(uma, texto)
      const tokens = tokensAbertos(uma, texto)

      return tokens === '' ? linhasDele : [...linhasDele, ['Tokens', tokens]]
    }
    const detalhes = (uma: Chamada) => {
      const enviado = texto?.enviado ?? ''
      const extra = texto?.extra ?? ''

      return (
        <Box flexDirection="column" paddingLeft={2} marginBottom={1}>
          <Text bold>Requisição</Text>
          {comTokens(uma).map(([nome, valor]) => (
            <Box flexDirection="column">
              <Text dimColor>{nome}</Text>
              <Box paddingLeft={2}>
                <Text>{valor}</Text>
              </Box>
            </Box>
          ))}
          <Text dimColor>{nomeDoEnviado}</Text>
          <Code source={enviado} {...(ehMcp ? { language: 'json' } : {})} />
          {usouDe(uma, todas) !== '' && <Text dimColor>{`Usou: ${usouDe(uma, todas)}`}</Text>}
          {v.mostraExtra && (
            <Box flexDirection="column" marginTop={1}>
              <Text bold>Resposta</Text>
              {!ehMcp && texto !== undefined && texto.caminho !== '' && (
                <Text dimColor>{`Instruções carregadas de ${texto.caminho}`}</Text>
              )}
              <Code source={extra === '' ? '(nada guardado)' : extra} />
            </Box>
          )}
          {botoes(uma)}
        </Box>
      )
    }

    const trocarGrupo = (chave: string) =>
      update($, vista, antes => ({
        ...antes,
        alternados: antes.alternados.includes(chave)
          ? antes.alternados.filter(um => um !== chave)
          : [...antes.alternados, chave],
      }))
    const abrirLinha = (id: string) =>
      update($, vista, antes => ({
        ...antes,
        aberta: antes.aberta === id ? '' : id,
        mostraExtra: false,
      }))
    const estaFechado = (grupo: string) =>
      busca === '' && (grupo === INTERNOS) !== v.alternados.includes(`${v.aba}:${grupo}`)
    const gasto = achadas.reduce((soma, uma) => soma + (uma.tokens ?? 0), 0)
    const contagemDe = `${grupos.length} ${ehMcp ? 'grupos' : ehAgente ? 'tipos' : 'skills'} · ${achadas.length} chamadas${erros > 0 ? ` · ${erros} com erro` : ''}${gasto > 0 ? ` · ${tokensDe(v.aba, gasto)}` : ''}${busca === '' ? '' : ` · filtro: ${v.filtro.trim()}`}${achadas.length > visiveis.length ? ` · mostrando as últimas ${visiveis.length}` : ''}`
    const vazio =
      busca !== ''
        ? 'Nenhuma chamada corresponde ao filtro.'
        : ehMcp
          ? 'Nenhum MCP chamado nesta sessão.'
          : ehAgente
            ? 'Nenhum agente invocado nesta sessão.'
            : 'Nenhuma skill chamada nesta sessão.'

    if (Svg !== undefined) {
      const icone = (nome: keyof typeof ICONES, alt: string, lado = 16) => (
        <Box flexShrink={0}>
          <Svg source={ICONES[nome]} alt={alt} width={lado} height={lado} />
        </Box>
      )
      const etiqueta = (numero: number, tipo: Vista['aba']) => (
        <Box
          flexShrink={0}
          borderStyle="round"
          borderColor={FUNDOS[tipo]}
          backgroundColor={FUNDOS[tipo]}
          paddingX="sm"
          paddingY={0}
        >
          <Text size="caption" color={TINTAS[tipo]}>
            {String(numero)}
          </Text>
        </Box>
      )
      const aba = (tipo: Vista['aba'], nome: string) => (
        <Box
          flexGrow={1}
          width="33%"
          justifyContent="center"
          alignItems="center"
          gap="sm"
          borderStyle="round"
          borderColor={v.aba === tipo ? 'promptBorder' : CONTORNO}
          {...(v.aba === tipo ? { backgroundColor: CARTAO } : {})}
          paddingX="md"
          paddingY="sm"
        >
          {icone(tipo, nome)}
          <Button
            key={`aba-${tipo}`}
            plain
            label={nome}
            {...(v.aba === tipo ? {} : { dimColor: true })}
            onPress={() => abrirAba(tipo)}
          />
          {etiqueta(quantas(tipo), tipo)}
        </Box>
      )

      const linhaDoBloco = (nome: string, valor: unknown) => (
        <Box gap="md" alignItems="flex-start">
          <Box width="26%" flexShrink={0}>
            <Text size="footnote" dimColor>
              {nome}
            </Text>
          </Box>
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            {valor as never}
          </Box>
        </Box>
      )
      const bloco = (simbolo: 'requisicao' | 'resposta', nome: string, miolo: unknown[]) => (
        <Box
          flexDirection="column"
          gap="sm"
          borderStyle="round"
          borderColor={CONTORNO}
          paddingX="md"
          paddingY="sm"
        >
          <Box alignItems="center" gap="sm">
            {icone(simbolo, nome)}
            <Text bold>{nome}</Text>
          </Box>
          {miolo as never}
        </Box>
      )

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" marginBottom="md">
            {aba('mcp', 'MCPs')}
            {aba('skill', 'Skills')}
            {aba('agente', 'Agentes')}
          </Box>
          {campo}
          <Box marginY="sm">
            <Text size="caption" dimColor>
              {contagemDe}
            </Text>
          </Box>
          {achadas.length === 0 && <Text dimColor>{vazio}</Text>}
          {grupos.map(grupo => {
            const fechado = estaFechado(grupo)
            const doGrupo = visiveis.filter(uma => uma.grupo === grupo)

            return (
              <Box flexDirection="column">
                <Box
                  alignItems="center"
                  gap="sm"
                  borderStyle="round"
                  borderColor={CONTORNO}
                  paddingX="md"
                  paddingY="sm"
                >
                  {icone(fechado ? 'fechado' : 'aberto', fechado ? 'Grupo fechado' : 'Grupo aberto')}
                  <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
                    <Button
                      key={`grupo:${v.aba}:${grupo}`}
                      plain
                      label={grupo}
                      onPress={() => trocarGrupo(`${v.aba}:${grupo}`)}
                    />
                  </Box>
                  {etiqueta(doGrupo.length, v.aba)}
                </Box>
                {!fechado &&
                  doGrupo.map(uma => (
                    <Box flexDirection="column">
                      <Box
                        alignItems="center"
                        gap="sm"
                        borderStyle="round"
                        borderColor={CONTORNO}
                        paddingX="md"
                        paddingY="sm"
                      >
                        <Box flexShrink={0}>
                          <Text dimColor tabular>
                            {relogio(uma.hora)}
                          </Text>
                        </Box>
                        <Box flexShrink={0}>
                          <Button
                            key={`linha:${daAba.indexOf(uma)}:${v.aba}`}
                            plain
                            label={ehMcp ? uma.nome : ORIGENS[uma.origem]}
                            onPress={() => abrirLinha(uma.id)}
                          />
                        </Box>
                        <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
                          {uma.resumo !== '' && (
                            <Button
                              key={`resumo:${daAba.indexOf(uma)}:${v.aba}`}
                              plain
                              dimColor
                              label={uma.resumo}
                              onPress={() => abrirLinha(uma.id)}
                            />
                          )}
                        </Box>
                        {ehMcp && uma.origem === 'subagente' && (
                          <Text size="caption" dimColor>
                            subagente
                          </Text>
                        )}
                        {uma.fundo === true && (
                          <Text size="caption" dimColor>
                            segundo plano
                          </Text>
                        )}
                        {tokensDe(uma.tipo, uma.tokens) !== '' && (
                          <Box flexShrink={0}>
                            <Text dimColor tabular>
                              {tokensDe(uma.tipo, uma.tokens)}
                            </Text>
                          </Box>
                        )}
                        {(ehMcp || ehAgente) && uma.duracao !== null && (
                          <Box flexShrink={0}>
                            <Text dimColor tabular>
                              {tempo(uma.duracao)}
                            </Text>
                          </Box>
                        )}
                        {icone(uma.situacao, SITUACOES[uma.situacao])}
                      </Box>
                      {aberta?.id === uma.id && (
                        <Box
                          flexDirection="column"
                          backgroundColor={CARTAO}
                          borderStyle="round"
                          borderColor={CARTAO}
                          marginLeft="md"
                          marginTop="xs"
                          marginBottom="md"
                          paddingX="md"
                          paddingY="md"
                          gap="sm"
                        >
                          {bloco(
                            'requisicao',
                            'Requisição',
                            [
                              ...comTokens(uma).map(([nome, valor]) =>
                                linhaDoBloco(nome, <Text size="footnote">{valor}</Text>),
                              ),
                              linhaDoBloco(
                                nomeDoEnviado,
                                <Text mono size="footnote">
                                  {texto?.enviado ?? ''}
                                </Text>,
                              ),
                              usouDe(uma, todas) !== '' &&
                                linhaDoBloco('Usou', <Text size="footnote">{usouDe(uma, todas)}</Text>),
                            ],
                          )}
                          {v.mostraExtra &&
                            bloco('resposta', 'Resposta', [
                              !ehMcp && texto !== undefined && texto.caminho !== '' && (
                                <Text size="caption" dimColor>
                                  {`Instruções carregadas de ${texto.caminho}`}
                                </Text>
                              ),
                              <Text mono size="footnote">
                                {texto === undefined || texto.extra === '' ? '(nada guardado)' : texto.extra}
                              </Text>,
                            ])}
                          {botoes(uma)}
                        </Box>
                      )}
                    </Box>
                  ))}
              </Box>
            )
          })}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1} marginBottom={1}>
          <Button
            key="aba-mcp"
            label={`MCPs (${quantas('mcp')})`}
            variant={ehMcp ? 'primary' : 'secondary'}
            onPress={() => abrirAba('mcp')}
          />
          <Button
            key="aba-skill"
            label={`Skills (${quantas('skill')})`}
            variant={v.aba === 'skill' ? 'primary' : 'secondary'}
            onPress={() => abrirAba('skill')}
          />
          <Button
            key="aba-agente"
            label={`Agentes (${quantas('agente')})`}
            variant={ehAgente ? 'primary' : 'secondary'}
            onPress={() => abrirAba('agente')}
          />
        </Box>
        {campo}
        <Text dimColor>
          {contagemDe}
        </Text>
        {achadas.length === 0 && <Text dimColor>{vazio}</Text>}
        {grupos.map(grupo => {
          const chave = `${v.aba}:${grupo}`
          const fechado = estaFechado(grupo)
          const doGrupo = visiveis.filter(uma => uma.grupo === grupo)

          return (
            <Box flexDirection="column" marginTop={1}>
              <Button
                key={`grupo:${chave}`}
                plain
                onPress={() => trocarGrupo(chave)}
              >
                <Text bold>{`${fechado ? '▸' : '▾'} ${grupo}`}</Text>
                <Text dimColor>{` (${doGrupo.length})`}</Text>
              </Button>
              {!fechado &&
                doGrupo.map(uma => (
                  <Box flexDirection="column" paddingLeft={1}>
                    <Button
                      key={`linha:${daAba.indexOf(uma)}:${v.aba}`}
                      plain
                      onPress={() => abrirLinha(uma.id)}
                    >
                      <Text dimColor>{`${relogio(uma.hora)} `}</Text>
                      {uma.situacao === 'erro' && <Text color="error">{'✗ '}</Text>}
                      {uma.situacao === 'andamento' && <Text color="warning">{'… '}</Text>}
                      {uma.situacao === 'ok' && <Text color="success">{'✓ '}</Text>}
                      <Text>{ehMcp ? uma.nome : ORIGENS[uma.origem]}</Text>
                      <Text dimColor>
                        {`${uma.resumo === '' ? '' : `  ${uma.resumo}`}${ehMcp && uma.origem === 'subagente' ? '  subagente' : ''}${uma.fundo === true ? '  segundo plano' : ''}${tokensDe(uma.tipo, uma.tokens) === '' ? '' : `  ${tokensDe(uma.tipo, uma.tokens)}`}${(ehMcp || ehAgente) && uma.duracao !== null ? `  ${tempo(uma.duracao)}` : ''}`}
                      </Text>
                    </Button>
                    {aberta?.id === uma.id && detalhes(uma)}
                  </Box>
                ))}
            </Box>
          )
        })}
      </Box>
    )
  })
}
