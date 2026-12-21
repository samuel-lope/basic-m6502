// Ícone da aplicação (servido em /icon.svg; usado pelo Swagger UI e como
// favicon da página da máquina no uniterm). A página de terminal que vivia
// aqui foi removida na centralização do acesso: o terminal do BASIC 6502
// vive só no uniterm (https://uniterm.samuellopes.com.br/basic/), e esta
// aplicação é apenas API + documentação.

export const APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="24" fill="#070b08"/>
  <rect x="6" y="6" width="116" height="116" rx="18" fill="none" stroke="#1e3524" stroke-width="4"/>
  <text x="64" y="56" text-anchor="middle" fill="#a6ffba" font-family="ui-monospace, monospace" font-size="30" font-weight="700">6502</text>
  <text x="64" y="92" text-anchor="middle" fill="#58ff7a" font-family="ui-monospace, monospace" font-size="22" font-weight="700">&gt; BASIC_</text>
</svg>`;
