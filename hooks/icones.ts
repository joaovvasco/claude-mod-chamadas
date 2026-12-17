/** Ícones de traço, 24 por 24. `currentColor` segue a cor do texto do app. */
function desenho(miolo: string, cor = 'currentColor'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${cor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${miolo}</svg>`
}

const TOMADA =
  '<path d="M9.8 6l8.2 8.2-2.05 2.05a5.8 5.8 0 1 1-8.2-8.2z"/><path d="M4 20l3.5-3.5M15 4l-3.5 3.5M20 9l-3.5 3.5"/>'
const LIVRO =
  '<path d="M3 19a9 9 0 0 1 9 0 9 9 0 0 1 9 0M3 6a9 9 0 0 1 9 0 9 9 0 0 1 9 0M3 6v13M12 6v13M21 6v13"/>'

const ROBO =
  '<rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 4v4M9 13h.01M15 13h.01M9 16h6"/>'

/** Círculo em três: tomada do MCP, livro da skill e robô do agente. */
function circulo(fundo: number, traco: number): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round">',
    `<path d="M32 32V3A29 29 0 0 1 57.1 46.5Z" fill="#1d9e75" fill-opacity="${fundo}"/>`,
    `<path d="M32 32L57.1 46.5A29 29 0 0 1 6.9 46.5Z" fill="#d85a30" fill-opacity="${fundo}"/>`,
    `<path d="M32 32L6.9 46.5A29 29 0 0 1 32 3Z" fill="#7f77dd" fill-opacity="${fundo}"/>`,
    `<circle cx="32" cy="32" r="29" stroke="currentColor" stroke-opacity="${traco}" stroke-width="2"/>`,
    `<path d="M32 32V3M32 32L57.1 46.5M32 32L6.9 46.5" stroke="currentColor" stroke-opacity="${traco}" stroke-width="2"/>`,
    `<g transform="translate(10 14) scale(.72)" stroke="#9089ec" stroke-width="2.6">${TOMADA}</g>`,
    `<g transform="translate(36.5 14) scale(.72)" stroke="#2aad84" stroke-width="2.6">${LIVRO}</g>`,
    `<g transform="translate(23 37) scale(.75)" stroke="#e8774f" stroke-width="2.6">${ROBO}</g>`,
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
  agente: desenho(ROBO),
  aberto: desenho('<path d="M6 9l6 6 6-6"/>'),
  fechado: desenho('<path d="M9 6l6 6-6 6"/>'),
  requisicao: desenho('<path d="M17 7L7 17M8 7h9v9"/>'),
  resposta: desenho('<path d="M7 7l10 10M17 8v9H8"/>'),
  ok: desenho('<path d="M5 12l5 5L20 7"/>', VERDE),
  erro: desenho('<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>', VERMELHO),
  andamento: desenho('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', AMARELO),
} as const
