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
  const nudge = sound.querySelector('.nudge-text');
  function updateSound() {
    const { enabled, needsActivation, chosen } = purr.state();
    const label = needsActivation ? '소리 재개' : enabled ? '소리 끄기' : '소리 켜기';
    setButton(sound, label, enabled && !needsActivation);
    // 소리가 나고 있거나 사용자가 직접 끈 뒤에는 권하지 않는다.
    const suggest = needsActivation || (!enabled && !chosen);
    sound.classList.toggle('nudge', suggest);
    nudge.textContent = suggest ? label : '';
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
  if (purr.state().needsActivation) {
    // 지난번에 소리를 켜 둔 사람은 첫 누름이나 키 입력에서 바로 이어 준다.
    const resume = async (event) => {
      if (sound.contains(event.target)) return;
      for (const type of ['pointerup', 'keydown']) window.removeEventListener(type, resume, true);
      if (!purr.state().needsActivation) return;
      try {
        await purr.enable();
      } catch {
        // 단추의 '소리 재개'로 다시 시도할 수 있다.
      }
      updateSound();
    };
    for (const type of ['pointerup', 'keydown']) window.addEventListener(type, resume, true);
  }

  // 처음 온 사람에게 쓰다듬는 방법을 한 줄로 알려 주고, 처음 쓰다듬으면 거둔다.
  const hint = document.querySelector('#pet-hint');
  const pettedKey = 'catpet-petted';
  let hinting = stored(pettedKey) !== '1';
  if (hinting) {
    const describe = (touch) => {
      hint.textContent = touch ? '고양이 등을 손가락으로 쓸어 보세요' : '고양이 등을 마우스로 쓸어 보세요';
    };
    describe(matchMedia('(pointer: coarse)').matches);
    hint.hidden = false;
    // 터치와 마우스를 함께 쓰는 기기에서는 처음 들어온 입력에 문구를 맞춘다.
    const firstInput = (event) => {
      for (const type of ['pointerdown', 'pointermove']) window.removeEventListener(type, firstInput, true);
      if (hinting) describe(event.pointerType === 'touch');
    };
    for (const type of ['pointerdown', 'pointermove']) window.addEventListener(type, firstInput, true);
  }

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

  return {
    read: () => ({ skin, theme }),
    // 고양이 몸을 실제로 쓰다듬었을 때 부른다.
    petted() {
      if (!hinting) return;
      hinting = false;
      store(pettedKey, '1');
      hint.classList.add('leaving');
      setTimeout(() => { hint.hidden = true; }, 450);
    },
  };
}
