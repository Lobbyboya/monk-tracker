// The main set follows the outlined pictograms in the dashboard.
const habitSymbols = {
  '💧': '<path fill="#18c0ee" d="M15 3 8.4 15.4a7.65 7.65 0 1 0 13.2 0Z"/><path fill="none" stroke="#fff" opacity=".65" stroke-width="1.4" d="M10.6 18q-.4 4.8 3.5 5.4"/>',
  '📚': '<path fill="#ff861b" d="M26 20H7a3.5 3.5 0 0 0 0 7h19Z"/><path fill="#fff" d="M26 22H14a1.6 1.6 0 0 0 0 3h12" stroke-width=".8"/><path fill="#009eef" d="M25 13H6a3.5 3.5 0 0 0 0 7h19Z"/><path fill="#fff" d="M25 15H13a1.6 1.6 0 0 0 0 3h12" stroke-width=".8"/><path fill="#9bdd35" d="M27 6H8a3.5 3.5 0 0 0 0 7h19Z"/><path fill="#fff" d="M27 8H14a1.6 1.6 0 0 0 0 3h13" stroke-width=".8"/>',
  '💻': '<rect fill="#a9aeb2" x="5" y="7" width="20" height="16" rx="1.6"/><path fill="#4e5258" stroke-width=".8" d="M7 9H23V21H7Z"/><path fill="#d5d6d6" d="M5 22H25L28 25Q28 26 26 26H4Q2 26 2 25Z"/>',
  '🏃‍♀️': '<path fill="#824822" d="M10 8Q7 2 5 9L3 13Q10 14 10 8Z"/><circle fill="#ffbe37" cx="14" cy="8" r="4.3"/><path fill="#926235" d="M10 7Q9 2 18 4L20 3 17 8 14 6 13 9Z"/><path fill="#ffd041" d="M12 12 8 13 5 18 8 18 11 15 14 17 19 17 22 14 21 12 18 14 16 12Z"/><path fill="#ff8322" d="M12 12Q16 10 17 14L15 19 10 18Z"/><path fill="#1a9bca" d="M10 17 15 18 21 20 22 24 19 24 17 22 13 21 10 26 6 24Z"/><path fill="#fad23a" d="M4 22 8 24 7 28 4 26ZM20 24H24V20H22L19 21Z"/>',
  '🍵': '<ellipse fill="#e9c987" cx="15" cy="22" rx="12" ry="5"/><path fill="#dfd4b2" d="M2 12Q4 26 15 24Q26 25 28 12Z"/><ellipse fill="white" cx="15" cy="12" rx="13" ry="8"/><ellipse fill="#a1c72c" stroke="#b39430" stroke-width=".8" cx="15" cy="13" rx="10.5" ry="5"/><path fill="none" stroke="white" d="M9 12 11 15M14 11 16 14M19 11 21 14"/>',
  '🧘‍♀️': '<path fill="#47290d" d="M8 17Q5 4 15 3Q24 3 22 17Z"/><ellipse cx="15" cy="10" rx="4.9" ry="5.3" fill="#ffba29"/><path fill="#12bf99" d="M10 14 14 16 20 14 21 23H8Z"/><path fill="#ffc835" d="M10 14 6 19 3 20Q1 22 6 24L12 18ZM20 14 24 19 27 20Q29 22 24 24L18 18Z"/><path fill="#ffb42c" d="M5 23 12 21 23 22Q29 26 17 28Q10 28 5 23Z"/><path fill="none" d="M7 23 16 26 23 23"/>',
  '📝': '<path fill="white" d="M2 2H23V28H2Z"/><path stroke="#9da3a8" stroke-width="1.1" d="M5 6H19M5 9H19M5 12H19M5 15H19M5 18H19M5 21H19M5 24H19"/><path fill="#ffd556" stroke-width="1" d="M11 21 25 6 28 9 13 23 9 24Z"/><path fill="#ff9a43" d="M23 8 26 5 29 8 26 11Z"/>'
};
function habitIcon(emoji) {
  return habitSymbols[emoji]
    ? `<svg aria-hidden="true" viewBox="0 0 30 30" width="29" height="29" stroke="#251f1d" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round">${habitSymbols[emoji]}</svg>`
    : esc(emoji);
}

glyphs.walk = '<circle cx="13.5" cy="3.5" r="1.7" fill="currentColor"/><path d="m5 12 2-4 5-1 3 5 4 1m-7-6-2 7 5 3 1 5m-6-8-4 8" stroke-width="2.2"/>';
glyphs.habit = '<rect x="2" y="8" width="20" height="12" rx="6"/><rect x="9" y="5" width="6" height="5" rx="2" fill="white"/>';
const sampleAvatar = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="#aba583" d="M0 0h24v24H0z"/><path fill="#d2c7b8" d="M0 20 6 0h10l7 16-5 8H6Z"/><path fill="#53634c" d="M0 9V2l5 6L2 0h5L6 12l1 11-4-6Z M18 21 15 11l5 3-2-8 6 6v7Z"/><path fill="#694932" d="M9 13Q7 5 12 5t3 9l4 6H6Z"/><path fill="#dfa888" d="M11 8q0 6 3 3L14 9Z"/><path fill="#eee6d2" d="M7 24q1-12 4-11l3 2 1-3q4 4 3 12Z"/><path fill="#906c52" d="M0 15 8 24H2ZM20 0l2 12-6-9ZM10 3l2 5 3-5Z"/></svg>';
