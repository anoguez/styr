import { describe, expect, it } from 'vitest'
import {
  BOARD_COLUMN_MIN_WIDTH,
  DEFAULT_PANEL_LAYOUT,
  HANDLE_SIZE,
  MIN_BOARD_WIDTH,
  MIN_CONTENT_SIZE,
  boardMinWidth,
  minContentSize,
  MIN_PANEL_SIZE,
  clampPanelSize,
  dockEdge,
  panelGrid,
  resolvePanelSizes,
  dropDockAt,
  movePanel,
  panelSizeFor,
  parsePanelLayout,
  resizePanel,
  resizedPanelSize
} from './panelLayout.js'

describe('panel layout', () => {
  it('defaults to the terminal at the bottom and the agents on the right', () => {
    expect(DEFAULT_PANEL_LAYOUT.terminal.dock).toBe('bottom')
    expect(DEFAULT_PANEL_LAYOUT.agents.dock).toBe('right')
  })

  it('keeps a size when a panel moves along the same axis, and drops it across axes', () => {
    const sized = resizePanel(DEFAULT_PANEL_LAYOUT, 'terminal', 300)
    expect(movePanel(sized, 'terminal', 'top').terminal).toEqual({ dock: 'top', size: 300 })
    expect(movePanel(sized, 'terminal', 'left').terminal).toEqual({ dock: 'left', size: null })
    expect(movePanel(sized, 'terminal', 'bottom')).toBe(sized)
    expect(movePanel(sized, 'terminal', 'left').agents).toBe(sized.agents)
  })

  it('opens the terminal at a share of the room until it is resized', () => {
    expect(panelSizeFor({ dock: 'bottom', size: null }, 'terminal', 1000)).toBe(450)
    expect(panelSizeFor({ dock: 'right', size: 320 }, 'terminal', 1000)).toBe(320)
    expect(panelSizeFor({ dock: 'right', size: null }, 'agents', 1000)).toBe(288)
  })

  it('never shrinks a panel below its floor or squeezes the content out', () => {
    expect(clampPanelSize('terminal', 10, 1000)).toBe(MIN_PANEL_SIZE.terminal)
    expect(clampPanelSize('terminal', 5000, 1000)).toBe(1000 - HANDLE_SIZE - MIN_CONTENT_SIZE)
    // A window too small for both keeps the panel's floor.
    expect(clampPanelSize('agents', 400, 300)).toBe(MIN_PANEL_SIZE.agents)
  })

  it('grows a panel as its edge is dragged away from it', () => {
    expect(resizedPanelSize('terminal', 'bottom', 300, -50, 1000)).toBe(350)
    expect(resizedPanelSize('terminal', 'top', 300, -50, 1000)).toBe(250)
    expect(resizedPanelSize('agents', 'right', 300, 40, 1000)).toBe(260)
    expect(resizedPanelSize('agents', 'left', 300, 40, 1000)).toBe(340)
  })

  it('drops on the nearest edge, relative to the area', () => {
    expect(dropDockAt(10, 300, 1000, 600)).toBe('left')
    expect(dropDockAt(990, 300, 1000, 600)).toBe('right')
    expect(dropDockAt(500, 20, 1000, 600)).toBe('top')
    expect(dropDockAt(500, 590, 1000, 600)).toBe('bottom')
    // 200px in from the left of 1000 (20%) is nearer than 150px up from the bottom of 600 (25%).
    expect(dropDockAt(200, 450, 1000, 600)).toBe('left')
  })

  it('puts the border on the edge that faces the content', () => {
    expect(dockEdge('left').border).toBe('border-r')
    expect(dockEdge('right').border).toBe('border-l')
    expect(dockEdge('bottom').cursor).toBe('cursor-row-resize')
  })

  it('docks the panel moved last inside the other one', () => {
    const terminalLeft = movePanel(DEFAULT_PANEL_LAYOUT, 'terminal', 'left')
    expect(terminalLeft.outer).toBe('agents')
    const agentsBottom = movePanel(terminalLeft, 'agents', 'bottom')
    expect(agentsBottom.outer).toBe('terminal')
  })

  it('lays the default out as the board over the terminal, the agents at full height', () => {
    const open = { open: { terminal: true, agents: true }, terminalFills: false }
    const grid = panelGrid(DEFAULT_PANEL_LAYOUT, open, {
      terminal: { size: 300 },
      agents: { size: 288 }
    })
    expect(grid.areas).toBe(
      '"board agents-handle agents" "terminal-handle agents-handle agents" "terminal agents-handle agents"'
    )
    expect(grid.columns).toBe('minmax(0,1fr) 4px 288px')
    expect(grid.rows).toBe('minmax(0,1fr) 4px 300px')
  })

  it('keeps the terminal at full height when the agents move to the bottom after it', () => {
    const layout = movePanel(
      movePanel(DEFAULT_PANEL_LAYOUT, 'terminal', 'left'),
      'agents',
      'bottom'
    )
    const open = { open: { terminal: true, agents: true }, terminalFills: false }
    const grid = panelGrid(layout, open, { terminal: { size: 400 }, agents: { size: 220 } })
    expect(grid.areas).toBe(
      '"terminal terminal-handle board" "terminal terminal-handle agents-handle" "terminal terminal-handle agents"'
    )
    expect(grid.columns).toBe('400px 4px minmax(0,1fr)')
    expect(grid.rows).toBe('minmax(0,1fr) 4px 220px')
  })

  it('gives a closed panel no room, and an expanded terminal the board’s', () => {
    const closed = panelGrid(
      DEFAULT_PANEL_LAYOUT,
      { open: { terminal: false, agents: true }, terminalFills: false },
      { terminal: { size: 300 }, agents: { size: 288 } }
    )
    expect(closed.rows).toBe('minmax(0,1fr) 0px 0px')
    const filled = panelGrid(
      DEFAULT_PANEL_LAYOUT,
      { open: { terminal: true, agents: true }, terminalFills: true },
      { terminal: { size: 300 }, agents: { size: 288 } }
    )
    expect(filled.rows).toBe('0px 0px minmax(0,1fr)')
  })

  it('sizes the inner panel against the room the outer one leaves on its axis', () => {
    const layout = movePanel(DEFAULT_PANEL_LAYOUT, 'terminal', 'right')
    const sizes = resolvePanelSizes(
      layout,
      { open: { terminal: true, agents: true }, terminalFills: false },
      { width: 1200, height: 800 }
    )
    expect(sizes.agents).toMatchObject({ size: 288, room: 1200 })
    expect(sizes.terminal.room).toBe(1200 - 288 - 4)
  })

  it('needs one minimum column per status, with the gaps and the padding, to fit the board', () => {
    expect(boardMinWidth(4)).toBe(4 * BOARD_COLUMN_MIN_WIDTH + 3 * 14 + 2 * 16)
    expect(boardMinWidth(1)).toBe(BOARD_COLUMN_MIN_WIDTH + 32)
    expect(boardMinWidth(0)).toBe(boardMinWidth(1))
    expect(MIN_BOARD_WIDTH).toBe(boardMinWidth(1))
  })

  it('leaves the board a column’s width beside a side panel, and its height above a bottom one', () => {
    expect(minContentSize('left')).toBe(MIN_BOARD_WIDTH)
    expect(minContentSize('right')).toBe(MIN_BOARD_WIDTH)
    expect(minContentSize('bottom')).toBe(MIN_CONTENT_SIZE)
    expect(minContentSize('top')).toBe(MIN_CONTENT_SIZE)
    // Dragged far past the board, a side panel stops a column short of the far edge.
    expect(resizedPanelSize('terminal', 'right', 400, -5000, 1200)).toBe(
      1200 - HANDLE_SIZE - MIN_BOARD_WIDTH
    )
    expect(resizedPanelSize('terminal', 'left', 400, 5000, 1200)).toBe(
      1200 - HANDLE_SIZE - MIN_BOARD_WIDTH
    )
    expect(resizedPanelSize('terminal', 'bottom', 300, -5000, 800)).toBe(
      800 - HANDLE_SIZE - MIN_CONTENT_SIZE
    )
    expect(panelSizeFor({ dock: 'left', size: 5000 }, 'terminal', 1000)).toBe(
      1000 - HANDLE_SIZE - MIN_BOARD_WIDTH
    )
  })

  it('keeps a live drag inside the board’s minimum too', () => {
    const layout = movePanel(DEFAULT_PANEL_LAYOUT, 'terminal', 'left')
    const visibility = { open: { terminal: true, agents: false }, terminalFills: false }
    const sizes = resolvePanelSizes(
      layout,
      visibility,
      { width: 1200, height: 800 },
      {
        terminal: 5000
      }
    )
    expect(sizes.terminal.size).toBe(1200 - HANDLE_SIZE - MIN_BOARD_WIDTH)
    expect(sizes.terminal.keep).toBe(MIN_BOARD_WIDTH)
  })

  it('leaves the inner panel its floor when the outer one shares its axis', () => {
    // The terminal moved left last, so it docks inside the agents on the right.
    const layout = resizePanel(movePanel(DEFAULT_PANEL_LAYOUT, 'terminal', 'left'), 'agents', 5000)
    const both = { open: { terminal: true, agents: true }, terminalFills: false }
    const sizes = resolvePanelSizes(layout, both, { width: 1400, height: 800 })
    const keep = MIN_BOARD_WIDTH + MIN_PANEL_SIZE.terminal + HANDLE_SIZE
    expect(sizes.agents).toEqual({ size: 1400 - HANDLE_SIZE - keep, room: 1400, keep })
    expect(sizes.terminal.size).toBe(MIN_PANEL_SIZE.terminal)
    // Nothing is left over for the board but its minimum: the panels never push it out.
    const board = 1400 - sizes.agents.size - sizes.terminal.size - 2 * HANDLE_SIZE
    expect(board).toBe(MIN_BOARD_WIDTH)
    // With the terminal closed the agents may take the terminal's share as well.
    const agentsOnly = { open: { terminal: false, agents: true }, terminalFills: false }
    expect(resolvePanelSizes(layout, agentsOnly, { width: 1400, height: 800 }).agents.size).toBe(
      1400 - HANDLE_SIZE - MIN_BOARD_WIDTH
    )
  })

  it('reads a saved layout leniently', () => {
    expect(parsePanelLayout(null)).toEqual(DEFAULT_PANEL_LAYOUT)
    expect(
      parsePanelLayout({ terminal: { dock: 'left', size: 412.6 }, agents: { dock: 'nowhere' } })
    ).toEqual({
      terminal: { dock: 'left', size: 413 },
      agents: DEFAULT_PANEL_LAYOUT.agents,
      outer: 'agents'
    })
    expect(parsePanelLayout({ terminal: { dock: 'top', size: -3 } }).terminal).toEqual({
      dock: 'top',
      size: null
    })
  })
})
