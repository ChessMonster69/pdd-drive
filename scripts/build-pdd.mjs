// Собирает банк вопросов ПДД (категория A,B), знаки и разметку из датасета
// etspring/pdd_russia (клонируется в .cache/pdd_russia) в public/pdd.
//   git clone --depth 1 https://github.com/etspring/pdd_russia .cache/pdd_russia
//   npm run build-pdd
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, '.cache', 'pdd_russia');
const out = path.join(root, 'public', 'pdd');

if (!fs.existsSync(src)) {
  console.error('Нет датасета. Выполните:\n  git clone --depth 1 https://github.com/etspring/pdd_russia .cache/pdd_russia');
  process.exit(1);
}

fs.mkdirSync(path.join(out, 'img'), { recursive: true });
fs.mkdirSync(path.join(out, 'signs'), { recursive: true });
fs.mkdirSync(path.join(out, 'markup'), { recursive: true });

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

function copyImage(rel, subdir) {
  if (!rel || rel.includes('no_image')) return null;
  const file = path.join(src, rel.replace(/^\.\//, ''));
  if (!fs.existsSync(file)) return null;
  const name = path.basename(file);
  const dst = path.join(out, subdir, name);
  if (!fs.existsSync(dst)) fs.copyFileSync(file, dst);
  return name;
}

// --- вопросы ---
const byId = new Map();
const add = (q) => {
  const prev = byId.get(q.id);
  const topics = new Set([...(prev?.topics ?? []), ...(q.topic ?? [])]);
  const ticket = q.ticket_number ? parseInt(String(q.ticket_number).replace(/\D/g, ''), 10) : prev?.ticket ?? null;
  const num = q.title ? parseInt(String(q.title).replace(/\D/g, ''), 10) : null;
  byId.set(q.id, {
    id: q.id,
    ticket,
    num: q.ticket_number ? num : prev?.num ?? null,
    q: q.question.trim(),
    img: copyImage(q.image, 'img'),
    a: q.answers.map((a) => a.answer_text.trim()),
    c: q.answers.findIndex((a) => a.is_correct),
    tip: (q.answer_tip || '').trim(),
    topics: [...topics],
  });
};

for (const dir of ['tickets', 'topics']) {
  const d = path.join(src, 'questions', 'A_B', dir);
  for (const f of fs.readdirSync(d)) {
    if (!f.endsWith('.json')) continue;
    for (const q of readJson(path.join(d, f))) add(q);
  }
}
const questions = [...byId.values()].filter((q) => q.c >= 0);
fs.writeFileSync(path.join(out, 'questions.json'), JSON.stringify(questions));

const topicCounts = {};
for (const q of questions) for (const t of q.topics) topicCounts[t] = (topicCounts[t] || 0) + 1;

// --- знаки ---
const signsRaw = readJson(path.join(src, 'signs', 'signs.json'));
const signs = [];
for (const [group, items] of Object.entries(signsRaw)) {
  for (const s of Object.values(items)) {
    signs.push({
      group,
      num: s.number,
      title: s.title || '',
      img: copyImage(s.image, 'signs'),
      desc: (s.description || '').split('--------------------------------')[0].trim(),
    });
  }
}
fs.writeFileSync(path.join(out, 'signs.json'), JSON.stringify(signs));

// --- разметка ---
const markupRaw = readJson(path.join(src, 'markup', 'markup.json'));
const markup = [];
for (const [group, items] of Object.entries(markupRaw)) {
  for (const m of Object.values(items)) {
    markup.push({
      group,
      num: m.number,
      img: copyImage(m.image, 'markup'),
      desc: (m.description || '').split('Нумерация разметки')[0].trim(),
    });
  }
}
fs.writeFileSync(path.join(out, 'markup.json'), JSON.stringify(markup));

console.log(`Вопросов: ${questions.length}, знаков: ${signs.length}, разметки: ${markup.length}`);
console.log('Темы:', topicCounts);
