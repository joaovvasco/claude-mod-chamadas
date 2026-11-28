import type { ClientModule } from 'claude-code'

/** A área de clique do ícone: transparente, do tamanho dele, sem texto nem moldura. */
const Alvo: ClientModule<null> = (_, surface) => {
  const { Box } = surface.elements
  surface.onPointer(e => {
    if (e.type === 'enter') surface.post('entrou')
    if (e.type === 'leave') surface.post('saiu')
    const dentro = e.x >= 0 && e.y >= 0 && e.x <= surface.columns && e.y <= surface.rows
    if (e.type === 'up' && e.button === 'left' && dentro) surface.post('abrir')
  })

  return <Box width="100%" height={3} />
}

export default Alvo
