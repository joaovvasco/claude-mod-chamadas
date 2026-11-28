/** Ícones de traço, 24 por 24. `currentColor` segue a cor do texto do app. */
function desenho(miolo: string, cor = 'currentColor'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${cor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${miolo}</svg>`
}

const TOMADA =
  '<path d="M9.8 6l8.2 8.2-2.05 2.05a5.8 5.8 0 1 1-8.2-8.2z"/><path d="M4 20l3.5-3.5M15 4l-3.5 3.5M20 9l-3.5 3.5"/>'
const LIVRO =
  '<path d="M3 19a9 9 0 0 1 9 0 9 9 0 0 1 9 0M3 6a9 9 0 0 1 9 0 9 9 0 0 1 9 0M3 6v13M12 6v13M21 6v13"/>'

/** Círculo dividido ao meio: tomada do MCP à esquerda, livro da skill à direita. */
function circulo(fundo: number, traco: number): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round">',
    `<path d="M32 3A29 29 0 0 0 32 61Z" fill="#7f77dd" fill-opacity="${fundo}"/>`,
    `<path d="M32 3A29 29 0 0 1 32 61Z" fill="#1d9e75" fill-opacity="${fundo}"/>`,
    `<circle cx="32" cy="32" r="29" stroke="currentColor" stroke-opacity="${traco}" stroke-width="2"/>`,
    `<path d="M32 3V61" stroke="currentColor" stroke-opacity="${traco}" stroke-width="2"/>`,
    `<g transform="translate(6.5 21) scale(.92)" stroke="#9089ec" stroke-width="2.3">${TOMADA}</g>`,
    `<g transform="translate(35 20.5) scale(.9)" stroke="#2aad84" stroke-width="2.3">${LIVRO}</g>`,
    '</svg>',
  ].join('')
}

export const CIRCULO = circulo(0.25, 0.45)
/** O mesmo círculo com o mouse por cima. */
export const CIRCULO_REALCE = circulo(0.5, 0.9)

const VERDE = '#46a758'
const VERMELHO = '#e5484d'
const AMARELO = '#e0a020'

export const ICONES = {
  mcp: desenho(TOMADA),
  skill: desenho(LIVRO),
  aberto: desenho('<path d="M6 9l6 6 6-6"/>'),
  fechado: desenho('<path d="M9 6l6 6-6 6"/>'),
  requisicao: desenho('<path d="M17 7L7 17M8 7h9v9"/>'),
  resposta: desenho('<path d="M7 7l10 10M17 8v9H8"/>'),
  ok: desenho('<path d="M5 12l5 5L20 7"/>', VERDE),
  erro: desenho('<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>', VERMELHO),
  andamento: desenho('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', AMARELO),
} as const
