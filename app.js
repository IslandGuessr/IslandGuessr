(() => {
  'use strict';

  const E = window.IslandEngine;
  const registry = window.ISLANDS;
  if (!E || !Array.isArray(registry) || !registry.length) return;

  const STORAGE_KEY = 'islandguessr-v2';
  const LEGACY_STORAGE_KEY = 'islandguessr-v1';
  const MAX_GUESSES = E.MAX_GUESSES;

  const $ = id => document.getElementById(id);
  const els = {
    input: $('island-input'),
    suggestions: $('suggestions'),
    guessForm: $('guess-form'),
    guessButton: $('guess-button'),
    guessHistory: $('guess-history'),
    status: $('status'),
    result: $('result'),
    roundMap: $('round-map'),
    chart: document.querySelector('.chart'),
    chartArt: document.querySelector('.chart-art'),
    islandSvg: $('island-svg'),
    islandPath: $('island-path'),
    puzzleLabel: $('puzzle-label'),
    chartDate: $('chart-date'),
    modeLabel: $('mode-label'),
    playTitle: $('play-title'),
    gameDescription: $('game-description'),
    attemptDots: $('attempt-dots'),
    clueCount: $('clue-count'),
    clueList: $('clue-list'),
    practiceButton: $('practice-button'),
    dailyButton: $('daily-button'),
    collectionCount: $('collection-count'),
    countdown: $('countdown'),
    modal: $('modal'),
    modalLabel: $('modal-label'),
    modalContent: $('modal-content'),
    modalClose: $('modal-close'),
    atlasOpen: $('atlas-open'),
    statsOpen: $('stats-open'),
    helpOpen: $('help-open'),
    zoomButton: $('zoom-button')
  };

  // --- Data indexing ---

  const islands = registry.filter(i => i.name);
  const byId = new Map(islands.map(i => [i.id, i]));
  const allById = new Map(registry.map(i => [i.id, i]));

  const region = island => (island.atoll === 'MLE' ? 'Malé' : island.atoll);
  const formatSpan = island => (island.span < 1 ? `${Math.round(island.span * 1000)} m` : `${island.span.toFixed(1)} km`);

  // Position distinguishes same-name islands within the same region.
  const namesakeGroups = new Map();
  for (const island of islands) {
    const key = `${island.atoll}|${E.normalize(island.name)}`;
    let group = namesakeGroups.get(key);
    if (!group) {
      group = [];
      namesakeGroups.set(key, group);
    }
    group.push(island);
  }
  for (const group of namesakeGroups.values()) {
    if (group.length < 2) continue;
    group
      .sort((a, b) => b.lat - a.lat)
      .forEach((island, idx) => {
        island.position = idx === 0 ? 'northern' : idx === group.length - 1 ? 'southern' : 'middle';
      });
  }

  const place = island => region(island) + (island.position ? ` · ${island.position}` : '');

  const searchIndex = new Map(
    registry.map(island => [
      island.id,
      [island.name, ...island.aliases, `${region(island)} ${island.name}`, `${island.name} ${region(island)}`]
        .map(E.normalize)
        .filter(Boolean)
    ])
  );

  // Pre-sorted and pre-indexed data for the island guide.
  const sortedRegistry = [...registry].sort(
    (a, b) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name)
  );
  const guideMetaIndex = new Map(
    registry.map(island => [island.id, E.normalize(`${island.category} ${island.atoll} ${region(island)}`)])
  );
  const categories = [...new Set(registry.map(i => i.category))].filter(Boolean).sort();

  // --- HTML & formatting helpers ---

  const HTML_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPE[ch]);

  const icon = (name, angle = 0) =>
    `<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#ui-${name}" transform="rotate(${angle} 12 12)"/></svg>`;

  const thaana = island => (island.dv ? `<bdi lang="dv" dir="rtl">${esc(island.dv)}</bdi>` : '');

  const svgFor = (island, cls = '') =>
    `<svg class="${cls}" viewBox="0 0 600 420" aria-hidden="true"><path d="${island.path}"/></svg>`;

  const fmtDate = day =>
    new Date(day * E.DAY)
      .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
      .toUpperCase();

  function renderFacts(island) {
    const classification = [island.category, island.usage].filter(Boolean).map(esc).join(' · ');
    return `<section class="island-facts">
      <p class="eyebrow">ISLAND FACTS</p>
      <p>${esc(island.fact)}</p>
      <div class="measurements">
        <div><strong>${esc(island.size)}</strong>Mapped area</div>
        <div><strong>${island.rank} of ${island.total}</strong>Size rank in ${esc(region(island))}</div>
      </div>
      <p class="classification">${classification}</p>
    </section>`;
  }

  function setStatus(text, isError = false) {
    els.status.textContent = text;
    els.status.classList.toggle('error', isError);
  }

  // --- State & storage ---

  let storageAvailable = true;
  let records = {};
  let mode = 'daily';
  let today = E.dayNumber();
  let selected = null;
  let matches = [];
  let active = -1;
  let practiceCount = 0;
  let target = null;
  let state = null;
  let roundMap = null;
  let guideMap = null;

  function parseRecords(raw) {
    const parsed = JSON.parse(raw || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const clean = {};
    for (const [dayKey, record] of Object.entries(parsed)) {
      const day = Number(dayKey);
      if (
        !Number.isInteger(day) ||
        !record ||
        !Array.isArray(record.guesses) ||
        record.guesses.length > MAX_GUESSES ||
        record.guesses.some(id => !byId.has(id)) ||
        new Set(record.guesses).size !== record.guesses.length
      ) {
        continue;
      }
      const answerId = islands[E.dailyIndex(day, islands.length)].id;
      const won = record.guesses.includes(answerId);
      clean[day] = {
        guesses: record.guesses,
        won,
        finished: won || record.guesses.length === MAX_GUESSES
      };
    }
    return clean;
  }

  function loadStorage() {
    try {
      records = parseRecords(localStorage.getItem(STORAGE_KEY));
    } catch {
      storageAvailable = false;
      records = {};
    }

    // Carry over completed days from the original 29-island schedule.
    try {
      const previous = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || '{}');
      if (previous && typeof previous === 'object' && !Array.isArray(previous)) {
        for (const [dayKey, r] of Object.entries(previous)) {
          const day = Number(dayKey);
          if (
            Number.isInteger(day) &&
            day < today &&
            !records[day] &&
            r?.finished &&
            Array.isArray(r.guesses) &&
            r.guesses.length >= 1 &&
            r.guesses.length <= MAX_GUESSES
          ) {
            records[day] = r;
          }
        }
      }
    } catch {
      // Ignore inaccessible or malformed legacy storage.
    }
  }

  function persist() {
    if (mode !== 'daily') return;
    records[today] = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch {
      storageAvailable = false;
    }
  }

  // --- Round lifecycle ---

  function startDaily() {
    mode = 'daily';
    today = E.dayNumber();
    target = islands[E.dailyIndex(today, islands.length)];
    state = records[today] || { guesses: [], finished: false, won: false };
    resetView();
  }

  function resetView() {
    els.input.value = '';
    selected = null;
    closeSuggestions();
    els.islandPath.setAttribute('d', target.path);
    els.islandPath.style.fill = '';
    render();
  }

  // --- Search & autocomplete ---

  function closeSuggestions() {
    els.suggestions.hidden = true;
    els.input.setAttribute('aria-expanded', 'false');
    els.input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function search() {
    selected = null;
    active = -1;
    const term = E.normalize(els.input.value);

    matches = islands
      .filter(i => !state.guesses.includes(i.id) && searchIndex.get(i.id).some(t => t.includes(term)))
      .sort((a, b) =>
        Number(searchIndex.get(b.id).includes(term)) - Number(searchIndex.get(a.id).includes(term)) ||
        a.name.localeCompare(b.name)
      )
      .slice(0, 9);

    const frag = document.createDocumentFragment();
    if (matches.length) {
      matches.forEach((island, idx) => {
        const li = document.createElement('li');
        li.id = `option-${idx}`;
        li.dataset.index = String(idx);
        li.role = 'option';
        li.setAttribute('aria-selected', 'false');

        const name = document.createElement('span');
        name.textContent = island.name;
        if (island.dv) name.insertAdjacentHTML('beforeend', thaana(island));

        const atoll = document.createElement('small');
        atoll.textContent = place(island);

        li.append(name, atoll);
        frag.append(li);
      });
    } else {
      const li = document.createElement('li');
      li.textContent = 'No match in this collection. Try another name.';
      li.style.cursor = 'default';
      frag.append(li);
    }

    els.suggestions.replaceChildren(frag);
    els.suggestions.hidden = false;
    els.input.setAttribute('aria-expanded', 'true');
  }

  function choose(idx) {
    const island = matches[idx];
    if (!island) return;
    selected = island;
    els.input.value = island.name;
    closeSuggestions();
    els.input.focus();
    setStatus(`${island.name} · ${place(island)} selected.`);
  }

  els.suggestions.addEventListener('pointerdown', event => {
    if (event.target.closest('li[data-index]')) event.preventDefault();
  });

  els.suggestions.addEventListener('click', event => {
    const li = event.target.closest('li[data-index]');
    if (li) choose(Number(li.dataset.index));
  });

  els.input.addEventListener('input', search);
  els.input.addEventListener('focus', () => {
    if (!state.finished) search();
  });

  els.input.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeSuggestions();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (els.suggestions.hidden) search();
      if (!matches.length) return;
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      [...els.suggestions.children].forEach((li, idx) => {
        li.classList.toggle('active', idx === active);
        li.setAttribute('aria-selected', String(idx === active));
      });
      els.input.setAttribute('aria-activedescendant', `option-${active}`);
      els.suggestions.children[active].scrollIntoView({ block: 'nearest' });
    }
    if (event.key === 'Enter' && !els.suggestions.hidden && active >= 0) {
      event.preventDefault();
      choose(active);
    }
  });

  document.addEventListener('click', event => {
    if (!els.guessForm.contains(event.target)) closeSuggestions();
  });

  document.addEventListener('keydown', event => {
    if (event.key === '/' && !els.modal.open && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      event.preventDefault();
      els.input.focus();
    }
  });

  els.guessForm.addEventListener('submit', event => {
    event.preventDefault();
    rollover();
    if (state.finished) return;

    const term = E.normalize(els.input.value);
    const exact = term ? islands.filter(i => searchIndex.get(i.id).includes(term)) : [];

    if (!selected && exact.length > 1) {
      search();
      setStatus('Several islands match. Choose the right island from the list.', true);
      return;
    }

    const island = selected || exact[0];
    if (!island) {
      setStatus('Select an island from the list before guessing.', true);
      els.input.focus();
      return;
    }

    if (state.guesses.includes(island.id)) {
      setStatus('You already guessed that island. Try another one.', true);
      return;
    }

    state.guesses.push(island.id);
    state.won = island.id === target.id;
    state.finished = state.won || state.guesses.length === MAX_GUESSES;

    persist();
    els.input.value = '';
    selected = null;
    closeSuggestions();
    render(true);

    if (state.finished) {
      els.result.setAttribute('tabindex', '-1');
      els.result.focus({ preventScroll: true });
      els.chart.scrollIntoView({ block: 'nearest' });
    }
  });

  // --- Rendering ---

  function render(animate = false) {
    roundMap?.destroy();
    roundMap = null;

    els.roundMap.hidden = !state.finished;
    els.chartArt.hidden = state.finished;

    if (state.finished && typeof window.mountIslandMap === 'function') {
      roundMap = window.mountIslandMap(els.roundMap, {
        answer: target,
        guesses: state.guesses.map(id => byId.get(id)),
        animate,
        region
      });
    }

    const used = state.guesses.length;
    const isPractice = mode === 'practice';

    els.puzzleLabel.textContent = isPractice
      ? `PRACTICE ${String(practiceCount).padStart(2, '0')}`
      : `DAILY ISLAND · #${Math.max(1, today - E.EPOCH_DAY + 1)}`;
    els.chartDate.textContent = isPractice ? 'UNRANKED' : fmtDate(today);
    els.modeLabel.textContent = state.finished ? 'ROUND COMPLETE' : `${MAX_GUESSES - used} OF ${MAX_GUESSES} GUESSES LEFT`;
    els.playTitle.textContent = state.finished ? (state.won ? 'You got it!' : 'Out of guesses!') : 'Which island is it?';
    els.gameDescription.textContent = state.finished
      ? 'The star marks the answer. Select a guess to see its coastline.'
      : isPractice
        ? 'Practice rounds do not affect your streak.'
        : 'Name this Maldivian island in six guesses.';

    els.attemptDots.innerHTML = Array.from(
      { length: MAX_GUESSES },
      (_, idx) => `<span class="${idx < used ? (state.guesses[idx] === target.id ? 'hit' : 'miss') : ''}"></span>`
    ).join('');
    els.attemptDots.setAttribute('aria-label', `${used} of ${MAX_GUESSES} guesses used`);

    els.input.disabled = state.finished;
    els.guessButton.disabled = state.finished;
    els.guessForm.hidden = state.finished;

    const historyFrag = document.createDocumentFragment();
    state.guesses.forEach((id, idx) => {
      const guess = byId.get(id);
      const correct = id === target.id;
      const nav = E.navigation(guess, target);
      const distanceText = nav.km < 10 ? Math.max(0.1, nav.km).toFixed(1) : Math.round(nav.km);
      const subtitle = correct
        ? 'Matched'
        : guess.atoll === target.atoll
          ? `Same region${guess.position ? ` · ${guess.position}` : ''}`
          : place(guess);

      const row = document.createElement('div');
      row.className = `guess-row${correct ? ' correct' : ''}`;
      row.innerHTML = `<span class="number">${String(idx + 1).padStart(2, '0')}</span>
        <div><strong>${esc(guess.name)}</strong><small>${esc(subtitle)}</small></div>
        <span class="bearing" aria-label="${correct ? 'Correct' : `${Math.max(0.1, nav.km).toFixed(1)} kilometres ${nav.direction} from your guess`}">
          <span class="distance">${correct ? icon('check') : `${icon('north', nav.angle)} ${distanceText} km`}</span>
          <small>${correct ? 'CORRECT' : `GO ${nav.direction}`}</small>
        </span>`;
      historyFrag.append(row);
    });
    els.guessHistory.replaceChildren(historyFrag);

    const unlocked = state.finished ? 3 : Math.min(3, used);
    const letterCount = E.normalize(target.name).replace(/[^a-z]/g, '').length;
    const clues = [
      `Region: ${esc(region(target))}.`,
      `${target.lat < 0 ? 'South' : 'North'} of the equator · About ${formatSpan(target)} across.`,
      `Starts with "${esc(target.name.slice(0, 2))}" (${letterCount} letters).${target.position ? ` Look for the ${target.position} one.` : ''}`
    ];
    const clueIcons = ['map', 'measure', 'letters'];
    const clueLabels = ['Region', 'Location & size', 'First letters'];

    els.clueCount.textContent = `${unlocked} / 3`;
    els.clueList.innerHTML = clues
      .map((text, idx) => {
        const isUnlocked = idx < unlocked;
        const label = isUnlocked ? text : `${clueLabels[idx]} <small>· after ${idx + 1} ${idx ? 'misses' : 'miss'}</small>`;
        return `<div class="clue${isUnlocked ? '' : ' locked'}"><span aria-hidden="true">${icon(isUnlocked ? clueIcons[idx] : 'lock')}</span><span>${label}</span></div>`;
      })
      .join('');

    els.result.hidden = !state.finished;
    if (state.finished) {
      els.islandPath.style.fill = state.won ? '#159b70' : '#ffe39a';
      els.islandSvg.setAttribute('aria-label', `${target.name}, ${place(target)}, island outline`);

      els.result.innerHTML = `<p class="eyebrow">${state.won ? 'CORRECT' : 'THE ANSWER WAS'}</p>
        <div class="name-pair"><h3>${esc(target.name)}</h3>${thaana(target)}</div>
        <p class="result-meta">${esc(place(target))} · ${Math.abs(target.lat).toFixed(3)}°${target.lat < 0 ? 'S' : 'N'}, ${target.lon.toFixed(3)}°E</p>
        ${renderFacts(target)}
        <p><a href="${esc(target.source)}" target="_blank" rel="noopener">View OneMap record ${icon('external')}</a></p>
        <button type="button" class="share-button" id="share-button">Copy ${isPractice ? 'practice' : 'daily'} result ${icon('copy')}</button>`;
      $('share-button').addEventListener('click', shareResult);

      if (storageAvailable || isPractice) {
        if (state.won) {
          const lead = used === 1 ? 'Got it on the first try.' : `Solved in ${used} guesses.`;
          const follow = isPractice ? 'Start another practice round below.' : 'A new island arrives tomorrow.';
          setStatus(`${lead} ${follow}`);
        } else {
          setStatus(`Out of guesses. The island is ${target.name}.`);
        }
      } else {
        setStatus('Progress could not be saved on this device. Keep this page open to retain your result.');
      }
    } else {
      els.islandSvg.setAttribute('aria-label', 'Mystery island outline, north is up');
      setStatus(
        storageAvailable
          ? 'Each miss gives you distance and direction.'
          : 'Storage is unavailable. You can play, but progress will not survive a reload.'
      );
    }

    els.dailyButton.hidden = !isPractice;
    els.collectionCount.textContent = `${registry.length.toLocaleString('en')} islands · ${islands.length.toLocaleString('en')} named`;
  }

  // --- Sharing & practice ---

  async function shareResult() {
    const marks = state.guesses.map(id => (id === target.id ? '🟩' : '🟧')).join('');
    const link = location.protocol === 'file:' ? '' : `${location.origin}${location.pathname}`;
    const text = `IslandGuessr ${mode === 'daily' ? E.dateKey(today) : 'Practice'}\n${state.won ? state.guesses.length : 'X'}/${MAX_GUESSES} ${marks}\nMaldives island game\n${link}`.trim();

    try {
      await navigator.clipboard.writeText(text);
      const btn = $('share-button');
      if (btn) btn.innerHTML = `${icon('check')} Copied to clipboard`;
    } catch {
      openModal(
        'SHARE RESULT',
        '<h2>Share your result</h2><p>Copy the summary below:</p><textarea id="share-text" rows="5" style="width:100%;padding:12px" readonly></textarea>'
      );
      const area = $('share-text');
      area.value = text;
      area.focus();
      area.select();
    }
  }

  els.practiceButton.addEventListener('click', () => {
    const choices = islands.filter(i => i.id !== target.id);
    const bytes = new Uint32Array(1);
    if (globalThis.crypto?.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      bytes[0] = Math.floor(Math.random() * 4294967296);
    }

    target = choices[bytes[0] % choices.length];
    mode = 'practice';
    practiceCount++;
    state = { guesses: [], finished: false, won: false };
    resetView();

    els.playTitle.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center'
    });
  });

  els.dailyButton.addEventListener('click', startDaily);

  // --- Modals ---

  function clearGuideMap() {
    guideMap?.destroy();
    guideMap = null;
  }

  function openModal(label, html) {
    clearGuideMap();
    closeSuggestions();
    els.modalLabel.textContent = label;
    els.modal.setAttribute('aria-label', label);
    els.modalContent.innerHTML = html;
    if (!els.modal.open) els.modal.showModal();
    els.modalContent.scrollTop = 0;
  }

  els.modal.addEventListener('close', clearGuideMap);
  els.modalClose.addEventListener('click', () => els.modal.close());
  els.modal.addEventListener('click', event => {
    if (event.target !== els.modal) return;
    const rect = els.modal.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
      els.modal.close();
    }
  });

  function showMap(focus) {
    openModal(
      'MALDIVES · NORTH UP',
      `<button type="button" id="map-back" class="text-button">${icon('back')}Back to guide</button>
      <div id="guide-map"></div>
      <p class="notice">Select a region, then an island. Drag to pan. At small scales, dots mark islands too small to draw.</p>`
    );
    $('map-back').addEventListener('click', () => (focus ? showDetail(focus) : showGuide()));
    if (typeof window.mountIslandMap === 'function') {
      guideMap = window.mountIslandMap($('guide-map'), { focus, region });
    }
  }

  function showGuide() {
    const options = categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    openModal(
      'ISLAND GUIDE',
      `<h2>Island guide</h2>
      <button type="button" class="text-button see-map">${icon('map')}Explore the Maldives</button>
      <p class="modal-intro">${registry.length} OneMap records, including ${registry.length - islands.length} without names. This guide includes today's answer.</p>
      <label for="atlas-input" class="eyebrow">SEARCH BY NAME, REGION OR CATEGORY</label>
      <input dir="auto" class="atlas-search" id="atlas-input" placeholder="Try Baa, Dhigurah, or Malé...">
      <select id="guide-filter" aria-label="Filter islands">
        <option value="">All records</option>
        <option value="unnamed">Name unlisted</option>
        ${options}
      </select>
      <span id="match-count"></span>
      <div class="atlas-grid" id="atlas-grid"></div>
      <p id="atlas-empty" hidden>No islands match that search. Try a different name or atoll.</p>`
    );

    const grid = $('atlas-grid');
    const searchInput = $('atlas-input');
    const filterSelect = $('guide-filter');
    const matchCount = $('match-count');
    const emptyState = $('atlas-empty');

    els.modalContent.querySelector('.see-map').addEventListener('click', () => showMap());

    // Single delegated listener handles all 1,560 island cards in O(1).
    grid.addEventListener('click', event => {
      const card = event.target.closest('button[data-id]');
      if (!card) return;
      const island = allById.get(card.dataset.id);
      if (island) showDetail(island);
    });

    function renderGuide() {
      const term = E.normalize(searchInput.value);
      const group = filterSelect.value;

      const items = sortedRegistry.filter(island => {
        if (group === 'unnamed' && island.name) return false;
        if (group && group !== 'unnamed' && island.category !== group) return false;
        if (!term) return true;
        return searchIndex.get(island.id).some(t => t.includes(term)) || guideMetaIndex.get(island.id).includes(term);
      });

      matchCount.textContent = `${items.length} records`;
      emptyState.hidden = items.length > 0;
      grid.innerHTML = items
        .map(
          i =>
            `<button type="button" class="island-card" data-id="${esc(i.id)}">${svgFor(i)}<strong>${esc(i.name || 'Name unlisted')}</strong>${thaana(i)}<small>${esc(place(i))}${i.name ? '' : ` · ${esc(i.size)}`}</small></button>`
        )
        .join('');
    }

    filterSelect.addEventListener('change', renderGuide);
    searchInput.addEventListener('input', renderGuide);
    renderGuide();
  }

  function showDetail(island) {
    openModal(
      'ISLAND DETAILS',
      `<div class="atlas-detail">
        <button type="button" id="atlas-back" class="text-button">${icon('back')}All islands</button>
        <div class="name-pair"><h2>${esc(island.name || 'Name unlisted')}</h2>${thaana(island)}</div>
        ${svgFor(island)}
        <button type="button" class="text-button see-map">${icon('map')}Find on map</button>
        <div class="detail-facts">
          <span><strong>${esc(place(island))}</strong><br>Region</span>
          <span><strong>~${formatSpan(island)}</strong><br>Approximate span</span>
        </div>
        ${renderFacts(island)}
        <p>${Math.abs(island.lat).toFixed(3)}°${island.lat < 0 ? 'S' : 'N'} · ${island.lon.toFixed(3)}°E · North up</p>
        <p><a href="${esc(island.source)}" target="_blank" rel="noopener">OneMap record ${icon('external')}</a></p>
        <p class="notice">Simplified OneMap outline. Geometry is approximate and coastlines change over time.</p>
      </div>`
    );

    $('atlas-back').addEventListener('click', showGuide);
    els.modalContent.querySelector('.see-map').addEventListener('click', () => showMap(island));
  }

  els.helpOpen.addEventListener('click', () => {
    openModal(
      'HOW TO PLAY',
      `<h2>How to play</h2>
      <ol>
        <li>Study the silhouette. <strong>North is always up.</strong> Every island is scaled to fit the frame, so size alone will not give it away.</li>
        <li>Type an island name and choose it from the list. You can guess any of the ${islands.length} named islands.</li>
        <li>Each miss shows the distance and direction <strong>from your guess to the answer</strong>. A same-region note helps narrow down the location.</li>
        <li>The first three misses unlock a region clue, location and size, then the starting letters of the name.</li>
        <li>After the round, numbered pins show your misses in order and the star marks the answer. Select a pin to zoom in, or switch to Maldives for the full chain.</li>
      </ol>
      <p>Everyone gets the same daily island, resetting at <strong>midnight Maldives time (UTC+5)</strong>. Practice rounds do not affect daily stats.</p>
      <p class="notice">OneMap outlines are simplified. Unnamed records appear only in the guide. For duplicate names, use region and relative position. Distances are approximate and measured between island centers. Progress is saved in this browser. The guide lists every island, including today's answer.</p>`
    );
  });

  els.statsOpen.addEventListener('click', () => {
    const stats = E.summarize(records, E.dayNumber());
    const max = Math.max(1, ...stats.distribution);
    const bars = stats.distribution
      .map((count, idx) => `<div class="distribution">${idx + 1}<span style="width:${Math.max(5, (count / max) * 85)}%">${count}</span></div>`)
      .join('');

    openModal(
      'STATISTICS',
      `<h2>Your stats</h2>
      <div class="stat-grid">
        <div><strong>${stats.played}</strong><span>Played</span></div>
        <div><strong>${stats.rate}%</strong><span>Win rate</span></div>
        <div><strong>${stats.current}</strong><span>Current streak</span></div>
        <div><strong>${stats.best}</strong><span>Best streak</span></div>
      </div>
      <h3>Guess distribution</h3>
      ${bars}
      <p class="notice">Daily rounds only. Missing a day breaks a streak, and unfinished rounds do not count as played. Saved in this browser; clearing site data resets your stats.${storageAvailable ? '' : ' Storage is currently unavailable.'}</p>`
    );
  });

  els.atlasOpen.addEventListener('click', showGuide);

  els.zoomButton.addEventListener('click', () => {
    openModal(
      'ISLAND OUTLINE · NORTH UP',
      `<h2>${state.finished ? esc(target.name) : 'Enlarged outline'}</h2>
      <div class="expanded-chart">${svgFor(target)}</div>
      <p class="modal-intro">North is up. Outline is scaled to fit.</p>`
    );
  });

  // --- Daily rollover & cross-tab sync ---

  function rollover() {
    const newDay = E.dayNumber();
    if (newDay !== today) {
      if (mode === 'daily') {
        startDaily();
        setStatus('A new daily island is ready.');
      } else {
        today = newDay;
      }
    }
  }

  function tick() {
    rollover();
    const remainingMs = E.DAY - ((Date.now() + E.OFFSET) % E.DAY);
    const totalSeconds = Math.floor(remainingMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor(totalSeconds / 60) % 60;
    const seconds = totalSeconds % 60;
    els.countdown.textContent = [hours, minutes, seconds].map(v => String(v).padStart(2, '0')).join(':');
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });

  window.addEventListener('storage', event => {
    if (event.key !== STORAGE_KEY || mode !== 'daily') return;
    try {
      records = parseRecords(event.newValue);
      startDaily();
    } catch {
      // Ignore malformed cross-tab updates.
    }
  });

  loadStorage();
  startDaily();
  tick();
  setInterval(tick, 1000);
})();
