let db = null;
let allItems = [];
let currentFiltered = [];
let visibleCount = 20;
const PAGE_SIZE = 20;

const dbFile = document.getElementById('dbFile');
const emptyState = document.getElementById('emptyState');
const app = document.getElementById('app');
const cards = document.getElementById('cards');
const search = document.getElementById('search');
const searchButton = document.getElementById('searchButton');
const oblastFilter = document.getElementById('oblastFilter');
const visitorFilter = document.getElementById('visitorFilter');
const typeFilter = document.getElementById('typeFilter');
const dateFromFilter = document.getElementById('dateFromFilter');
const dateToFilter = document.getElementById('dateToFilter');
const resetFilters = document.getElementById('resetFilters');
const totalCards = document.getElementById('totalCards');
const totalVisits = document.getElementById('totalVisits');
const shownCards = document.getElementById('shownCards');
const loadMore = document.getElementById('loadMore');
const photoModal = document.getElementById('photoModal');
const modalImage = document.getElementById('modalImage');
const closeModal = document.getElementById('closeModal');


const TYPE_LABELS = {
  'Вшанування загиблого': 'Поховання',
  'Роковини': 'Вшанування загиблого'
};

const VISITOR_LABELS = {
  '13 дшб': '13 одшб'
};

function displayType(value) {
  const key = String(value || '').trim();
  return TYPE_LABELS[key] || key;
}

function displayVisitor(value) {
  const parts = String(value || '').split(',').map(v => v.trim()).filter(Boolean);
  return parts.map(v => VISITOR_LABELS[v] || v).join(', ');
}

function splitDisplayVisitors(value) {
  return String(value || '').split(',').map(v => displayVisitor(v).trim()).filter(Boolean);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function imageSrc(photo) {
  if (!photo || !photo.data) return '';
  if (photo._src) return photo._src;
  const mime = photo.mime_type || 'image/jpeg';
  photo._src = `data:${mime};base64,${bytesToBase64(photo.data)}`;
  return photo._src;
}

function queryRows(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function loadItems() {
  const people = queryRows(`
    SELECT id, pib, created_at
    FROM people
    ORDER BY created_at DESC, pib ASC
  `);

  const result = [];
  for (const person of people) {
    const visits = queryRows(`
      SELECT id, person_id, visit_date, visitor, oblast, description, awards,
             visit_type, family_visit_count, created_at
      FROM visits
      WHERE person_id = ?
      ORDER BY created_at ASC, id ASC
    `, [person.id]);

    // Для швидкості на старті НЕ вантажимо всі фото.
    // Беремо тільки кількість фото і перше фото для обкладинки картки.
    const photoCountRow = queryRows(`
      SELECT COUNT(*) AS c
      FROM person_photos
      WHERE person_id = ?
    `, [person.id])[0];

    const firstPhotos = queryRows(`
      SELECT id, person_id, filename, mime_type, data
      FROM person_photos
      WHERE person_id = ?
      ORDER BY id ASC
      LIMIT 1
    `, [person.id]);

    result.push({
      person,
      visits,
      photos: firstPhotos,
      photoCount: Number(photoCountRow?.c || 0)
    });
  }
  allItems = result;
  fillFilters();
  render(true);
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uk'));
}

function fillSelect(select, values, firstText) {
  const current = select.value;
  select.innerHTML = `<option value="">${firstText}</option>`;
  for (const value of values) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  }
  select.value = values.includes(current) ? current : '';
}

function fillFilters() {
  const oblasts = [];
  const visitors = [];
  const types = [];
  for (const item of allItems) {
    for (const visit of item.visits) {
      oblasts.push(visit.oblast);
      types.push(displayType(visit.visit_type));
      splitDisplayVisitors(visit.visitor).forEach(v => visitors.push(v));
    }
  }
  fillSelect(oblastFilter, uniqueSorted(oblasts), 'Усі області');
  fillSelect(visitorFilter, uniqueSorted(visitors), 'Усі підрозділи');
  fillSelect(typeFilter, uniqueSorted(types), 'Усі типи');
}

function parseVisitDate(value) {
  const text = String(value || '').trim();
  let m = text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return text;
  m = text.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return '';
}

function itemMatches(item) {
  const q = search.value.trim().toLowerCase();
  const oblast = oblastFilter.value;
  const visitor = visitorFilter.value;
  const type = typeFilter.value;
  const dateFrom = dateFromFilter.value;
  const dateTo = dateToFilter.value;

  const matchedVisits = item.visits.filter(visit => {
    if (oblast && visit.oblast !== oblast) return false;
    if (type && displayType(visit.visit_type) !== type) return false;
    if (visitor) {
      const list = splitDisplayVisitors(visit.visitor);
      if (!list.includes(visitor)) return false;
    }
    if (dateFrom || dateTo) {
      const visitDate = parseVisitDate(visit.visit_date);
      if (!visitDate) return false;
      if (dateFrom && visitDate < dateFrom) return false;
      if (dateTo && visitDate > dateTo) return false;
    }
    if (q) {
      const hay = [
        item.person.pib,
        visit.visit_date,
        displayVisitor(visit.visitor),
        visit.oblast,
        visit.description,
        visit.awards,
        displayType(visit.visit_type),
        visit.family_visit_count
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return matchedVisits.length ? { ...item, visits: matchedVisits } : null;
}

function render(resetVisible = false) {
  if (resetVisible) visibleCount = PAGE_SIZE;

  const filtered = allItems.map(itemMatches).filter(Boolean);
  currentFiltered = filtered;

  const visitCount = filtered.reduce((sum, item) => sum + item.visits.reduce((s, v) => {
    return s + (v.visit_type === 'Відвідування родин' ? Math.max(1, Number(v.family_visit_count || 1)) : 1);
  }, 0), 0);

  const visibleItems = filtered.slice(0, visibleCount);

  totalCards.textContent = `Карток: ${filtered.length}`;
  totalVisits.textContent = `Відвідувань: ${visitCount}`;
  shownCards.textContent = filtered.length
    ? `Показано: ${visibleItems.length} з ${filtered.length}`
    : 'Показано: 0';

  cards.innerHTML = visibleItems.map(item => {
    const firstPhoto = item.photos[0];
    const src = imageSrc(firstPhoto);
    const photoHtml = src
      ? `<img class="photo" src="${src}" data-full="${src}" alt="Фото" />`
      : `<div class="noPhoto">Немає фото</div>`;

    const visitsHtml = item.visits.map(visit => {
      const awards = String(visit.awards || '').split(',').map(v => v.trim()).filter(Boolean);
      const badges = awards.map(a => `<span class="badge">${escapeHtml(a)}</span>`).join('');
      return `
        <div class="visit">
          <div class="visitTop">
            <span>${escapeHtml(visit.visit_date)}</span>
            <span>${escapeHtml(visit.oblast)}</span>
          </div>
          <div class="meta">${escapeHtml(displayVisitor(visit.visitor))} · ${escapeHtml(displayType(visit.visit_type) || '-')}</div>
          <div class="description">${escapeHtml(visit.description || '')}</div>
          ${badges ? `<div class="badges">${badges}</div>` : ''}
        </div>
      `;
    }).join('');

    const count = item.visits.reduce((s, v) => {
      return s + (v.visit_type === 'Відвідування родин' ? Math.max(1, Number(v.family_visit_count || 1)) : 1);
    }, 0);

    const viewPhotosButton = item.photoCount > 0
      ? `<button class="smallButton viewPhotos" data-person-id="${item.person.id}">Переглянути всі фото</button>`
      : '';

    return `
      <article class="card">
        <div class="cardHeader">
          ${photoHtml}
          <div>
            <div class="personName">${escapeHtml(item.person.pib)}</div>
            <div class="meta">Відвідувань: ${count}</div>
            <div class="meta photoMeta">Фото: ${item.photoCount} ${viewPhotosButton}</div>
          </div>
        </div>
        ${visitsHtml}
      </article>
    `;
  }).join('');

  loadMore.classList.toggle('hidden', visibleItems.length >= filtered.length);
}

function loadAllPhotosForPerson(personId) {
  return queryRows(`
    SELECT id, person_id, filename, mime_type, data
    FROM person_photos
    WHERE person_id = ?
    ORDER BY id ASC
  `, [personId]);
}

function openPhotoGallery(personId) {
  const photos = loadAllPhotosForPerson(personId);
  if (!photos.length) return;

  photoModal.classList.remove('singlePhotoMode');
  photoModal.classList.add('galleryMode');
  modalImage.classList.add('hidden');

  let gallery = photoModal.querySelector('.galleryGrid');
  if (!gallery) {
    gallery = document.createElement('div');
    gallery.className = 'galleryGrid';
    photoModal.appendChild(gallery);
  }

  gallery.innerHTML = photos.map(photo => {
    const src = imageSrc(photo);
    return `<img class="galleryPhoto" src="${src}" data-full="${src}" alt="Фото" />`;
  }).join('');

  photoModal.classList.remove('hidden');
}

function openSinglePhoto(src) {
  const gallery = photoModal.querySelector('.galleryGrid');
  if (gallery) gallery.innerHTML = '';
  photoModal.classList.remove('galleryMode');
  photoModal.classList.add('singlePhotoMode');
  modalImage.classList.remove('hidden');
  modalImage.src = src;
  photoModal.classList.remove('hidden');
}

function closePhotoModal() {
  photoModal.classList.add('hidden');
  modalImage.src = '';
  const gallery = photoModal.querySelector('.galleryGrid');
  if (gallery) gallery.innerHTML = '';
}

async function openDatabaseFile(file) {
  const SQL = await initSqlJs({
    locateFile: fileName => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/${fileName}`
  });
  const buffer = await file.arrayBuffer();
  db = new SQL.Database(new Uint8Array(buffer));
  emptyState.classList.add('hidden');
  app.classList.remove('hidden');
  loadItems();
}

dbFile.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    await openDatabaseFile(file);
  } catch (error) {
    alert('Не вдалося відкрити базу. Перевірте, що це правильний .db файл після конвертації.');
    console.error(error);
  }
});

searchButton.addEventListener('click', () => render(true));
search.addEventListener('keydown', event => {
  if (event.key === 'Enter') render(true);
});
[oblastFilter, visitorFilter, typeFilter, dateFromFilter, dateToFilter].forEach(el => {
  el.addEventListener('change', () => render(true));
});

resetFilters.addEventListener('click', () => {
  search.value = '';
  oblastFilter.value = '';
  visitorFilter.value = '';
  typeFilter.value = '';
  dateFromFilter.value = '';
  dateToFilter.value = '';
  render(true);
});

loadMore.addEventListener('click', () => {
  visibleCount += PAGE_SIZE;
  render(false);
});

cards.addEventListener('click', event => {
  const photoButton = event.target.closest('.viewPhotos');
  if (photoButton) {
    openPhotoGallery(Number(photoButton.dataset.personId));
    return;
  }

  const img = event.target.closest('.photo');
  if (!img) return;
  openSinglePhoto(img.dataset.full);
});

photoModal.addEventListener('click', event => {
  const galleryImg = event.target.closest('.galleryPhoto');
  if (galleryImg) {
    openSinglePhoto(galleryImg.dataset.full);
    return;
  }
  if (event.target === photoModal) closePhotoModal();
});

closeModal.addEventListener('click', closePhotoModal);
