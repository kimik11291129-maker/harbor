import { makeCoatSwatch } from './cat-coat.mjs';
import { SKINS } from './skins.mjs';

function stored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The current selection remains available without persistent storage.
  }
}

function setButton(button, label, pressed) {
  button.setAttribute('aria-label', label);
  button.title = label;
  button.setAttribute('aria-pressed', String(pressed));
}

export function connectControls(purr) {
  const skinKey = 'catpet-skin';
  const savedSkin = stored(skinKey);
  let skin = SKINS.find(({ id }) => id === savedSkin) ?? SKINS[0];
  const group = document.querySelector('#skins');
  const buttons = SKINS.map((choice) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'swatch';
    const swatch = makeCoatSwatch(choice);
    swatch.setAttribute('aria-hidden', 'true');
    button.append(swatch);
    button.addEventListener('click', () => {
      skin = choice;
      updateSwatches();
      store(skinKey, skin.id);
    });
    group.append(button);
    return button;
  });

  function updateSwatches() {
    for (const [i, button] of buttons.entries()) {
      setButton(button, SKINS[i].name, SKINS[i] === skin);
    }
  }

  updateSwatches();
  const sound = document.querySelector('#sound');
  const status = document.querySelector('#sound-status');
  function updateSound() {
    const { enabled, needsActivation } = purr.state();
    setButton(sound, needsActivation ? '소리 재개' : enabled ? '소리 끄기' : '소리 켜기',
      enabled && !needsActivation);
  }

  sound.addEventListener('click', async () => {
    const { enabled, needsActivation } = purr.state();
    status.hidden = true;
    if (enabled && !needsActivation) {
      purr.disable();
    } else {
      sound.disabled = true;
      try {
        await purr.enable();
      } catch {
        status.hidden = false;
      } finally {
        sound.disabled = false;
      }
    }
    updateSound();
  });
  updateSound();

  const themeKey = 'catpet-theme';
  let theme = stored(themeKey) === 'dark' ? 'dark' : 'light';
  const themeButton = document.querySelector('#theme');
  function updateTheme() {
    const dark = theme === 'dark';
    document.documentElement.dataset.theme = theme;
    setButton(themeButton, dark ? '밝은 화면' : '어두운 화면', dark);
  }

  themeButton.addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    store(themeKey, theme);
    updateTheme();
  });
  updateTheme();

  const fullscreen = document.querySelector('#fullscreen');
  const stage = document.querySelector('#stage');
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      // Fullscreen may be unavailable in an embedded page.
    }
  });
  document.addEventListener('fullscreenchange', () => {
    const active = document.fullscreenElement === stage;
    setButton(fullscreen, active ? '전체 화면 종료' : '전체 화면', active);
  });
  fullscreen.disabled = !document.fullscreenEnabled;

  return { read: () => ({ skin, theme }) };
}
