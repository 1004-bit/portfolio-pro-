import { mkdir, readFile, writeFile } from 'node:fs/promises';

const apiKey = process.env.NEIS_API_KEY;
const officeCode = process.env.NEIS_OFFICE_CODE;
const schoolCode = process.env.NEIS_SCHOOL_CODE;

if (!apiKey || !officeCode || !schoolCode) {
  throw new Error('NEIS_API_KEY, NEIS_OFFICE_CODE, NEIS_SCHOOL_CODE가 필요합니다.');
}

const now = new Date();
const koreaNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
const date = koreaNow.toISOString().slice(0, 10);
const ymd = date.replaceAll('-', '');
const [year, month, day] = date.split('-');
const displayDate = `${year}년 ${Number(month)}월 ${Number(day)}일`;

const params = new URLSearchParams({
  KEY: apiKey,
  Type: 'json',
  ATPT_OFCDC_SC_CODE: officeCode,
  SD_SCHUL_CODE: schoolCode,
  MLSV_YMD: ymd
});
const endpoint = `https://open.neis.go.kr/hub/mealServiceDietInfo?${params}`;
const response = await fetch(endpoint);

if (!response.ok) {
  throw new Error(`급식 API 요청 실패: ${response.status}`);
}

const payload = await response.json();
const rows = payload.mealServiceDietInfo?.find((section) => section.row)?.row ?? [];
const order = new Map([
  ['조식', 0],
  ['중식', 1],
  ['석식', 2]
]);

const cleanMenuName = (value) => value
  .replace(/&amp;/g, '&')
  .replace(/\s*\([\d.]+\)\s*/g, ' ')
  .replace(/\((?:조|중|고|자율[^)]*)\)/g, '')
  .replace(/\s+/g, ' ')
  .replace(/[.]$/, '')
  .trim();

const meals = rows
  .map((row) => ({
    name: row.MMEAL_SC_NM,
    calories: String(row.CAL_INFO ?? '').replace('Kcal', 'kcal'),
    items: String(row.DDISH_NM ?? '')
      .split(/<br\s*\/?>/i)
      .map(cleanMenuName)
      .filter(Boolean)
  }))
  .sort((a, b) => (order.get(a.name) ?? 99) - (order.get(b.name) ?? 99));

const mealNames = meals.map((meal) => meal.name).join('·');
const data = {
  date,
  displayDate,
  status: `${month}.${day} 식단`,
  summary: meals.length
    ? `오늘 제공되는 ${mealNames} 메뉴를 한눈에 확인합니다.`
    : '오늘 등록된 급식 정보가 없습니다.',
  meals,
  source: '나이스 교육정보 개방 포털',
  notice: '식단은 학교 사정에 따라 변경될 수 있습니다.',
  updatedAt: new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    dateStyle: 'short',
    timeStyle: 'medium'
  }).format(now)
};

const dataUrl = new URL('../data/meals.json', import.meta.url);
let previousData = null;

try {
  previousData = JSON.parse(await readFile(dataUrl, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const withoutUpdatedAt = ({ updatedAt, ...value }) => value;
const isAlreadyLatest = previousData
  && JSON.stringify(withoutUpdatedAt(previousData)) === JSON.stringify(withoutUpdatedAt(data));

if (isAlreadyLatest) {
  console.log(`${displayDate} 급식은 이미 최신입니다.`);
  process.exit(0);
}

await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(
  dataUrl,
  `${JSON.stringify(data, null, 2)}\n`,
  'utf8'
);

console.log(`${displayDate} 급식 ${meals.length}건을 갱신했습니다.`);
