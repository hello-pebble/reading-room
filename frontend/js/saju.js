// 사주 간이 계산 (순수 함수, 화면·저장·서버를 건드리지 않는다). 간지 값은 [천간 0..9, 지지 0..11].
const SAJU_EL = ['WOOD', 'FIRE', 'EARTH', 'METAL', 'WATER']; // 상생 순서. 천간 오행은 두 개씩 이 순서
const SAJU_BRANCH_EL = [
  'WATER',
  'EARTH',
  'WOOD',
  'WOOD',
  'EARTH',
  'FIRE',
  'FIRE',
  'EARTH',
  'METAL',
  'METAL',
  'EARTH',
  'WATER',
]; // 자(子)부터
// 절기 근삿값 [월*100+일, 그날부터의 월지]. 첫 날짜(1/6) 전은 자월(0)
const SAJU_TERMS = [
  [106, 1],
  [204, 2],
  [306, 3],
  [405, 4],
  [506, 5],
  [606, 6],
  [707, 7],
  [808, 8],
  [908, 9],
  [1008, 10],
  [1107, 11],
  [1207, 0],
];
const SAJU_END = '2027-02-28'; // 이벤트 마지막 날 (한국 시간)

// ymd는 양력 'YYYY-MM-DD', hour는 12시진 번호(0=자시) 또는 모르면 null
function sajuPillars(ymd, hour) {
  const [y, m, d] = ymd.split('-').map(Number),
    md = m * 100 + d;
  const day = (Date.UTC(y, m - 1, d) / 864e5 + 2440588 + 49) % 60; // 율리우스일 기준, 0=갑자
  const sy = md < 204 ? y - 1 : y; // 입춘 전은 앞 해
  const yearStem = (sy - 4) % 10;
  const month = SAJU_TERMS.reduce((b, [from, branch]) => (md >= from ? branch : b), 0);
  const dayStem = day % 10;
  return {
    year: [yearStem, (sy - 4) % 12],
    month: [((yearStem % 5) * 2 + 2 + ((month + 10) % 12)) % 10, month],
    day: [dayStem, day % 12],
    hour: hour === null ? null : [((dayStem % 5) * 2 + hour) % 10, hour],
  };
}

// 일간 오행과 부족한 오행. 가장 적은 기운이 여럿이면 생년월일 숫자 합으로 하나를 고정해 고른다
function sajuResult(ymd, hour) {
  const p = sajuPillars(ymd, hour);
  const els = [p.year, p.month, p.day, p.hour]
    .filter(Boolean)
    .flatMap(([s, b]) => [SAJU_EL[Math.floor(s / 2)], SAJU_BRANCH_EL[b]]);
  const counts = SAJU_EL.map((el) => els.filter((x) => x === el).length);
  const least = SAJU_EL.filter((_, i) => counts[i] === Math.min(...counts));
  const sum = [...ymd.replace(/-/g, '')].reduce((n, c) => n + Number(c), 0);
  return { day: SAJU_EL[Math.floor(p.day[0] / 2)], lacking: least[sum % least.length] };
}

// from에서 to까지 상생 순서로 몇 칸인지 (0=같음, 1=from이 생함, 2=from이 극함, 3=to가 극함, 4=to가 생함)
const sajuStep = (from, to) => (SAJU_EL.indexOf(to) - SAJU_EL.indexOf(from) + 5) % 5;

// 내 일간 오행과 2027년 천간 丁(화)의 관계
function sajuRelation(dayEl) {
  return ['PEER', 'OUTPUT', 'WEALTH', 'OFFICER', 'RESOURCE'][sajuStep(dayEl, 'FIRE')];
}

// 궁합. fill은 친구의 일간 오행이 내 부족한 기운인 경우
function sajuMatch(mine, theirs) {
  const kind = ['SAME', 'I_GIVE', 'I_RULE', 'THEY_RULE', 'THEY_GIVE'][sajuStep(mine.day, theirs.day)];
  return { kind, fill: theirs.day === mine.lacking };
}

function sajuOpen(ymdToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' })) {
  return ymdToday <= SAJU_END;
}
