import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const PAINEL = {
  plugin: 'chamadas',
  component: 'Pane',
  requestId: 'chamadas',
  props: {
    title: 'Chamadas',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

type Mensagens = { role: 'user' | 'assistant'; text: string; toolUses: never[] | object[] }[]

/** O que o motor responderia; `mundo` muda no meio do teste. */
function motor(on: On) {
  const mundo = {
    sessao: 's1',
    mensagens: [] as Mensagens,
    agora: 1_000,
    copiado: '',
    aviso: '',
    falha: false,
    erro: false,
    expandir: async () => {},
    aberturas: [] as string[],
    aberto: false,
    aFrente: true,
    agentes: [] as object[],
  }
  on('command.register', () => ({ value: { command: 'chamadas' } }))
  on('ui.open', (_, e) => {
    mundo.aberturas.push(e.placement ?? 'inteiro')
    mundo.aberto = true

    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({
    value: mundo.aberto
      ? [{ id: 'chamadas', title: 'Chamadas', isShown: mundo.aFrente, isFocused: false, isPlaced: true }]
      : [],
  }))
  on('ui.close', () => {
    mundo.aberto = false

    return { value: undefined } as never
  })
  on('ui.toast', (_, e) => {
    mundo.aviso = JSON.stringify(e)

    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: mundo.sessao }))
  on('session.messages', () => ({ value: mundo.mensagens as never }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('agent.list', () => ({ value: mundo.agentes as never }))
  on('clock.now', () => ({ value: (mundo.agora += 500) }))
  on('ui.copy', (_, e) => {
    mundo.copiado = e.text

    return { value: { isCopied: true } }
  })
  on('tool.call', async () => {
    await mundo.expandir()
    if (mundo.falha) throw new Error('caiu')
    if (mundo.erro) return { deny: 'sem permissão' }

    return { result: { ok: true }, text: 'resposta do servidor' }
  })
  on('skill.prompt', (_, e) => ({ text: e.text }))
  on('command.run', () => ({ text: '' }))

  return mundo
}

type Achador = { findAll: (busca: never) => Promise<{ key?: string; text?: string; props: object }[]> }

/** As chaves das linhas desenhadas, na ordem. */
async function linhas(ui: Achador): Promise<string[]> {
  const botoes = await ui.findAll({ type: 'Button' } as never)

  return botoes.map(um => um.key ?? '').filter(chave => chave.startsWith('linha:'))
}

/** No app desktop, o log aparece em letra de código. */
async function monos(ui: Achador): Promise<string[]> {
  const textos = await ui.findAll({ type: 'Text' } as never)

  return textos.filter(um => 'mono' in um.props).map(um => um.text ?? '')
}

/** O que a pessoa envia e o turno que começa com isso. */
async function enviar($: never, texto: string, kind = 'sdk', turnoDe = texto) {
  const motorDoTeste = $ as {
    prompt: { submit: (e: never) => Promise<unknown> }
    turn: { start: (e: never) => Promise<unknown> }
  }
  await motorDoTeste.prompt.submit({ text: texto, wait: false, origin: { kind } } as never)
  await motorDoTeste.turn.start({ text: turnoDe, turnId: 't' } as never)
}

/** As linhas da Requisição, como `Tipo: Escolha do Claude`. */
async function requisicao(ui: Achador): Promise<string[]> {
  const textos = await ui.findAll({ type: 'Text' } as never)
  const todos = textos.map(um => um.text ?? '')
  const nomes = ['Tipo', 'Pedido', 'Quando usar', 'Mensagem do Claude']

  return todos.flatMap((um, indice) => (nomes.includes(um) ? [`${um}: ${todos[indice + 1]}`] : []))
}

async function titulos(ui: Achador): Promise<string[]> {
  const textos = await ui.findAll({ type: 'Text' } as never)
  const nomes = ['Requisição', 'Parâmetros', 'Argumentos', 'Resposta']

  return textos.map(um => um.text ?? '').filter(um => nomes.includes(um))
}

const INICIO = { cwd: '/', surface: 'desktop', isInteractive: true } as const

test('MCPs e Skills ficam em abas separadas, em todas as superfícies', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__buscar', termo: 'lua' } as never)
  await $.tool.call({ tool: 'Skill', skill: 'p:descrever', args: 'a Lena' } as never)
  await $.tool.call({ tool: 'Bash', command: 'ls' } as never)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PAINEL, surface })
    await ui.press({ key: 'aba-mcp' })
    expect((await ui.find({ key: 'aba-mcp' }))?.text).toBe(surface === 'desktop' ? 'MCPs' : 'MCPs (1)')
    expect(await linhas(ui)).toEqual(['linha:0:mcp'])
    expect((await ui.find({ type: 'Button', text: /buscar/ })) === undefined).toBe(false)
    expect(await ui.find({ type: 'Button', text: /descrever/ })).toBeUndefined()

    await ui.press({ key: 'aba-skill' })
    expect(await linhas(ui)).toEqual(['linha:0:skill'])
    expect((await ui.find({ type: 'Button', text: /descrever/ })) === undefined).toBe(false)
    expect(await ui.find({ type: 'Button', text: /buscar/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('a linha aberta mostra o que foi enviado, mascarado, e copia', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__buscar', termo: 'lua', api_key: 'abc123' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'linha:0:mcp' })
  expect(await monos(ui)).toEqual(['{\n  "termo": "lua",\n  "api_key": "••••••"\n}'])
  expect((await ui.find({ key: 'extra' }))?.text).toBe('Mostrar resposta')

  await ui.press({ key: 'copiar' })
  expect(mundo.copiado.includes('lua')).toBe(true)
  expect(mundo.copiado.includes('abc123')).toBe(false)

  // O kit não desenha o chat: sem linha para onde ir, o painel avisa e segue.
  await ui.press({ key: 'ver' })
  expect(mundo.aviso.includes('Não foi possível ir')).toBe(true)

  await ui.press({ key: 'extra' })
  expect((await ui.find({ key: 'extra' }))?.text).toBe('Ocultar resposta')
  expect((await monos(ui))[1]).toBe('resposta do servidor')
  await ui.unmount()
})

test('chamada recusada vira erro e a recusa segue adiante', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  mundo.erro = true
  const saiu = await $.tool.call({ tool: 'mcp__servidor__buscar' } as never)
  expect(saiu.deny).toBe('sem permissão')

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /1 com erro/ })) === undefined).toBe(false)
  await ui.unmount()
})

test('falha do servidor segue adiante e vira erro no painel', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  mundo.falha = true
  let caiu = ''
  try {
    await $.tool.call({ tool: 'mcp__servidor__buscar' } as never)
  } catch (falha) {
    caiu = String(falha)
  }
  expect(caiu === '').toBe(false)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /1 chamadas · 1 com erro/ })) === undefined).toBe(false)
  await ui.unmount()
})

test('a ferramenta Skill conta uma vez, com as instruções e a origem Claude', async ($, on) => {
  const mundo = motor(on)
  mundo.expandir = async () => {
    await $.skill.prompt({ skill: 'descrever', text: 'as instruções', frontmatter: {}, source: 'plugin' } as never)
  }
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'Skill', skill: 'p:descrever', args: 'a Lena' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'aba-skill' })
  expect((await linhas(ui)).length).toBe(1)
  expect((await ui.find({ type: 'Button', text: /Claude/ })) === undefined).toBe(false)
  await ui.press({ key: 'linha:0:skill' })
  await ui.press({ key: 'extra' })
  expect(await monos(ui)).toEqual(['a Lena', 'as instruções'])
  await ui.unmount()
})

test('ao trocar de sessão, só ficam os dados da sessão nova', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__antiga' } as never)

  mundo.sessao = 's2'
  mundo.mensagens = [
    {
      role: 'assistant',
      text: '',
      toolUses: [{ tool_use_id: 'h1', tool: 'mcp__servidor__daoutra', input: {}, text: 'ok' }],
    },
  ]
  await $.tool.call({ tool: 'mcp__servidor__nova' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  expect((await linhas(ui)).length).toBe(2)
  expect(await ui.find({ type: 'Button', text: /antiga/ })).toBeUndefined()
  expect((await ui.find({ type: 'Button', text: /daoutra/ })) === undefined).toBe(false)
  expect((await ui.find({ type: 'Button', text: /nova/ })) === undefined).toBe(false)
  await ui.unmount()
})

test('recarregar o mod não duplica chamadas', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  mundo.mensagens = [
    {
      role: 'assistant',
      text: '',
      toolUses: [{ tool_use_id: 'h1', tool: 'mcp__servidor__uma', input: {}, text: 'ok' }],
    },
  ]
  await $.session.start(INICIO)
  await $.session.start(INICIO)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  expect((await linhas(ui)).length).toBe(1)
  await ui.unmount()
})

test('skill com barra aparece como sua, uma vez só', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await $.command.run({ command: 'descrever', args: 'a Lena' } as never)
  await $.skill.prompt({
    skill: 'descrever',
    text: 'instruções',
    frontmatter: {},
    source: 'plugin',
  } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'aba-skill' })
  expect((await linhas(ui)).length).toBe(1)
  expect((await ui.find({ type: 'Button', text: /Você/ })) === undefined).toBe(false)
  await ui.press({ key: 'linha:0:skill' })
  expect(await monos(ui)).toEqual(['a Lena'])
  expect(await ui.find({ key: 'ver' })).toBeUndefined()
  await ui.unmount()
})

test('internos do app começam fechados e o filtro os encontra', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', text: /update_plan/ })).toBeUndefined()
  await ui.input({ key: 'filtro-mcp', text: 'update' })
  expect((await ui.find({ type: 'Button', text: /update_plan/ })) === undefined).toBe(false)
  await ui.unmount()
})

test('o filtro procura no conteúdo enviado e some ao trocar de aba', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__um', lista: [{ oculto: 'agulha' }] } as never)
  await $.tool.call({ tool: 'mcp__servidor__dois', x: 1 } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.input({ key: 'filtro-mcp', text: 'agulha' })
  expect((await ui.find({ key: 'linha:0:mcp' })) === undefined).toBe(false)
  expect(await ui.find({ key: 'linha:1:mcp' })).toBeUndefined()
  expect((await ui.find({ key: 'filtro-mcp' }))?.props.value).toBeUndefined()
  await ui.press({ key: 'aba-skill' })
  await ui.press({ key: 'aba-mcp' })
  expect((await ui.find({ key: 'linha:1:mcp' })) === undefined).toBe(false)
  await ui.unmount()
})

test('no app desktop há ícones de aba, de grupo e de situação', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__certa' } as never)
  mundo.erro = true
  await $.tool.call({ tool: 'mcp__servidor__errada' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  const icones = (await ui.findAll({ type: 'Svg' })).map(um => um.props.alt)
  expect(icones).toEqual(['MCPs', 'Skills', 'Agentes', 'Grupo aberto', 'concluída', 'erro'])
  await ui.unmount()
})

test('clicar no resumo também abre a linha', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__buscar', termo: 'lua' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'resumo:0:mcp' })
  expect((await monos(ui)).length).toBe(1)
  await ui.unmount()
})

const FAIXA = {
  plugin: 'chamadas',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

test('minimizado, o cartão mostra as contagens e abre o painel inteiro', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__buscar' } as never)

  const ui = await $.ui.mount({
    ...PAINEL,
    surface: 'desktop',
    props: { ...PAINEL.props, placement: 'widget', anchoredEdges: ['top', 'right'] },
  })
  expect((await ui.find({ type: 'Text', text: /1 MCPs/ })) === undefined).toBe(false)
  expect((await ui.find({ type: 'Text', text: /0 Skills/ })) === undefined).toBe(false)
  expect(await ui.find({ key: 'aba-mcp' })).toBeUndefined()
  await ui.press({ key: 'expandir' })
  expect(mundo.aberturas).toEqual(['inteiro'])
  await ui.unmount()
})

test('o painel não abre sozinho: só pelo ícone ou por /chamadas', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__buscar' } as never)
  await $.tool.call({ tool: 'Skill', skill: 'p:descrever' } as never)
  expect(mundo.aberturas).toEqual([])

  await $.command.run({ command: 'chamadas', args: '' } as never)
  expect(mundo.aberturas).toEqual(['inteiro'])
})

test('no app desktop o círculo inteiro é o botão, sem rótulo nem moldura', async ($, on) => {
  const mundo = motor(on)
  on('ui.message', () => ({}))
  const ui = await $.ui.mount({ ...FAIXA, surface: 'desktop' })
  const desenho = await ui.find({ type: 'Svg' })
  expect(desenho?.props.alt).toBe('Abrir ou fechar o painel de chamadas')
  expect((await ui.findAll({ type: 'Button' })).length).toBe(0)
  expect((await ui.find({ type: 'Text', text: /^0\|0 MCPs · 0\|0 Skills · 0\|0 Agentes$/ })) === undefined).toBe(false)

  // O mouse por cima realça o círculo; ao sair, ele volta.
  await ui.pointer({ type: 'enter', x: 1, y: 1 })
  expect((await ui.find({ type: 'Svg' }))?.props.source === desenho?.props.source).toBe(false)
  await ui.pointer({ type: 'leave', x: 1, y: 1 })
  expect((await ui.find({ type: 'Svg' }))?.props.source).toBe(desenho?.props.source)

  // Soltar fora do círculo desiste; soltar dentro abre o painel inteiro.
  await ui.pointer({ type: 'down', x: 0, y: 0, button: 'left' })
  await ui.pointer({ type: 'up', x: -3, y: 0, button: 'left' })
  expect(mundo.aberturas).toEqual([])
  await ui.pointer({ type: 'down', x: 0, y: 0, button: 'left' })
  await ui.pointer({ type: 'up', x: 0, y: 0, button: 'left' })
  expect(mundo.aberturas).toEqual(['inteiro'])
  await ui.unmount()
})

for (const surface of ['terminal', 'vscode', 'mobile'] as const)
  test(`o ícone acima da mensagem fica sempre à vista e abre o painel (${surface})`, async ($, on) => {
    const mundo = motor(on)
    on('ui.render', ($, e) => {
      const { Text } = $.ui.resolve(e)

      return <Text>motor</Text>
    })
    const ui = await $.ui.mount({ ...FAIXA, surface })
    expect((await ui.find({ key: 'abrir-painel' })) === undefined).toBe(false)
    const desenho = await ui.find({ type: 'Svg' })
    const botao = await ui.find({ key: 'abrir-painel' })
    expect(desenho).toBeUndefined()
    expect(botao?.text).toBe('Chamadas')
    expect((await ui.find({ type: 'Text', text: /^0\|0 MCPs · 0\|0 Skills · 0\|0 Agentes$/ })) === undefined).toBe(false)
    await ui.press({ key: 'abrir-painel' })
    expect(mundo.aberturas).toEqual(['inteiro'])
    expect((await ui.find({ key: 'abrir-painel' })) === undefined).toBe(false)
    await ui.unmount()
  })

async function clicarNoIcone(ui: { pointer: (e: never) => Promise<void> }) {
  await ui.pointer({ type: 'down', x: 0, y: 0, button: 'left' } as never)
  await ui.pointer({ type: 'up', x: 0, y: 0, button: 'left' } as never)
}

test('a chamada de MCP separa Requisição e Resposta, em todas as superfícies', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  await enviar($ as never, 'Crie a folha, senha: abacate123')
  mundo.mensagens = [
    { role: 'user', text: 'Crie a folha, senha: abacate123', toolUses: [] },
    { role: 'assistant', text: 'Vou gerar as vistas.', toolUses: [] },
    { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'x1', tool: 'mcp__s__gerar', input: {} }] },
  ]
  await $.tool.call({ tool: 'mcp__s__gerar', tool_use_id: 'x1', vista: 'frente' } as never)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PAINEL, surface })
    await ui.press({ key: 'linha:0:mcp' })
    expect(await requisicao(ui)).toEqual([
      'Tipo: Escolha do Claude',
      'Pedido: Crie a folha, senha: ••••••',
      'Mensagem do Claude: Vou gerar as vistas.',
    ])
    expect(await titulos(ui)).toEqual(['Requisição', 'Parâmetros'])
    await ui.press({ key: 'extra' })
    expect(await titulos(ui)).toEqual(['Requisição', 'Parâmetros', 'Resposta'])
    await ui.press({ key: 'linha:0:mcp' })
    await ui.unmount()
  }
})

test('a skill escolhida pelo Claude mostra quando usar, os argumentos e a resposta', async ($, on) => {
  const mundo = motor(on)
  mundo.expandir = async () => {
    await $.skill.prompt({
      skill: 'descrever',
      text: 'as instruções',
      frontmatter: { description: 'Use ao pedir "descreva a Lena".' },
      source: 'plugin',
    } as never)
  }
  await $.session.start(INICIO)
  await enviar($ as never, 'descreva a Lena')
  await $.tool.call({ tool: 'Skill', skill: 'p:descrever', args: 'a Lena' } as never)

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PAINEL, surface })
    await ui.press({ key: 'aba-skill' })
    await ui.press({ key: 'linha:0:skill' })
    expect(await requisicao(ui)).toEqual([
      'Tipo: Escolha do Claude',
      'Pedido: descreva a Lena',
      'Quando usar: Use ao pedir "descreva a Lena".',
    ])
    expect((await ui.find({ key: 'extra' }))?.text).toBe('Mostrar resposta')
    await ui.press({ key: 'extra' })
    expect(await titulos(ui)).toEqual(['Requisição', 'Argumentos', 'Resposta'])
    await ui.press({ key: 'linha:0:skill' })
    await ui.unmount()
  }
})

test('a skill digitada com barra é um pedido explícito', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await $.prompt.submit({ text: '/descrever a Lena', wait: false, origin: { kind: 'sdk' } } as never)
  await $.skill.prompt({
    skill: 'descrever',
    text: 'instruções',
    frontmatter: { description: 'Descreve.' },
    source: 'plugin',
  } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'aba-skill' })
  await ui.press({ key: 'linha:0:skill' })
  expect(await requisicao(ui)).toEqual([
    'Tipo: Pedido explícito',
    'Pedido: /descrever a Lena',
    'Quando usar: Descreve.',
  ])
  await ui.unmount()
})

for (const [kind, tipo] of [
  ['composer', 'Escolha do Claude'],
  ['bridge', 'Escolha do Claude'],
  ['task-notification', 'Automática'],
  ['scheduled-trigger', 'Automática'],
  ['peer', 'Automática'],
  ['unclassified', 'Não identificado'],
] as const)
  test(`o tipo segue quem enviou o pedido (${kind})`, async ($, on) => {
    motor(on)
    await $.session.start(INICIO)
    await enviar($ as never, 'faça', kind)
    await $.tool.call({ tool: 'mcp__s__f' } as never)

    const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
    await ui.press({ key: 'linha:0:mcp' })
    expect(await requisicao(ui)).toEqual([`Tipo: ${tipo}`, 'Pedido: faça'])
    await ui.unmount()
  })

for (const [nome, enviado, turno, pedido] of [
  ['o app junta um lembrete', 'faça', '<system-reminder>x</system-reminder>\nfaça', 'faça'],
  ['o texto chega reescrito', 'faça', 'faça [com anexo]', 'faça'],
  ['a skill vira instruções', '/descrever a Lena', 'Base directory for this skill: C:/x', '/descrever a Lena'],
] as const)
  test(`o pedido é o que a pessoa enviou, mesmo quando ${nome}`, async ($, on) => {
    motor(on)
    await $.session.start(INICIO)
    await enviar($ as never, enviado, 'sdk', turno)
    await $.tool.call({ tool: 'mcp__s__f' } as never)

    const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
    await ui.press({ key: 'linha:0:mcp' })
    expect(await requisicao(ui)).toEqual(['Tipo: Escolha do Claude', `Pedido: ${pedido}`])
    await ui.unmount()
  })

for (const [nome, kind, turno, linhasEsperadas] of [
  ['sem pedido', 'sdk', '', ['Tipo: Não identificado']],
  ['sem origem', 'unclassified', 'faça', ['Tipo: Não identificado', 'Pedido: faça']],
] as const)
  test(`reler o histórico não inventa quem pediu num turno ${nome}`, async ($, on) => {
    const mundo = motor(on)
    await $.session.start(INICIO)
    if (turno === '') await $.turn.start({ text: '', turnId: 't' } as never)
    else await enviar($ as never, turno, kind)
    await $.tool.call({ tool: 'mcp__s__f', tool_use_id: 'x1' } as never)
    mundo.mensagens = [
      { role: 'user', text: turno === '' ? 'pedido de outro turno' : turno, toolUses: [] },
      { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'x1', tool: 'mcp__s__f', input: {} }] },
    ]
    await $.session.start(INICIO)

    const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
    await ui.press({ key: 'linha:0:mcp' })
    expect(await requisicao(ui)).toEqual([...linhasEsperadas])
    await ui.unmount()
  })

test('recarregado no meio de um turno, o pedido vem da conversa', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  mundo.mensagens = [
    { role: 'user', text: 'faça isso', toolUses: [] },
    { role: 'assistant', text: 'Certo.', toolUses: [{ tool_use_id: 'x1', tool: 'mcp__s__f', input: {} }] },
  ]
  await $.tool.call({ tool: 'mcp__s__f', tool_use_id: 'x1' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'linha:0:mcp' })
  expect(await requisicao(ui)).toEqual([
    'Tipo: Escolha do Claude',
    'Pedido: faça isso',
    'Mensagem do Claude: Certo.',
  ])
  await ui.unmount()
})

test('ao trocar de sessão, o pedido da anterior não passa para a nova', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  await enviar($ as never, 'segredo da sessão um')
  mundo.sessao = 's2'
  await $.tool.call({ tool: 'mcp__s__f' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'linha:0:mcp' })
  expect(await requisicao(ui)).toEqual(['Tipo: Não identificado'])
  await ui.unmount()
})

test('um turno sem pedido não herda o pedido do turno anterior', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await enviar($ as never, 'faça')
  await $.turn.start({ text: '', turnId: 't2' } as never)
  await $.tool.call({ tool: 'mcp__s__f' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'linha:0:mcp' })
  expect(await requisicao(ui)).toEqual(['Tipo: Não identificado'])
  await ui.unmount()
})

test('a fila de mensagens não troca o pedido do turno em curso', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await enviar($ as never, 'primeiro')
  await $.prompt.submit({ text: 'segundo', wait: false, origin: { kind: 'sdk' }, turnId: 't' } as never)
  await $.tool.call({ tool: 'mcp__s__um' } as never)
  await $.turn.start({ text: 'segundo', turnId: 't2' } as never)
  await $.tool.call({ tool: 'mcp__s__dois' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'linha:0:mcp' })
  expect(await requisicao(ui)).toEqual(['Tipo: Escolha do Claude', 'Pedido: primeiro'])
  await ui.press({ key: 'linha:1:mcp' })
  expect(await requisicao(ui)).toEqual(['Tipo: Escolha do Claude', 'Pedido: segundo'])
  await ui.unmount()
})

test('a chamada de um subagente mostra qual foi e a tarefa que recebeu', async ($, on) => {
  const mundo = motor(on)
  mundo.agentes = [{ id: 'ag1', type: 'Explore', description: 'x', status: 'running', kind: 'local_agent' }]
  await $.session.start(INICIO)
  await enviar($ as never, 'pesquise')
  await $.turn.start({ text: 'Localize a página', turnId: 't2', agentId: 'ag1' } as never)
  await $.tool.call({ tool: 'mcp__s__abrir', agentId: 'ag1' } as never)
  await $.tool.call({ tool: 'mcp__s__principal' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'linha:0:mcp' })
  expect(await requisicao(ui)).toEqual(['Tipo: Subagente (Explore)', 'Pedido: Localize a página'])
  await ui.press({ key: 'linha:1:mcp' })
  expect(await requisicao(ui)).toEqual(['Tipo: Escolha do Claude', 'Pedido: pesquise'])
  await ui.unmount()
})

test('chamadas guardadas por uma versão antiga ganham o pedido do histórico', async ($, on) => {
  const mundo = motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__s__f', tool_use_id: 'velha', x: 1 } as never)
  mundo.mensagens = [
    { role: 'user', text: 'faça isso', toolUses: [] },
    { role: 'assistant', text: 'Certo.', toolUses: [{ tool_use_id: 'velha', tool: 'mcp__s__f', input: {} }] },
  ]
  await $.session.start(INICIO)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'linha:0:mcp' })
  expect(await requisicao(ui)).toEqual([
    'Tipo: Escolha do Claude',
    'Pedido: faça isso',
    'Mensagem do Claude: Certo.',
  ])
  expect(await monos(ui)).toEqual(['{\n  "x": 1\n}'])
  await ui.unmount()
})

test('a frase do comando fica só na tela, fora da conversa', async ($, on) => {
  motor(on)
  const saiu = await $.command.run({ command: 'chamadas', args: '' } as never)
  expect((saiu as { isTextDisplayOnly?: boolean }).isTextDisplayOnly).toBe(true)
})

test('a barra mostra grupos|chamadas de cada tipo, em todas as superfícies', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  // 3 grupos de MCP (dois servidores e os internos do app, que contam como um) em 5 chamadas.
  await $.tool.call({ tool: 'mcp__um__buscar', termo: 'a' } as never)
  await $.tool.call({ tool: 'mcp__um__ler', termo: 'b' } as never)
  await $.tool.call({ tool: 'mcp__dois__buscar', termo: 'c' } as never)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'd' } as never)
  await $.tool.call({ tool: 'mcp__ccd_view__show_pane', pane: 'e' } as never)
  // 2 skills em 3 chamadas.
  await $.tool.call({ tool: 'Skill', skill: 'p:descrever', args: 'a Lena' } as never)
  await $.tool.call({ tool: 'Skill', skill: 'p:descrever', args: 'a Maia' } as never)
  await $.tool.call({ tool: 'Skill', skill: 'q:revisar', args: '' } as never)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...FAIXA, surface })
    const achado = await ui.find({ type: 'Text', text: /MCPs/ })
    expect(achado?.text).toBe('3|5 MCPs · 2|3 Skills · 0|0 Agentes')
    await ui.unmount()
  }
})

test('o ícone abre o painel fechado e fecha o painel aberto', async ($, on) => {
  const mundo = motor(on)
  on('ui.message', () => ({}))
  const ui = await $.ui.mount({ ...FAIXA, surface: 'desktop' })
  await clicarNoIcone(ui)
  expect(mundo.aberto).toBe(true)
  await clicarNoIcone(ui)
  expect(mundo.aberto).toBe(false)
  await clicarNoIcone(ui)
  expect(mundo.aberto).toBe(true)
  expect(mundo.aberturas).toEqual(['inteiro', 'inteiro'])
  await ui.unmount()
})

test('o ícone traz o painel para a frente quando outra aba o cobre', async ($, on) => {
  const mundo = motor(on)
  on('ui.message', () => ({}))
  mundo.aberto = true
  mundo.aFrente = false
  const ui = await $.ui.mount({ ...FAIXA, surface: 'desktop' })
  await clicarNoIcone(ui)
  expect(mundo.aberto).toBe(true)
  expect(mundo.aberturas).toEqual(['inteiro'])
  await ui.unmount()
})

test('com o painel minimizado em cartão, o ícone o expande', async ($, on) => {
  const mundo = motor(on)
  on('ui.message', () => ({}))
  mundo.aberto = true
  const cartao = await $.ui.mount({
    ...PAINEL,
    surface: 'desktop',
    props: { ...PAINEL.props, placement: 'widget' },
  })
  const ui = await $.ui.mount({ ...FAIXA, surface: 'desktop' })
  await clicarNoIcone(ui)
  expect(mundo.aberto).toBe(true)
  expect(mundo.aberturas).toEqual(['inteiro'])
  await cartao.unmount()
  await ui.unmount()
})

for (const surface of ['terminal', 'vscode', 'mobile'] as const)
  test(`o texto Chamadas também abre e fecha (${surface})`, async ($, on) => {
    const mundo = motor(on)
    const ui = await $.ui.mount({ ...FAIXA, surface })
    await ui.press({ key: 'abrir-painel' })
    expect(mundo.aberto).toBe(true)
    await ui.press({ key: 'abrir-painel' })
    expect(mundo.aberto).toBe(false)
    await ui.unmount()
  })

test('/chamadas sempre deixa o painel aberto', async ($, on) => {
  const mundo = motor(on)
  await $.command.run({ command: 'chamadas', args: '' } as never)
  await $.command.run({ command: 'chamadas', args: '' } as never)
  expect(mundo.aberto).toBe(true)
})

test('sem chamadas, o painel diz isso', async ($, on) => {
  motor(on)
  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Nenhum MCP chamado/ })) === undefined).toBe(false)
  await ui.unmount()
})

const CONSUMO = {
  model: 'm',
  input_tokens: 3_100,
  output_tokens: 2_400,
  cache_creation_input_tokens: 9_700,
  cache_read_input_tokens: 33_000,
}

function agentes(on: On) {
  on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
}

const PEDIR = {
  tool_use_id: 'u1',
  prompt: 'Mapeie o mod',
  description: 'Mapear o mod',
  subagentType: 'search',
  background: true,
} as const

const FIM = {
  answer: 'mapeado',
  durationMs: 1,
  isAborted: false,
  turnId: 't1',
  agentId: 'a1',
  reason: 'answer',
  usage: CONSUMO,
} as const

test('o agente entra na aba Agentes, com os tokens medidos ao terminar', async ($, on) => {
  motor(on)
  agentes(on)
  await $.session.start(INICIO)
  await $.agent.spawn(PEDIR as never)
  await $.tool.call({ tool: 'mcp__servidor__buscar', agentId: 'a1' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'aba-agente' })
  expect(await linhas(ui)).toEqual(['linha:0:agente'])
  expect((await ui.find({ type: 'Text', text: /segundo plano/ })) === undefined).toBe(false)
  expect(await ui.find({ type: 'Text', text: /48,2 mil/ })).toBeUndefined()

  await $.turn.complete(FIM as never)
  await ui.press({ key: 'linha:0:agente' })
  const textos = (await ui.findAll({ type: 'Text' } as never)).map(um => um.text ?? '')
  expect(textos.includes('48,2 mil tokens')).toBe(true)
  expect(textos.includes('48.200 (entrada 3.100 · saída 2.400 · cache 42.700)')).toBe(true)
  expect(textos.includes('1 MCPs · 0 Skills')).toBe(true)
  await ui.press({ key: 'extra' })
  expect(await monos(ui)).toEqual(['Mapeie o mod', 'mapeado'])
  await ui.unmount()
})

test('agente que termina em erro aparece como erro', async ($, on) => {
  motor(on)
  agentes(on)
  await $.session.start(INICIO)
  await $.agent.spawn(PEDIR as never)
  await $.turn.complete({ ...FIM, reason: 'error' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await ui.press({ key: 'aba-agente' })
  expect((await ui.find({ type: 'Text', text: /1 com erro/ })) === undefined).toBe(false)
  await ui.unmount()
})

test('a chamada de MCP mostra os tokens estimados', async ($, on) => {
  motor(on)
  await $.session.start(INICIO)
  await $.tool.call({ tool: 'mcp__servidor__buscar', termo: 'lua' } as never)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /≈ \d+ tokens/ })) === undefined).toBe(false)
  await ui.unmount()
})
