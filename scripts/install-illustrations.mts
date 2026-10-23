// Renders the two Android install steps as clearly labeled illustrations (not screenshots): the real
// dialogs vary by phone brand and Android version. Output: public/tutorial/instalar-permiso.png and
// instalar-confirmar.png at the same 390x844 size as the real captures.
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';

const page = (body: string) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} body{margin:0;width:390px;height:844px;font-family:'Segoe UI',Roboto,Arial,sans-serif;background:#eef1ec;color:#17231d;display:flex;flex-direction:column}
  .tag{margin:18px auto 0;padding:6px 14px;border-radius:999px;background:#fff3d9;color:#5a3500;font-weight:700;font-size:15px}
  .phone{margin:16px 18px 0;flex:1;background:#fff;border-radius:28px;box-shadow:0 4px 18px #0b1f1420;padding:26px 22px;display:flex;flex-direction:column;gap:18px}
  h1{font-size:25px;line-height:1.25;margin:0} p{font-size:19px;line-height:1.45;margin:0;color:#3d4a43}
  .row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px;border:2.5px solid #1f63b0;border-radius:18px;background:#e7f0fc;font-size:20px;font-weight:700;color:#0f3767}
  .switch{width:58px;height:34px;border-radius:17px;background:#1f63b0;position:relative;flex-shrink:0}.switch::after{content:'';position:absolute;right:4px;top:4px;width:26px;height:26px;border-radius:50%;background:#fff}
  .btns{display:flex;gap:12px;justify-content:flex-end;margin-top:auto} .btn{padding:14px 22px;border-radius:14px;font-size:20px;font-weight:800}
  .ghost{color:#3d4a43} .main{background:#1d5a3f;color:#fff;outline:4px solid #f3b33d;outline-offset:3px}
  .hand{font-size:17px;font-weight:700;color:#5a3500;text-align:right} .app{display:flex;gap:14px;align-items:center}
  .icon{width:56px;height:56px;border-radius:16px;background:#1d5a3f;display:grid;place-items:center;color:#d5e8ac;font-size:30px;font-weight:900}
  .note{margin:14px 18px 22px;font-size:16px;color:#3d4a43;text-align:center}
</style></head><body><div class="tag">Ilustración · tu pantalla puede variar</div>${body}<div class="note">Buscá el botón marcado en amarillo.</div></body></html>`;

const permiso = page(`<div class="phone"><h1>Chrome</h1><p>Por seguridad, tu teléfono no puede instalar apps de esta fuente.</p>
  <div class="row"><span>Permitir de esta fuente</span><span class="switch"></span></div>
  <p class="hand">↑ Activá este interruptor y volvé atrás</p>
  <div class="btns"><span class="btn ghost">Cancelar</span><span class="btn main">Configuración</span></div></div>`);
const confirmar = page(`<div class="phone"><div class="app"><span class="icon">⌂</span><h1>MiBarrio</h1></div><p>¿Querés instalar esta app?</p>
  <div class="btns" style="margin-top:24px"><span class="btn ghost">Cancelar</span><span class="btn main">Instalar</span></div>
  <p style="margin-top:28px"><strong>Si aparece Play Protect:</strong> tocá <strong>Más detalles</strong> y después:</p>
  <div class="btns" style="margin-top:0"><span class="btn main">Instalar de todas formas</span></div></div>`);

const browser = await chromium.launch({ channel: process.env.MIBARRIO_BROWSER ?? (process.platform === 'win32' ? 'chrome' : 'chromium'), headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  for (const [name, html] of [['instalar-permiso', permiso], ['instalar-confirmar', confirmar]] as const) {
    const p = await context.newPage(); await p.setContent(html); await p.screenshot({ path: resolve('public/tutorial', `${name}.png`) }); await p.close();
  }
  console.log('Ilustraciones de instalación generadas.');
} finally { await browser.close(); }
