/* Ícones Lucide (licença em ui/vendor/Lucide-LICENSE) e pictogramas dos hábitos. SVG estático, sem dados do usuário. */
const glyphs = {
  'chevron-up': '<path d="m18 15-6-6-6 6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'plus': '<path d="M5 12h14"/><path d="M12 5v14"/>',
  'check': '<path d="M20 6 9 17l-5-5"/>',
  'x': '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  'pencil': '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  'trash-2': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
  minus: '<path d="M5 12h14"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'
};
export type Glyph = keyof typeof glyphs;

const symbols: { [emoji: string]: string } = {
  '💧': '<path fill="#18c0ee" d="M15 3 8.4 15.4a7.65 7.65 0 1 0 13.2 0Z"/><path fill="none" stroke="#fff" opacity=".65" stroke-width="1.4" d="M10.6 18q-.4 4.8 3.5 5.4"/>',
  '📚': '<path fill="#ff861b" d="M26 20H7a3.5 3.5 0 0 0 0 7h19Z"/><path fill="#fff" d="M26 22H14a1.6 1.6 0 0 0 0 3h12" stroke-width=".8"/><path fill="#009eef" d="M25 13H6a3.5 3.5 0 0 0 0 7h19Z"/><path fill="#fff" d="M25 15H13a1.6 1.6 0 0 0 0 3h12" stroke-width=".8"/><path fill="#9bdd35" d="M27 6H8a3.5 3.5 0 0 0 0 7h19Z"/><path fill="#fff" d="M27 8H14a1.6 1.6 0 0 0 0 3h13" stroke-width=".8"/>',
  '💻': '<rect fill="#a9aeb2" x="5" y="7" width="20" height="16" rx="1.6"/><path fill="#4e5258" stroke-width=".8" d="M7 9H23V21H7Z"/><path fill="#d5d6d6" d="M5 22H25L28 25Q28 26 26 26H4Q2 26 2 25Z"/>',
  '🏃‍♀️': '<path fill="#824822" d="M10 8Q7 2 5 9L3 13Q10 14 10 8Z"/><circle fill="#ffbe37" cx="14" cy="8" r="4.3"/><path fill="#926235" d="M10 7Q9 2 18 4L20 3 17 8 14 6 13 9Z"/><path fill="#ffd041" d="M12 12 8 13 5 18 8 18 11 15 14 17 19 17 22 14 21 12 18 14 16 12Z"/><path fill="#ff8322" d="M12 12Q16 10 17 14L15 19 10 18Z"/><path fill="#1a9bca" d="M10 17 15 18 21 20 22 24 19 24 17 22 13 21 10 26 6 24Z"/><path fill="#fad23a" d="M4 22 8 24 7 28 4 26ZM20 24H24V20H22L19 21Z"/>',
  '🍵': '<ellipse fill="#e9c987" cx="15" cy="22" rx="12" ry="5"/><path fill="#dfd4b2" d="M2 12Q4 26 15 24Q26 25 28 12Z"/><ellipse fill="white" cx="15" cy="12" rx="13" ry="8"/><ellipse fill="#a1c72c" stroke="#b39430" stroke-width=".8" cx="15" cy="13" rx="10.5" ry="5"/><path fill="none" stroke="white" d="M9 12 11 15M14 11 16 14M19 11 21 14"/>',
  '🧘‍♀️': '<path fill="#47290d" d="M8 17Q5 4 15 3Q24 3 22 17Z"/><ellipse cx="15" cy="10" rx="4.9" ry="5.3" fill="#ffba29"/><path fill="#12bf99" d="M10 14 14 16 20 14 21 23H8Z"/><path fill="#ffc835" d="M10 14 6 19 3 20Q1 22 6 24L12 18ZM20 14 24 19 27 20Q29 22 24 24L18 18Z"/><path fill="#ffb42c" d="M5 23 12 21 23 22Q29 26 17 28Q10 28 5 23Z"/><path fill="none" d="M7 23 16 26 23 23"/>',
  '📝': '<path fill="white" d="M2 2H23V28H2Z"/><path stroke="#9da3a8" stroke-width="1.1" d="M5 6H19M5 9H19M5 12H19M5 15H19M5 18H19M5 21H19M5 24H19"/><path fill="#ffd556" stroke-width="1" d="M11 21 25 6 28 9 13 23 9 24Z"/><path fill="#ff9a43" d="M23 8 26 5 29 8 26 11Z"/>'
};

function svg(content: string, attributes: string): Node {
  const template = document.createElement('template');
  template.innerHTML = `<svg aria-hidden="true" ${attributes}>${content}</svg>`;
  return template.content.firstChild!;
}

export const icon = (name: Glyph, size = 16) => svg(glyphs[name],
  `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`);

/** Pictograma próprio, ou o emoji como texto. */
export const habitIcon = (emoji: string): Node | string => Object.hasOwn(symbols, emoji)
  ? svg(symbols[emoji]!, 'viewBox="0 0 30 30" width="29" height="29" stroke="#251f1d" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"')
  : emoji;
