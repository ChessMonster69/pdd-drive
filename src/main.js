// Точка входа: движок, шоурум, экраны и главный цикл
import '@fontsource-variable/manrope';
import '@fontsource-variable/sofia-sans-extra-condensed';
import './styles.css';
import { Engine } from './game/engine.js';
import { Input } from './game/input.js';
import { Showroom } from './game/showroom.js';
import { store } from './core/save.js';
import { setVolume } from './core/audio.js';
import { app, home, go, toast } from './ui/app.js';
import { esc } from './core/utils.js';
import './ui/menu.js';
import './ui/topics.js';
import './ui/quiz.js';
import './ui/blitz.js';
import './ui/garage.js';
import './ui/drive.js';
import { joinByCode } from './ui/race.js';
import './ui/characters.js';
import './ui/tasks.js';
import { count, tasksHook } from './core/tasks.js';
import './ui/tuning.js';
import { music } from './core/music.js';
import { initCloud } from './core/cloud.js';

function boot() {
  const canvas = document.getElementById('scene');
  let engine;
  try {
    engine = new Engine(canvas);
  } catch (e) {
    console.error(e);
    document.getElementById('ui').innerHTML =
      '<div class="fatal glass"><h2>WebGL недоступен</h2><p>Игре нужен браузер с поддержкой WebGL 2 (Chrome, Edge, Firefox, Safari последних версий) и включённым аппаратным ускорением.</p></div>';
    return;
  }
  const st = store.s.settings;
  if (st.autoQuality) {
    st.quality = detectQuality(engine.renderer);
    store.save();
  }
  engine.setQuality(st.quality);
  setVolume(store.s.settings.volume);

  app.root = document.getElementById('ui');
  app.engine = engine;
  app.input = new Input();
  app.showroom = new Showroom(engine);
  app.go = go;
  window.__app = app; // для отладки из консоли

  music.play('menu');
  home();
  document.getElementById('boot')?.remove();

  // прогресс из аккаунта приходит чуть позже: перерисовываем меню, если игрок в нём
  initCloud(() => {
    if (!app.session && ['menu', 'settings', 'topics', 'garage', 'tasks', 'stats'].includes(app.current?.name)) go(app.current.name, app.current.params, { replace: true });
  });

  // ссылка-приглашение: …#lobby=КОД
  const invite = /^#lobby=([A-Za-z0-9]+)$/.exec(location.hash);
  if (invite) {
    history.replaceState(null, '', location.pathname + location.search);
    go('race');
    joinByCode(invite[1]);
  }

  tasksHook.done = (t) => toast(`Задание выполнено: ${esc(t.t)}. Награда ждёт в меню`, 'coin', 4500);

  // пройденный путь для статистики: записываем кусками и при выходе из заезда
  let metres = 0;
  const drive = (s, dt) => {
    if (s && !s.paused && !s.ended && s.state !== 'wait' && s.state !== 'done') metres += Math.abs((s.me?.shown || s.veh)?.speed || 0) * dt;
    if (metres > (s ? 500 : 0)) {
      count('m', Math.round(metres));
      metres = 0;
    }
  };

  let last = performance.now();
  let fpsT = 0, frames = 0, slowWindows = 0;
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
    last = now;
    const input = app.input;
    input.update(dt);
    const s = app.session;
    drive(s, dt);
    if (s) {
      if (s.paused) {
        if (input.consume('pause')) s.togglePause(false);
      } else s.update(dt);
      engine.render();
    } else if (app.show3d) {
      app.stage.update(dt);
      engine.render();
    }
    input.endFrame();
    // замер FPS; при долгой просадке — автоматически упрощаем графику
    if (s && !s.paused && !s.ended) {
      frames++;
      fpsT += dt;
      if (fpsT > 4) {
        const fps = frames / fpsT;
        frames = 0;
        fpsT = 0;
        s.fps = fps;
        slowWindows = fps < 30 ? slowWindows + 1 : 0;
        if (slowWindows >= 2 && store.s.settings.autoQuality) {
          slowWindows = 0;
          lowerQuality(engine, s);
        }
      }
    } else {
      frames = 0;
      fpsT = 0;
      slowWindows = 0;
    }
  };
  requestAnimationFrame(loop);

  document.addEventListener('visibilitychange', () => {
    const s = app.session;
    if (document.hidden && s && !s.paused && !s.ended) {
      s.togglePause(true);
      if (s.online) runHidden();
    }
  });
}

// Свёрнутая вкладка не рисует кадры, но сетевая гонка должна идти дальше (хозяин ведёт ботов и пересылает данные).
// Таймеры в фоне замедляются, поэтому тикаем из отдельного потока.
function runHidden() {
  const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' }));
  const w = new Worker(url);
  URL.revokeObjectURL(url);
  let last = performance.now();
  w.onmessage = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!document.hidden || !app.session?.online) return w.terminate();
    app.input.update(dt);
    app.session.update(dt);
    app.input.endFrame();
  };
}

// стартовое качество по видеокарте
function detectQuality(renderer) {
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    name = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
  } catch {
    /* нет информации — считаем средним */
  }
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low';
  if (matchMedia('(pointer: coarse)').matches) return 'low';
  if (/intel|uhd|iris|mali|adreno|powervr|apple|radeon\(tm\) graphics|vega \d+ graphics/i.test(name)) return 'medium';
  return 'high';
}

function lowerQuality(engine, session) {
  const order = ['low', 'medium', 'high'];
  const st = store.s.settings;
  const i = order.indexOf(st.quality);
  if (i <= 0) return;
  st.quality = order[i - 1];
  store.save();
  engine.setQuality(st.quality);
  engine.setTimeOfDay(engine.timeOfDay); // туман и свечение под новое качество
  if (engine.rain) engine.applyRainFog();
  session.hud?.flash(`Графика: ${st.quality === 'low' ? 'низкая' : 'средняя'} — для плавности (можно изменить в настройках)`, 'info', 3.5);
}

boot();
