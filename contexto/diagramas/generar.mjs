#!/usr/bin/env node
// Arma la página de diagramas de RecargaT a partir de los archivos NN-*.md de esta carpeta.
//
// Uso:
//   node contexto/diagramas/generar.mjs             -> escribe contexto/diagramas/index.html
//   node contexto/diagramas/generar.mjs --artifact  -> escribe index.html sin enlaces relativos (para publicarla aparte)
//
// Los .md son la fuente: se corrigen allí y se vuelve a generar la página. No tiene dependencias.
// Formato de cada .md: "# Título", un párrafo que dice qué muestra, un bloque ```mermaid,
// y las secciones "## Por confirmar" y "## Relacionado" (listas con guiones).

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const artifact = process.argv.includes('--artifact');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(text) {
  let h = esc(text).replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) =>
    artifact ? `<span class="ref">${label}</span>` : `<a href="${url}">${label}</a>`);
  return h;
}

function parse(file) {
  const lines = readFileSync(join(dir, file), 'utf8').split('\n');
  const d = { id: file.slice(0, 2), file, title: '', intro: [], code: '', confirmar: [], relacionado: [] };
  let mode = 'intro';
  for (const line of lines) {
    if (mode === 'intro' && line.startsWith('# ')) { d.title = line.slice(2).trim(); continue; }
    if (line.startsWith('```mermaid')) { mode = 'code'; continue; }
    if (mode === 'code') { if (line.startsWith('```')) { mode = 'after'; continue; } d.code += line + '\n'; continue; }
    if (line.startsWith('## ')) { mode = line.toLowerCase().includes('confirmar') ? 'confirmar' : 'relacionado'; continue; }
    if (mode === 'intro' && line.trim()) d.intro.push(line.trim());
    if ((mode === 'confirmar' || mode === 'relacionado') && line.startsWith('- ')) d[mode].push(line.slice(2).trim());
  }
  return d;
}

const files = readdirSync(dir).filter((f) => /^\d\d-.*\.md$/.test(f)).sort();
const docs = files.map(parse);
const grupos = [
  { nombre: 'Estructura', ids: ['01', '02'] },
  { nombre: 'Secuencias', ids: ['03', '04', '05'] },
];
const corto = { '01': 'C1 Contexto', '02': 'C2 Contenedores', '03': 'Una carga', '04': 'Pérdida de red', '05': 'Corte de luz' };
const hoy = new Date().toISOString().slice(0, 10);

const tabs = grupos.map((g) => `
      <div class="grupo"><span class="grupo-n">${g.nombre}</span>${g.ids.map((id) =>
        `<button class="tab" data-id="d${id}" role="tab">${corto[id] || id}</button>`).join('')}</div>`).join('');

const secciones = docs.map((d) => `
    <section class="vista" id="d${d.id}" role="tabpanel" hidden>
      <h2>${esc(d.title)}</h2>
      <p class="que">${inline(d.intro.join(' '))}</p>
      <div class="diagrama"><pre class="mermaid" data-src="${d.id}">${esc(d.code)}</pre></div>
      ${d.confirmar.length ? `<aside class="confirmar"><h3>Por confirmar</h3><ul>${d.confirmar.map((x) => `<li>${inline(x)}</li>`).join('')}</ul></aside>` : ''}
      ${d.relacionado.length ? `<p class="rel"><strong>Relacionado:</strong> ${d.relacionado.map(inline).join(' · ')}</p>` : ''}
    </section>`).join('');

const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mapa de RecargaT: diagramas</title>
<meta name="claude:search" content="Página con los diagramas de arquitectura de RecargaT, una plataforma de carga de autos eléctricos en conjuntos residenciales. Tiene pestañas con el contexto (C1), los contenedores (C2) y tres diagramas de secuencia: una carga normal, la pérdida de red y el corte de luz. Cada diagrama trae lo que falta por confirmar y los documentos relacionados.">
<style>
  :root { --bg:#fbfaf7; --fg:#1d1d1b; --mut:#615f58; --line:#dedbd2; --card:#fff; --acc:#0f6b4f; --warn-bg:#fff5df; --warn-line:#e3b659; }
  @media (prefers-color-scheme: dark) { :root { --bg:#17181a; --fg:#ece9e1; --mut:#a9a69d; --line:#34363a; --card:#1f2023; --acc:#5fcf9f; --warn-bg:#2b2416; --warn-line:#8a6a22; } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif; }
  .pag { max-width:1100px; margin:0 auto; padding:28px 20px 56px; }
  h1 { font-size:1.6rem; margin:0 0 4px; }
  .sub { color:var(--mut); margin:0 0 20px; }
  nav { display:flex; flex-wrap:wrap; gap:14px 28px; border-bottom:1px solid var(--line); padding-bottom:12px; margin-bottom:22px; }
  .grupo { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
  .grupo-n { font-size:.78rem; text-transform:uppercase; letter-spacing:.06em; color:var(--mut); margin-right:4px; }
  .tab { font:inherit; font-size:.92rem; padding:6px 12px; border:1px solid var(--line); background:var(--card); color:var(--fg); border-radius:8px; cursor:pointer; }
  .tab[aria-selected="true"] { background:var(--acc); border-color:var(--acc); color:#fff; }
  @media (prefers-color-scheme: dark) { .tab[aria-selected="true"] { color:#0b1a13; } }
  h2 { font-size:1.25rem; margin:0 0 8px; }
  .que { margin:0 0 18px; max-width:72ch; }
  .diagrama { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px; overflow-x:auto; }
  .diagrama pre.mermaid { margin:0; text-align:center; font-family:inherit; }
  .confirmar { margin-top:18px; background:var(--warn-bg); border:1px solid var(--warn-line); border-radius:10px; padding:10px 16px; }
  .confirmar h3 { margin:0 0 4px; font-size:.95rem; }
  .confirmar ul { margin:0; padding-left:20px; }
  .rel { color:var(--mut); font-size:.92rem; }
  .ref { text-decoration:underline dotted; }
  code { background:var(--line); padding:1px 5px; border-radius:4px; font-size:.88em; }
  a { color:var(--acc); }
  footer { margin-top:30px; color:var(--mut); font-size:.85rem; }
  @media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<div class="pag">
  <h1>Mapa de RecargaT</h1>
  <p class="sub">Dos aplicaciones en Railway (la web y el servidor de cargadores), una base en Supabase y un cargador Vestel. Línea punteada: por confirmar.</p>
  <nav role="tablist">${tabs}
  </nav>${secciones}
  <footer>Generada el ${hoy} desde los archivos de <code>contexto/diagramas/</code>${artifact ? '' : ' con <code>node contexto/diagramas/generar.mjs</code>'}. Si algo no coincide con la realidad, se corrige en el <code>.md</code> y se vuelve a generar. Para dibujarlos esta página necesita internet.</footer>
</div>
<script type="module">
  import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
  const oscuro = matchMedia('(prefers-color-scheme: dark)').matches;
  mermaid.initialize({ startOnLoad: false, theme: oscuro ? 'dark' : 'default', securityLevel: 'strict', sequence: { useMaxWidth: true, wrap: true }, flowchart: { useMaxWidth: true, htmlLabels: true } });
  const hechas = new Set();
  const tabs = [...document.querySelectorAll('.tab')];
  const vistas = [...document.querySelectorAll('.vista')];
  async function mostrar(id) {
    if (!vistas.some((v) => v.id === id)) id = vistas[0].id;
    vistas.forEach((v) => { v.hidden = v.id !== id; });
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.id === id)));
    if (!hechas.has(id)) {
      hechas.add(id);
      const nodo = document.querySelector('#' + id + ' .mermaid');
      try { await mermaid.run({ nodes: [nodo] }); }
      catch (e) { nodo.insertAdjacentHTML('beforebegin', '<p>No se pudo dibujar este diagrama: ' + String(e.message || e).replace(/</g, '&lt;') + '</p>'); }
    }
  }
  tabs.forEach((t) => t.addEventListener('click', () => { location.hash = t.dataset.id; }));
  addEventListener('hashchange', () => mostrar(location.hash.slice(1)));
  mostrar(location.hash.slice(1));
</script>
</body>
</html>
`;

writeFileSync(join(dir, 'index.html'), html);
console.log(`index.html generado con ${docs.length} diagramas${artifact ? ' (versión para publicar aparte)' : ''}`);
