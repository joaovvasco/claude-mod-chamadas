import { expect, test } from 'claude-code/testing'

import {
  classificar,
  doHistorico,
  juntar,
  LIMITE_TEXTO,
  limpar,
  LIMITE_TRECHO,
  mascararTexto,
  paraTexto,
  pedidoDe,
  resumir,
} from '../hooks/modelo'

test('classifica MCP, skill e o resto', () => {
  expect(classificar('mcp__gemini-imagem__gerar_imagem')).toEqual({
    tipo: 'mcp',
    grupo: 'gemini-imagem',
    nome: 'gerar_imagem',
  })
  expect(classificar('mcp__ccd_turn__update_plan')).toEqual({
    tipo: 'mcp',
    grupo: 'Internos do app',
    nome: 'ccd_turn › update_plan',
  })
  expect(classificar('Skill')).toEqual({ tipo: 'skill' })
  expect(classificar('Bash')).toBe(null)
  expect(classificar('mcp__quebrado')).toBe(null)
})

test('mascara segredos por nome do campo, em qualquer nível', () => {
  const texto = paraTexto({
    apiKey: 'abc123',
    max_tokens: 50,
    nivel: [{ senha: 'x1', access_token: 'y2', nome: 'Lena' }],
  })
  expect(texto.includes('abc123')).toBe(false)
  expect(texto.includes('x1')).toBe(false)
  expect(texto.includes('y2')).toBe(false)
  expect(texto.includes('"max_tokens": 50')).toBe(true)
  expect(texto.includes('Lena')).toBe(true)
  expect(texto.includes('••••••')).toBe(true)
})

test('mascara segredos soltos no texto', () => {
  expect(mascararTexto('Authorization: Bearer abcdefgh12345').includes('abcdefgh12345')).toBe(false)
  expect(mascararTexto('https://eu:minhasenha@site.com').includes('minhasenha')).toBe(false)
  expect(mascararTexto('https://a.com/?access_token=zzz999&x=1')).toBe(
    'https://a.com/?access_token=••••••&x=1',
  )
  expect(mascararTexto('texto comum')).toBe('texto comum')
})

test('limpa controles, pares partidos e corta o que é longo', () => {
  expect(limpar('a\u0000b\r\nc\u001b')).toBe('ab\nc')
  expect(limpar('x\ud83d')).toBe('x')
  const longo = limpar('a'.repeat(LIMITE_TEXTO + 10))
  expect(longo.includes(`cortado: ${LIMITE_TEXTO + 10} caracteres no total`)).toBe(true)
  expect(longo.length < LIMITE_TEXTO + 100).toBe(true)
})

test('resume em uma linha', () => {
  expect(resumir({ action: 'screenshot', scale: 0.5 })).toBe('screenshot · 0.5')
  expect(resumir({})).toBe('')
  expect(resumir({ senha: 'abc' }).includes('abc')).toBe(false)
})

test('lê o histórico: MCP, skill pela ferramenta e skill com barra', () => {
  const lidas = doHistorico(
    [
      {
        role: 'assistant',
        text: '',
        toolUses: [
          { tool_use_id: 't1', tool: 'mcp__a__b', input: { x: 1 }, text: 'feito' },
          { tool_use_id: 't2', tool: 'Skill', input: { skill: 'p:q', args: 'oi' }, text: 'Launching' },
          { tool_use_id: 't3', tool: 'Bash', input: {} },
          { tool_use_id: 't4', tool: 'mcp__a__b', input: {}, text: 'falhou', isError: true },
          { tool_use_id: 't5', tool: 'mcp__a__b', input: {} },
        ],
      },
      { role: 'user', text: 'Base directory for this skill: C:/q\n\ninstruções q', toolUses: [] },
      { role: 'user', text: '<command-name>/model</command-name>', toolUses: [] },
      { role: 'user', text: 'mudei', toolUses: [] },
      {
        role: 'user',
        text: '<command-name>/descritor</command-name><command-args>a Lena</command-args>',
        toolUses: [],
      },
      { role: 'user', text: 'Base directory for this skill: C:/d\n\ninstruções d', toolUses: [] },
    ],
    false,
  )
  expect(
    lidas.map(um => [um.chamada.tipo, um.chamada.nome, um.chamada.origem, um.chamada.situacao]),
  ).toEqual([
    ['mcp', 'b', 'claude', 'ok'],
    ['skill', 'p:q', 'claude', 'ok'],
    ['mcp', 'b', 'claude', 'erro'],
    ['mcp', 'b', 'claude', 'andamento'],
    ['skill', 'descritor', 'voce', 'ok'],
  ])
  expect(lidas[1]?.detalhe.enviado).toBe('oi')
  expect(lidas[1]?.detalhe.extra.includes('instruções q')).toBe(true)
  expect(lidas[4]?.detalhe.enviado).toBe('a Lena')
  expect(lidas[4]?.detalhe.caminho).toBe('C:/d')
})

test('juntar não repete ids', () => {
  const [a] = doHistorico(
    [
      {
        role: 'assistant',
        text: '',
        toolUses: [{ tool_use_id: 't1', tool: 'mcp__a__b', input: {}, text: 'ok' }],
      },
    ],
    false,
  )
  if (a === undefined) throw new Error('faltou a chamada')
  const viva = { ...a.chamada, hora: 5 }
  expect(juntar([viva], [a.chamada])).toEqual([viva])
})

test('reconhece o pedido de uma mensagem e quem o enviou', () => {
  expect(pedidoDe('Crie a folha da Lena')).toEqual({ texto: 'Crie a folha da Lena', deQuem: 'pessoa' })
  expect(
    pedidoDe('<system-reminder>\nlembrete\n</system-reminder>\nCrie a folha<system-reminder>x</system-reminder>'),
  ).toEqual({ texto: 'Crie a folha', deQuem: 'pessoa' })
  expect(
    pedidoDe(
      '<command-message>descrever</command-message>\n<command-name>/descrever</command-name>\n<command-args>a Lena</command-args>',
    ),
  ).toEqual({ texto: '/descrever a Lena', deQuem: 'pessoa' })
  expect(pedidoDe('<task-notification>fim</task-notification>')?.deQuem).toBe('automatico')
  expect(pedidoDe('Another Claude session sent a message:\noi')?.deQuem).toBe('automatico')

  for (const vazio of [
    '',
    '<system-reminder>só lembrete</system-reminder>',
    'Base directory for this skill: C:\\x\n\ninstruções',
    'This session is being continued from a previous conversation that ran out of context.',
    '[Image: source: C:\\x.png]',
    '[Request interrupted by user]',
    'Tool loaded.',
    '<local-command-stdout>ok</local-command-stdout>',
  ])
    expect(pedidoDe(vazio)).toBeNull()
})

test('o pedido sai mascarado e com tamanho limitado', () => {
  expect(pedidoDe('use a senha: abacate123')?.texto).toBe('use a senha: ••••••')
  const longo = pedidoDe('a'.repeat(LIMITE_TRECHO + 50))?.texto ?? ''
  expect(longo.length).toBe(LIMITE_TRECHO + 1)
  expect(longo.endsWith('…')).toBe(true)
  // Mascara antes de cortar: meio segredo não escapa na beirada.
  const beirada = pedidoDe(`${'a'.repeat(LIMITE_TRECHO - 20)} senha: "abacate verde muito longo"`)
  expect(beirada?.texto.includes('abacate')).toBe(false)
})

test('o histórico traz o pedido e a mensagem do Claude logo antes', () => {
  const uso = (id: string) => ({ tool_use_id: id, tool: 'mcp__s__f', input: {}, text: 'ok' })
  const lidas = doHistorico(
    [
      { role: 'user', text: 'primeiro pedido', toolUses: [] },
      { role: 'assistant', text: 'Vou buscar.', toolUses: [] },
      { role: 'assistant', text: '', toolUses: [uso('a')] },
      { role: 'assistant', text: '', toolUses: [uso('b')] },
      { role: 'user', text: '', toolUses: [] },
      { role: 'assistant', text: '', toolUses: [uso('c')] },
      { role: 'user', text: '<task-notification>fim</task-notification>', toolUses: [] },
      { role: 'assistant', text: 'Na mesma linha.', toolUses: [uso('d')] },
      { role: 'assistant', text: '(no content)', toolUses: [uso('e')] },
    ],
    false,
  )
  const de = (id: string) => lidas.find(um => um.chamada.id === id)?.detalhe
  expect([de('a')?.pedido, de('a')?.deQuem, de('a')?.mensagem]).toEqual(['primeiro pedido', 'pessoa', 'Vou buscar.'])
  expect(de('b')?.mensagem).toBe('Vou buscar.')
  // Depois de um resultado, a mensagem antiga já não é a de logo antes.
  expect([de('c')?.pedido, de('c')?.mensagem]).toEqual(['primeiro pedido', undefined])
  expect([de('d')?.deQuem, de('d')?.mensagem]).toEqual(['automatico', 'Na mesma linha.'])
  expect(de('e')?.mensagem).toBe('Na mesma linha.')
})

test('no histórico de um subagente, o pedido é a tarefa que ele recebeu', () => {
  const [uma] = doHistorico(
    [
      { role: 'user', text: 'Localize a página', toolUses: [] },
      { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'a', tool: 'mcp__s__f', input: {}, text: 'ok' }] },
    ],
    true,
    'Explore',
  )
  expect([uma?.detalhe.pedido, uma?.detalhe.agente, uma?.chamada.origem]).toEqual([
    'Localize a página',
    'Explore',
    'subagente',
  ])
})
