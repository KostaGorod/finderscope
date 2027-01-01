// Drawn on a 24 by 24 grid as single strokes.
const shapes = {
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  star: 'M12 2l3.1 6.5 7.1 1-5.1 5 1.2 7L12 18l-6.3 3.5 1.2-7-5.1-5 7.1-1Z',
  home: 'M3 11l9-8 9 8v10h-6v-6H9v6H3Z',
  heart: 'M12 20S3 15 3 9a4.5 4.5 0 0 1 9-1.5A4.5 4.5 0 0 1 21 9c0 6-9 11-9 11Z',
  draw: 'M3 17 17 3l4 4L7 21H3ZM14 6l4 4M12 21h9',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  play: 'M3 5h18v14H3ZM10 9l5 3-5 3Z',
  music: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  game: 'M7 8h10a5 5 0 0 1 4 8l-1 2-4-3H8l-4 3-1-2a5 5 0 0 1 4-8ZM8 10v4M6 12h4M16 11h.01M18 13h.01',
  book: 'M12 6q-3-3-9-2v15q6-1 9 2 3-3 9-2V4q-6-1-9 2v15',
  file: 'M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6M9 16h4',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  edit: 'M11 3H5v18h14v-8 M9 15l1-4 9-9 3 3-9 9Z M16 5l3 3',
  mail: 'M3 5h18v14H3ZM3 7l9 6 9-6',
  chat: 'M3 4h18v13H9l-6 4ZM7 9h10M7 13h6',
  people: 'M12 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M2 20q0-6 6.5-6T15 20M16 5a3.5 3.5 0 0 1 0 6M18 14q4 1 4 6',
  calendar: 'M4 5h16v16H4ZM4 10h16M8 3v4M16 3v4',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l2 2H4ZM10 22h4',
  pin: 'M12 22s-7-7-7-12a7 7 0 0 1 14 0c0 5-7 12-7 12ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  store: 'M3 10l2-6h14l2 6q-3 4-6 0-3 4-6 0-3 4-6 0ZM5 12v8h14v-8M10 20v-5h4v5',
  card: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM2 9h20M6 15h4',
  receipt: 'M5 2l3 2 4-2 4 2 3-2v20l-3-2-4 2-4-2-3 2ZM9 9h6M9 14h4',
  graph: 'M3 3v17h18M7 14l4-5 4 3 6-7',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  admin: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  code: 'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 3l-4 18',
  terminal: 'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
  branch: 'M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M8 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0M20 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M6 7v10M18 7q0 6-6 6t-6 4',
  diagram: 'M9 3h6v5H9zM2 16h6v5H2zM16 16h6v5h-6zM12 8v4M5 16v-4h14v4',
  server: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h1M7 17h1',
  cloud: 'M6 19a5 5 0 0 1-1-9.9A7 7 0 0 1 18.6 10 4.5 4.5 0 0 1 18 19Z',
  shield: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5ZM9 12l2 2 4-5',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 15v2',
  key: 'M11 15a4 4 0 1 1-8 0 4 4 0 1 1 8 0M10 12 20 2M16 6l3 3',
  tool: 'M20 6l-3 3-2-2 3-3a5 5 0 0 0-7 6l-8 8 3 3 8-8a5 5 0 0 0 6-7Z',
  scope: 'M2.8 19.1L12 9.9L16.2 14.1L7 23.3ZM1 13.1L7.4 6.7L9.5 8.8L3.1 15.2ZM4.6 13.8L6.3 15.6M8.1 10.3L9.9 12M20 1.5q.5 2.5 3 3-2.5.5-3 3-.5-2.5-3-3 2.5-.5 3-3Z',
  folder: 'M2 7V6a2 2 0 0 1 2-2h5l2.5 3H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
  next: 'M9 6l6 6-6 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  close: 'M6 6l12 12M18 6 6 18',
  out: 'M6 18 18 6M7 6h11v11',
  first: 'M5 3h14M12 21V8M6 14l6-6 6 6',
  copy: 'M9 9h11v12H9zM15 9V3H4v12h5',
  share: 'M12 15V3M7 8l5-5 5 5M5 12v9h14v-9',
  plus: 'M12 5v14M5 12h14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  download: 'M12 3v12M7 10l5 5 5-5M5 18v3h14v-3',
  upload: 'M12 15V3M7 8l5-5 5 5M5 18v3h14v-3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'
}

// The ones people can choose from, in the order the picker shows them.
export const choices = [
  'globe', 'star', 'home', 'heart', 'draw', 'camera', 'play', 'music', 'game', 'book', 'file', 'archive',
  'edit', 'mail', 'chat', 'people', 'calendar', 'clock', 'bell', 'pin', 'store', 'card', 'receipt',
  'graph', 'pulse', 'admin', 'code', 'terminal', 'branch', 'diagram', 'server', 'cloud', 'shield',
  'lock', 'key', 'tool', 'scope', 'folder'
]

export function icon(name, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', className)
  path.setAttribute('d', Object.hasOwn(shapes, name) ? shapes[name] : shapes.globe)
  svg.append(path)
  return svg
}
