// Le launcher a déjà son menu : on retire celui du site et son pied de page, avant le premier affichage.
const { webFrame } = require('electron');
const origin = process.argv.find((a) => a.startsWith('--site-origin='))?.slice('--site-origin='.length);
if (process.isMainFrame && location.origin === origin) {
  webFrame.insertCSS(`
    header.container-fluid, footer { display: none !important; }
    main.content { margin-top: 1.5rem !important; margin-bottom: 1.5rem !important; }
    html { scrollbar-color: #087cff #050914; scrollbar-width: thin; }
  `);
}
