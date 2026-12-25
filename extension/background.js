// Abre o app logo após instalar e ao clicar no ícone.
const open = () => chrome.tabs.create({ url: 'index.html' });
chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install') open(); });
chrome.action.onClicked.addListener(open);
