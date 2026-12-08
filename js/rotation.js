// Sıra (rotasyon) mantığı — saf fonksiyonlar; tarayıcıda ve Node testlerinde çalışır.
// Her (görev türü, kıdem) çifti için ayrı bir sıra tutulur. Sıra göstergesi (pointer),
// en son görev verilen kişinin "order" değerini saklar; sıradaki kişi, o kıdemde
// order değeri daha büyük olan ilk müsait kişidir (yoksa başa dönülür).

export function defaultState() {
  return {
    version: 1,
    // En kıdemliden en yeniye doğru sıralı. Görevler listede aşağıdaki kıdemlere verilir.
    seniorities: [
      { id: 'bas', name: 'Başasistan' },
      ...[2, 3, 4, 5].map((n) => ({ id: `k${n}`, name: `${n}. kıdem` })),
    ],
    taskTypes: [
      { id: 'patoloji', name: 'Patoloji yazmak' },
      { id: 'orneklem', name: 'Örneklem yazmak' },
      { id: 'kitap', name: 'Kitap uzatmak' },
    ],
    people: [],
    pointers: {},
  };
}

export const queueKey = (typeId, seniorityId) => `${typeId}|${seniorityId}`;

/** Bir kıdemdeki herkes (müsait olmayanlar dahil), sıra düzeninde. */
export function queueOf(state, seniorityId) {
  return state.people.filter((p) => p.seniorityId === seniorityId).sort((a, b) => a.order - b.order);
}

/** Yerel tarih, "YYYY-MM-DD". */
export function dayKey(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Kişinin verilen gün içine düşen izni (varsa). */
export function leaveOn(person, day = dayKey()) {
  return (person.leaves || []).find((l) => l.from <= day && day <= l.to) || null;
}

/** Kişi o gün görev alabilir mi? (elle izinli değil ve tarihli izinde değil) */
export function isAvailable(person, day = dayKey()) {
  return person.active !== false && !leaveOn(person, day);
}

/** Bitmiş izinleri temizler, kalanları başlangıca göre sıralar. */
export function cleanLeaves(leaves = [], day = dayKey()) {
  return leaves.filter((l) => l.to >= day).sort((a, b) => a.from.localeCompare(b.from));
}

/** Sıradaki müsait kişi. `after` verilirse o göstergeden sonrakini döndürür. */
export function nextPerson(state, typeId, seniorityId, after, day = dayKey()) {
  const q = queueOf(state, seniorityId).filter((p) => isAvailable(p, day));
  if (!q.length) return null;
  const ptr = after === undefined ? state.pointers[queueKey(typeId, seniorityId)] : after;
  if (!ptr) return q[0];
  return q.find((p) => p.order > ptr.order) ?? q[0];
}

const samePtr = (a, b) => !!a && !!b && a.personId === b.personId && a.order === b.order;

/** Görevi sıradaki kişiye verir. Yeni durum ve kayıt döner; girdi değiştirilmez. */
export function assign(state, typeId, seniorityId, { id, by = '', byId = null, note = '', dueDate = null, now = Date.now() } = {}) {
  const type = state.taskTypes.find((t) => t.id === typeId);
  const sen = state.seniorities.find((s) => s.id === seniorityId);
  if (!type || !sen) throw new Error('Görev türü veya kıdem bulunamadı.');
  const person = nextPerson(state, typeId, seniorityId, undefined, dayKey(now));
  if (!person) throw new Error(`${sen.name} için müsait kimse yok.`);
  const key = queueKey(typeId, seniorityId);
  const pointer = { personId: person.id, order: person.order };
  return {
    state: { ...state, pointers: { ...state.pointers, [key]: pointer } },
    assignment: {
      id: id ?? `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      typeId,
      typeName: type.name,
      seniorityId,
      seniorityName: sen.name,
      personId: person.id,
      personName: person.name,
      by,
      byId,
      note,
      dueDate: dueDate || null,
      createdAt: now,
      status: 'aktif',
      skipped: [],
      prevPointer: state.pointers[key] ?? null,
      pointer,
    },
  };
}

/**
 * Görevi iptal eder. Bu sırada daha sonra başka görev verilmediyse sıra göstergesi
 * geri alınır, yani aynı kişi yine sıradaki olur.
 */
export function cancel(state, a) {
  if (a.status === 'iptal') throw new Error('Bu görev zaten iptal edilmiş.');
  const key = queueKey(a.typeId, a.seniorityId);
  const restore = a.status === 'aktif' && samePtr(state.pointers[key], a.pointer);
  let pointers = state.pointers;
  if (restore) {
    pointers = { ...state.pointers };
    if (a.prevPointer) pointers[key] = a.prevPointer;
    else delete pointers[key];
  }
  return { state: { ...state, pointers }, patch: { status: 'iptal' }, restored: restore };
}

/**
 * Görevi alan kişi müsait değilse görevi sıradaki kişiye aktarır.
 * Yalnızca bu sırada verilen en son görev için yapılabilir.
 */
export function passOn(state, a, day = dayKey()) {
  if (a.status !== 'aktif') throw new Error('Yalnızca aktif görevler aktarılabilir.');
  if (a.manual) throw new Error('Elle verilen görev aktarılamaz; iptal edip başka kişiye verebilirsin.');
  const key = queueKey(a.typeId, a.seniorityId);
  if (!samePtr(state.pointers[key], a.pointer)) {
    throw new Error('Bu sırada daha sonra başka görev verilmiş; aktarma yapılamaz. Görevi iptal edip yeniden verebilirsiniz.');
  }
  const next = nextPerson(state, a.typeId, a.seniorityId, a.pointer, day);
  if (!next || next.id === a.personId) throw new Error('Sırada başka müsait kişi yok.');
  const pointer = { personId: next.id, order: next.order };
  return {
    state: { ...state, pointers: { ...state.pointers, [key]: pointer } },
    patch: {
      personId: next.id,
      personName: next.name,
      pointer,
      skipped: [...(a.skipped || []), { personId: a.personId, personName: a.personName }],
    },
    person: next,
  };
}

/** Yeni kişi ekler; kişi kendi kıdeminin sırasının sonuna girer. */
export function addPerson(state, { id, name, seniorityId }) {
  const order = state.people.reduce((m, p) => Math.max(m, p.order), 0) + 1;
  return { ...state, people: [...state.people, { id, name, seniorityId, order, active: true, pinHash: null, photo: null }] };
}

// ---------- Hocalar ----------
/** Hoca: kıdemi yoktur, hiçbir sıraya girmez, tüm yetkilere sahiptir. */
export const isHoca = (p) => p?.role === 'hoca';
/** Ünvanıyla birlikte ad, ör. "Doç. Dr. Ad Soyad". */
export const displayName = (p) => (p ? (p.title ? `${p.title} ${p.name}` : p.name) : '');

/** Hoca ekler. */
export function addHoca(state, { id, name, title = '' }) {
  const order = state.people.reduce((m, p) => Math.max(m, p.order), 0) + 1;
  return { ...state, people: [...state.people, { id, name, title, role: 'hoca', seniorityId: null, order, active: true, pinHash: null, photo: null }] };
}

/**
 * Elle görev: sıraya bakmadan seçilen kişiye verir (hoca yetkisi).
 * Sıra göstergesi değişmez; kişi kendi sırasında yine aynı yerde kalır.
 */
export function assignDirect(state, typeId, personId, { id, by = '', byId = null, note = '', dueDate = null, now = Date.now() } = {}) {
  const type = state.taskTypes.find((t) => t.id === typeId);
  const person = state.people.find((p) => p.id === personId);
  if (!type) throw new Error('Görev türü bulunamadı.');
  if (!person) throw new Error('Kişi bulunamadı.');
  if (isHoca(person)) throw new Error('Hocaya görev verilemez.');
  const sen = state.seniorities.find((s) => s.id === person.seniorityId);
  return {
    state,
    assignment: {
      id: id ?? `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      typeId,
      typeName: type.name,
      seniorityId: person.seniorityId,
      seniorityName: sen?.name ?? '—',
      personId: person.id,
      personName: person.name,
      by,
      byId,
      note,
      dueDate: dueDate || null,
      createdAt: now,
      status: 'aktif',
      skipped: [],
      manual: true,
      prevPointer: null,
      pointer: null,
    },
  };
}

/** Kişiyi kendi kıdem sırasında bir yukarı (-1) veya aşağı (+1) taşır. */
export function movePerson(state, personId, dir) {
  const p = state.people.find((x) => x.id === personId);
  if (!p) return state;
  const q = queueOf(state, p.seniorityId);
  const i = q.findIndex((x) => x.id === personId);
  const other = q[i + dir];
  if (!other) return state;
  return {
    ...state,
    people: state.people.map((x) =>
      x.id === p.id ? { ...x, order: other.order } : x.id === other.id ? { ...x, order: p.order } : x,
    ),
  };
}

/** Kişinin kıdemini değiştirir; yeni kıdem sırasının sonuna girer. */
export function changeSeniority(state, personId, seniorityId) {
  const order = state.people.reduce((m, p) => Math.max(m, p.order), 0) + 1;
  return { ...state, people: state.people.map((p) => (p.id === personId && p.seniorityId !== seniorityId ? { ...p, seniorityId, order } : p)) };
}

/** Bir kişinin görev verebileceği kıdemler: kendi kıdeminin altındakiler. Kişi ekipte değilse hepsi. */
export function allowedSeniorities(state, giverId) {
  const giver = giverId && state.people.find((p) => p.id === giverId);
  if (!giver || isHoca(giver)) return state.seniorities.map((s) => s.id);
  const idx = state.seniorities.findIndex((s) => s.id === giver.seniorityId);
  return state.seniorities.slice(idx + 1).map((s) => s.id);
}

/**
 * Yeni dönem: herkes bir üst kıdeme geçer (listede bir yukarı).
 * Listenin en üstündekiler (ör. başasistan) ekipten çıkar; tüm sıralar baştan başlar.
 */
export function promoteAll(state) {
  const ids = state.seniorities.map((s) => s.id);
  const people = state.people
    .map((p) => (isHoca(p) ? p : { ...p, seniorityId: ids[ids.indexOf(p.seniorityId) - 1] }))
    .filter((p) => isHoca(p) || p.seniorityId);
  return { ...state, people, pointers: {} };
}

// ---------- Ayın elemanı ----------
/** Bir zaman damgasının ay anahtarı (yerel saat), ör. "2026-11". */
export function monthKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Tamamlanan görev sayacını artırır/azaltır (sıfırın altına inmez). */
export function bumpStat(state, month, personId, delta) {
  const stats = { ...(state.stats || {}) };
  const m = { ...(stats[month] || {}) };
  const v = Math.max(0, (m[personId] || 0) + delta);
  if (v) m[personId] = v;
  else delete m[personId];
  stats[month] = m;
  return { ...state, stats };
}

/** Bir ayın sıralaması: [{ personId, count }] çoktan aza; eşitlikte isim sırası. */
export function ranking(state, month) {
  const m = (state.stats || {})[month] || {};
  const name = (id) => state.people.find((p) => p.id === id)?.name ?? '';
  return Object.entries(m)
    .filter(([, c]) => c > 0)
    .map(([personId, count]) => ({ personId, count }))
    .sort((a, b) => b.count - a.count || name(a.personId).localeCompare(name(b.personId), 'tr'));
}

/** Ayın elemanı (eşitlikte birden fazla kişi olabilir). */
export function winners(state, month) {
  const r = ranking(state, month);
  return r.length ? r.filter((x) => x.count === r[0].count) : [];
}

/** Bir önceki ayın anahtarı. */
export function prevMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

// ---------- Emoji tepkileri ----------
/** İzin verilen tepkiler. Yazı girilemez; yalnızca bu listeden seçilir. */
export const REACTIONS = ['👍', '🙏', '✅', '💪', '👏', '🔥', '❤️', '😂', '😅', '🤔'];

/**
 * Kişinin tepkisini ayarlar/kaldırır. Her kişinin bir görevde tek tepkisi olur;
 * aynı emojiyi tekrar seçmek tepkiyi kaldırır. Listede olmayan değer reddedilir.
 */
export function setReaction(reactions, personId, emoji) {
  if (!REACTIONS.includes(emoji)) throw new Error('Yalnızca listedeki emojiler kullanılabilir.');
  const next = { ...(reactions || {}) };
  if (next[personId] === emoji) delete next[personId];
  else next[personId] = emoji;
  return next;
}

/** Tepkileri emojiye göre gruplar: [{ emoji, ids: [...] }] (listedeki sırayla). */
export function groupReactions(reactions) {
  const out = [];
  for (const e of REACTIONS) {
    const ids = Object.entries(reactions || {}).filter(([, v]) => v === e).map(([k]) => k);
    if (ids.length) out.push({ emoji: e, ids });
  }
  return out;
}

// ---------- Tekrarlayan görevler ----------
/** "YYYY-MM-DD" tarihine ay ekler; ay sonu taşmalarını son güne sabitler (31 Oca + 1 ay = 28/29 Şub). */
export function addMonths(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(y, m - 1 + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d, last));
  return dayKey(target.getTime());
}
export function addDaysTo(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n).getTime());
}
const isWeekend = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  return wd === 0 || wd === 6;
};
/** Hafta sonu atlanacaksa bir sonraki iş gününe kaydırır. */
export function skipWeekend(day) {
  let d = day;
  while (isWeekend(d)) d = addDaysTo(d, 1);
  return d;
}
/** Bir sonraki tekrar tarihi (gün / hafta / ay). */
export function nextOccurrence(r, day = r.nextDate) {
  let next;
  if (r.unit === 'day') next = addDaysTo(day, r.every);
  else if (r.unit === 'week') next = addDaysTo(day, 7 * r.every);
  else next = addMonths(day, r.every);
  return r.skipWeekends ? skipWeekend(next) : next;
}
/** Görevin verileceği gün = tarih − kaç gün önce. */
export const issueDay = (r) => addDaysTo(r.nextDate, -(r.leadDays || 0));

/**
 * n. tekrarın hangi görev olacağı. altEvery verilmişse her altEvery. tekrar "farklı" görevdir
 * (ör. her ay internetten uzatma, her 3. ay kütüphanede yüz yüze).
 */
export function occurrenceKind(r, n = (r.seq || 0) + 1) {
  const alt = r.altEvery > 1 && n % r.altEvery === 0;
  return alt
    ? { alt: true, typeId: r.altTypeId || r.typeId, note: r.altNote || r.note || '' }
    : { alt: false, typeId: r.typeId, note: r.note || '' };
}

export const isWeekendDay = (day) => isWeekend(day);

/** Bugün verilmesi gereken tekrarlayan görevler. Hafta sonu hariç olanlar cumartesi/pazar verilmez. */
export function dueRecurring(state, today = dayKey()) {
  return (state.recurring || []).filter((r) => r.active !== false && issueDay(r) <= today && !(r.skipWeekends && isWeekend(today)));
}

/**
 * Bir tekrarlayan görevi çalıştırır: sıradakine görevi verir, sonraki tarihi ileri alır.
 * Uzun süre açılmadıysa kaçırılan tekrarlar için yalnızca bir görev verilir.
 */
export function runRecurring(state, recurringId, { id, now = Date.now(), today = dayKey(now) } = {}) {
  const r = (state.recurring || []).find((x) => x.id === recurringId);
  if (!r || r.active === false || issueDay(r) > today) return null; // başka biri zaten verdi
  if (r.skipWeekends && isWeekend(today)) return null; // hafta sonu görev verilmez
  // Kaçırılan tekrarları atla; verilen görev en son kaçırılan tekrara göre belirlenir.
  let seq = (r.seq || 0) + 1;
  let next = nextOccurrence(r);
  while (issueDay({ ...r, nextDate: next }) <= today) {
    next = nextOccurrence(r, next);
    seq += 1;
  }
  const kind = occurrenceKind(r, seq);
  const out = assign(state, kind.typeId, r.seniorityId, {
    id, now, by: '🔁 Otomatik', byId: null, note: kind.note,
    dueDate: (() => { const d = r.nextDate < today ? today : r.nextDate; return r.skipWeekends ? skipWeekend(d) : d; })(),
  });
  const recurring = out.state.recurring.map((x) => (x.id === r.id ? { ...x, nextDate: next, lastRun: today, seq } : x));
  return { state: { ...out.state, recurring }, assignment: { ...out.assignment, recurringId: r.id, recurringSeq: seq } };
}

// ---------- Duyuru panosu ----------
export const MAX_ANNOUNCEMENTS = 20;
export const MAX_ANNOUNCEMENT_LEN = 500;

/** Yeni duyuru ekler (en yeni başta); en fazla MAX_ANNOUNCEMENTS tutulur. */
export function addAnnouncement(state, { id, text, by, byId, now = Date.now() }) {
  const t = String(text || '').trim();
  if (!t) throw new Error('Duyuru boş olamaz.');
  if (t.length > MAX_ANNOUNCEMENT_LEN) throw new Error(`Duyuru en fazla ${MAX_ANNOUNCEMENT_LEN} karakter olabilir.`);
  const a = { id, text: t, by, byId, createdAt: now, readBy: { [byId]: now }, reactions: {} };
  return { ...state, announcements: [a, ...(state.announcements || [])].slice(0, MAX_ANNOUNCEMENTS) };
}

export function removeAnnouncement(state, id) {
  return { ...state, announcements: (state.announcements || []).filter((a) => a.id !== id) };
}

/** Okunmamış duyuruları okundu işaretler. Değişiklik yoksa null döner (gereksiz yazma olmasın). */
export function markAnnouncementsRead(state, personId, now = Date.now()) {
  let changed = false;
  const announcements = (state.announcements || []).map((a) => {
    if (a.readBy?.[personId]) return a;
    changed = true;
    return { ...a, readBy: { ...(a.readBy || {}), [personId]: now } };
  });
  return changed ? { ...state, announcements } : null;
}

export function reactAnnouncement(state, id, personId, emoji) {
  return { ...state, announcements: (state.announcements || []).map((a) => (a.id === id ? { ...a, reactions: setReaction(a.reactions, personId, emoji) } : a)) };
}

export const unreadCount = (state, personId) => (state.announcements || []).filter((a) => !a.readBy?.[personId]).length;

// ---------- Profil ----------
/** Kişinin ayın elemanı olduğu aylar (en yeni başta). */
export function trophies(state, personId) {
  return Object.keys(state.stats || {}).filter((m) => winners(state, m).some((w) => w.personId === personId)).sort().reverse();
}
