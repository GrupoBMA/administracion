/* Círculo de la cuenta, como el de Google (pedido del usuario, 30-nov-2026; igual en Logística y Administración).
   Junto al logo va un círculo con la inicial de la cuenta; al picarlo se abre una tarjeta con el nombre, qué tipo de
   cuenta es y "Cerrar sesión". Reemplaza al botón "Salir". Si se cambia, copiar este archivo igual en las tres apps (Catálogo también).
   Uso: Cuenta.poner(contenedor, {nombre, detalle, salir, opciones}) · Cuenta.quitar()
   opciones (30-nov-2026, para "Ver como"): [{texto, accion}], botones arriba de "Cerrar sesión".
   apps (8-dic-2026, pedido del usuario): [{texto, url}], botones para pasar a otra app de Grupo BMA (p. ej. Catálogo ⇄
   Logística). Cada app guarda su propia sesión: la primera vez pide entrar con la cuenta de esa app. */
(function(){
  var COLORES = ['#3b6fd8', '#2f9b74', '#c2642c', '#8a5cc7', '#c0477a', '#4b8a9e'];
  var css = '' +
    '.cta-btn{flex:none;width:34px;height:34px;border-radius:50%;border:0;padding:0;display:grid;place-items:center;color:#fff;font-size:14px;font-weight:600;letter-spacing:-.01em;cursor:pointer;box-shadow:0 0 0 2px var(--surface,#fff),0 0 0 3px var(--border,rgba(0,0,0,.08));transition:transform .15s ease}' +
    '.cta-btn:active{transform:scale(.94)}' +
    '.cta-btn[aria-expanded="true"]{box-shadow:0 0 0 2px var(--surface,#fff),0 0 0 4px var(--acento,var(--work,#3b6fd8))}' +
    '.cta-pop{position:fixed;z-index:200;width:260px;padding:20px 16px 16px;border-radius:18px;background:var(--surface,#fff);color:var(--text,#111);' +
      'box-shadow:0 12px 40px rgba(0,0,0,.18),0 0 0 1px var(--border,rgba(0,0,0,.06));text-align:center;transform-origin:top left;animation:cta-in .16s ease-out}' +
    '.cta-pop[hidden]{display:none}' +
    '@keyframes cta-in{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}' +
    '@media (prefers-reduced-motion:reduce){.cta-pop{animation:none}.cta-btn{transition:none}}' +
    '.cta-pop .cta-grande{width:56px;height:56px;margin:0 auto 10px;border-radius:50%;display:grid;place-items:center;color:#fff;font-size:22px;font-weight:600}' +
    '.cta-pop b{display:block;font-size:16px;font-weight:600;line-height:22px}' +
    '.cta-pop small{display:block;margin-top:2px;font-size:13px;color:var(--muted,var(--text2,#777))}' +
    '.cta-pop .cta-salir{text-align:center;width:100%;margin-top:16px;height:42px;border:0;border-radius:12px;background:var(--raised,var(--surface2,#efefef));color:var(--text,#111);font:inherit;font-size:15px;font-weight:500;cursor:pointer}' +
    '@media (hover:hover){.cta-pop .cta-salir:hover{background:var(--active,var(--surface2,#e6e6e6))}}' +
    '.cta-pop .cta-salir:active{transform:scale(.98)}' +
    '.cta-pop .cta-ops{display:flex;flex-direction:column;gap:6px;margin-top:16px;padding-top:14px;border-top:1px solid var(--border,rgba(0,0,0,.08))}' +
    '.cta-pop .cta-abrir{display:flex;align-items:center;justify-content:space-between;width:100%;height:42px;padding:0 12px;border:0;border-radius:12px;background:var(--raised,var(--surface2,#efefef));color:var(--text,#111);font:inherit;font-size:15px;font-weight:500;cursor:pointer}' +
    '.cta-pop .cta-abrir svg{transition:transform .15s ease}' +
    '.cta-pop .cta-abrir[aria-expanded="true"] svg{transform:rotate(180deg)}' +
    '.cta-pop .cta-lista{display:flex;flex-direction:column;gap:6px;padding:4px 0 0 10px}' +
    '.cta-pop .cta-lista[hidden]{display:none}' +
    '.cta-pop .cta-op{width:100%;height:40px;border:0;border-radius:12px;background:transparent;color:var(--text,#111);font:inherit;font-size:15px;text-align:left;padding:0 12px;cursor:pointer;box-shadow:inset 0 0 0 1px var(--border,rgba(0,0,0,.1))}' +
    '@media (hover:hover){.cta-pop .cta-op:hover{background:var(--raised,var(--surface2,#efefef))}}' +
    '.cta-pop .cta-ops + .cta-salir{margin-top:10px}' +
    '.cta-pop .cta-apps{display:flex;flex-direction:column;gap:6px;margin-top:16px;padding-top:14px;border-top:1px solid var(--border,rgba(0,0,0,.08))}' +
    '.cta-pop .cta-app{display:flex;align-items:center;justify-content:space-between;height:42px;padding:0 12px;border-radius:12px;color:var(--text,#111);font-size:15px;font-weight:500;text-decoration:none;box-shadow:inset 0 0 0 1px var(--border,rgba(0,0,0,.1))}' +
    '@media (hover:hover){.cta-pop .cta-app:hover{background:var(--raised,var(--surface2,#efefef))}}' +
    '.cta-pop .cta-app:active{transform:scale(.98)}' +
    '.cta-pop .cta-apps + .cta-ops{margin-top:10px;padding-top:0;border-top:0}' +
    '.cta-pop .cta-apps + .cta-salir,.cta-pop .cta-ops + .cta-salir{margin-top:10px}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var btn = null, pop = null;
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] }) }
  // Inicial del nombre; si termina en número se agrega ("Bodega 1" → B1)
  function iniciales(n){
    n = String(n || '?').trim(); var num = /(\d+)\s*$/.exec(n);
    return (n.charAt(0).toUpperCase() || '?') + (num ? num[1] : '');
  }
  function color(n){ var h = 0; n = String(n || ''); for(var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0; return COLORES[h % COLORES.length] }
  function cerrar(){ if(pop){ pop.hidden = true; btn.setAttribute('aria-expanded', 'false') } }
  function abrir(){
    var r = btn.getBoundingClientRect(), w = 260;
    pop.style.top = (r.bottom + 8) + 'px';
    pop.style.left = Math.max(12, Math.min(r.left, innerWidth - w - 12)) + 'px';
    var ab = pop.querySelector('.cta-abrir'); // cada vez que se abre, las opciones empiezan plegadas
    if(ab){ ab.setAttribute('aria-expanded', 'false'); pop.querySelector('.cta-lista').hidden = true }
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
    pop.querySelector('.cta-salir').focus();
  }
  function quitar(){ if(btn) btn.remove(); if(pop) pop.remove(); btn = pop = null }
  function poner(contenedor, o){
    quitar(); if(!contenedor) return;
    var ini = iniciales(o.nombre), c = color(o.nombre);
    btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'cta-btn'; btn.style.background = c;
    btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
    btn.title = 'Cuenta: ' + o.nombre; btn.setAttribute('aria-label', 'Cuenta: ' + o.nombre);
    btn.textContent = ini;
    pop = document.createElement('div');
    pop.className = 'cta-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Tu cuenta');
    pop.innerHTML = '<div class="cta-grande" style="background:' + c + '">' + esc(ini) + '</div><b>' + esc(o.nombre) + '</b>' +
      (o.detalle ? '<small>' + esc(o.detalle) + '</small>' : '') +
      // Con título, las opciones se esconden detrás de un botón que las despliega (pedido del usuario, 30-nov-2026)
      (o.apps && o.apps.length ? '<div class="cta-apps">' + o.apps.map(function(a){
        return '<a class="cta-app" href="' + esc(a.url) + '">' + esc(a.texto) +
          '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3l4 4-4 4"/></svg></a>' }).join('') + '</div>' : '') +
      (o.opciones && o.opciones.length ? '<div class="cta-ops">' +
        (o.opcionesTitulo ? '<button type="button" class="cta-abrir" aria-expanded="false">' + esc(o.opcionesTitulo) +
          '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 5.5 3.5 3.5 3.5-3.5"/></svg></button>' : '') +
        '<div class="cta-lista"' + (o.opcionesTitulo ? ' hidden' : '') + '>' +
        o.opciones.map(function(x, i){ return '<button type="button" class="cta-op" data-op="' + i + '">' + esc(x.texto) + '</button>' }).join('') + '</div></div>' : '') +
      '<button type="button" class="cta-salir">Cerrar sesión</button>';
    contenedor.appendChild(btn); document.body.appendChild(pop);
    btn.addEventListener('click', function(e){ e.stopPropagation(); if(pop.hidden) abrir(); else cerrar() });
    pop.addEventListener('click', function(e){ e.stopPropagation() });
    pop.querySelector('.cta-salir').addEventListener('click', function(){ cerrar(); if(o.salir) o.salir() });
    var abrirOps = pop.querySelector('.cta-abrir');
    if(abrirOps) abrirOps.addEventListener('click', function(){
      var l = pop.querySelector('.cta-lista'), si = l.hidden; l.hidden = !si; abrirOps.setAttribute('aria-expanded', si);
    });
    pop.querySelectorAll('.cta-op').forEach(function(b){ b.addEventListener('click', function(){ cerrar(); var x = o.opciones[+b.dataset.op]; if(x && x.accion) x.accion() }) });
  }
  document.addEventListener('click', cerrar);
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && pop && !pop.hidden){ cerrar(); btn.focus() } });
  addEventListener('resize', cerrar);
  addEventListener('scroll', cerrar, true);
  window.Cuenta = {poner: poner, quitar: quitar};
})();
